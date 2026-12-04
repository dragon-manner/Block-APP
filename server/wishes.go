package main

import (
	"encoding/json"
	"fmt"
	"hash/fnv"
	"net/http"
	"strconv"
	"strings"
)

// The wish jar: real things the user wants (a book, a headphone case), priced in rupees and
// paid for by behaviour. Every ledger row that pays or costs coins also moves rupees into or out
// of the jar (jarFor), so the jar fills on its own from focus, on-time tasks, checkpoints and
// clean days, and drains on overdue tasks, give-ups and missed goals. Shop purchases never touch
// it: coins spent on seeds or freezes can't be the reason a book stays out of reach, and the jar
// can't be bought into. A wish can also ask for a streak or a level, so the big ones need a run
// of good days and not one lucky afternoon. Claiming a wish takes its price out of the jar and
// marks it earned; buying the thing is the user's part.
//
// The jar starts at zero for everyone: rows written before the column existed carry jar=0, so
// months of old history can't hand out a wish the day this ships.

const (
	wishMax      = 30
	wishPriceMin = 10
	wishPriceMax = 200000
)

// jarFor is how many rupees a ledger row moves into (or out of) the jar. Earnings track coins at
// rates tuned so a fully good day (focus goal, checkpoints, a clean day, tasks on time) is worth
// roughly ₹200 and a bad one costs about as much as a good one pays.
func (s *Server) jarFor(userID int64, reason string, coins int, ref string) int {
	switch reason {
	case "focus":
		return coins / 2 // ₹1 per two focused minutes, a full Pomodoro set a little more
	case "task":
		return max(0, coins)
	case "task-undo":
		// Take back exactly what this task paid into the jar, never more: a task finished before
		// the jar existed paid nothing, and undoing it mustn't drain wishes earned elsewhere.
		var r struct {
			Task int64 `json:"task"`
		}
		_ = json.Unmarshal([]byte(ref), &r)
		var paid int
		_ = s.db.QueryRow(`SELECT COALESCE(SUM(jar),0) FROM ledger WHERE user_id=? AND reason IN ('task','task-undo') AND json_extract(ref,'$.task')=?`, userID, r.Task).Scan(&paid)
		return -max(0, paid)
	case "focus-goal":
		return 40
	case "coach-ok":
		return 10
	case "coach-miss":
		return -15
	case "clean-day":
		return 30
	case "streak":
		return coins * 2
	case "overdue", "gave-up", "missed-goal", "snooze":
		return min(0, coins) // already multiplied by the week's offences
	}
	switch {
	case strings.HasPrefix(reason, "quest:"):
		return coins / 2
	case strings.HasPrefix(reason, "ach:"):
		return clampInt(coins/4, 5, 100)
	}
	return 0
}

func (s *Server) jarBalance(userID int64) int {
	var n int
	_ = s.db.QueryRow(`SELECT COALESCE(SUM(jar),0) FROM ledger WHERE user_id=?`, userID).Scan(&n)
	return max(0, n)
}

type Wish struct {
	ID         int64  `json:"id"`
	Title      string `json:"title"`
	Icon       string `json:"icon"`
	Price      int    `json:"price"`
	NeedStreak int    `json:"needStreak"`
	NeedLevel  int    `json:"needLevel"`
	Created    int64  `json:"created"`
	Earned     int64  `json:"earned"`
	// Saved is the part of the jar standing toward this wish: the jar fills open wishes in
	// order, so the first one fills first and what's left flows to the next.
	Saved int  `json:"saved"`
	Ready bool `json:"ready"`
}

var wishIcons = map[string]bool{"gift": true, "book": true, "headphones": true, "bookmark": true, "bag": true, "game": true, "food": true, "shirt": true, "travel": true, "star": true}

func (s *Server) wishes(u *User, w Wallet) []Wish {
	out := []Wish{}
	rows, err := s.db.Query(`SELECT id, title, icon, price, need_streak, need_level, created, earned FROM wishes WHERE user_id=? ORDER BY earned>0, CASE WHEN earned>0 THEN -earned ELSE sort END, id`, u.ID)
	if err != nil {
		return out
	}
	defer rows.Close()
	left := w.Jar
	for rows.Next() {
		var x Wish
		_ = rows.Scan(&x.ID, &x.Title, &x.Icon, &x.Price, &x.NeedStreak, &x.NeedLevel, &x.Created, &x.Earned)
		if x.Earned == 0 {
			x.Saved = min(left, x.Price)
			left -= x.Saved
			x.Ready = w.Jar >= x.Price && w.Streak >= x.NeedStreak && w.Level >= x.NeedLevel
		}
		out = append(out, x)
	}
	return out
}

type wishReq struct {
	Title      *string `json:"title"`
	Icon       *string `json:"icon"`
	Price      *int    `json:"price"`
	NeedStreak *int    `json:"needStreak"`
	NeedLevel  *int    `json:"needLevel"`
	Move       int     `json:"move"` // -1 up, +1 down in the order
}

func (s *Server) wishByID(userID, id int64) (Wish, error) {
	var x Wish
	err := s.db.QueryRow(`SELECT id, title, icon, price, need_streak, need_level, created, earned FROM wishes WHERE id=? AND user_id=?`, id, userID).
		Scan(&x.ID, &x.Title, &x.Icon, &x.Price, &x.NeedStreak, &x.NeedLevel, &x.Created, &x.Earned)
	if err != nil {
		return x, apiErr{404, "No such wish."}
	}
	return x, nil
}

func (s *Server) addWish(w http.ResponseWriter, r *http.Request, a authed) (any, error) {
	var req wishReq
	if err := readJSON(r, &req); err != nil {
		return nil, err
	}
	if req.Title == nil || strings.TrimSpace(*req.Title) == "" || req.Price == nil {
		return nil, bad("A wish needs a name and a price.")
	}
	price := *req.Price
	if price < wishPriceMin || price > wishPriceMax {
		return nil, bad(fmt.Sprintf("A wish costs ₹%d to ₹%d.", wishPriceMin, wishPriceMax))
	}
	icon := "gift"
	if req.Icon != nil && wishIcons[*req.Icon] {
		icon = *req.Icon
	}
	streak, level := 0, 0
	if req.NeedStreak != nil {
		streak = clampInt(*req.NeedStreak, 0, 365)
	}
	if req.NeedLevel != nil {
		level = clampInt(*req.NeedLevel, 0, 60)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	var n, last int
	_ = s.db.QueryRow(`SELECT COUNT(*), COALESCE(MAX(sort),0) FROM wishes WHERE user_id=? AND earned=0`, a.UserID).Scan(&n, &last)
	if n >= wishMax {
		return nil, forbidden(fmt.Sprintf("Up to %d open wishes. Earn one first.", wishMax))
	}
	res, err := s.db.Exec(`INSERT INTO wishes(user_id, title, icon, price, need_streak, need_level, sort, created) VALUES(?,?,?,?,?,?,?,?)`,
		a.UserID, truncate(strings.TrimSpace(*req.Title), 80), icon, price, streak, level, last+1, nowMs())
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	s.hub.notify(a.UserID)
	return map[string]any{"id": id}, nil
}

// patchWish renames, re-icons, reorders, or makes a wish harder. Never easier: a lower price or
// a shorter streak would let a bad week edit its way to the reward (delete and re-add is the
// honest way to change your mind, and it shows in the history).
func (s *Server) patchWish(w http.ResponseWriter, r *http.Request, a authed) (any, error) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	var req wishReq
	if err := readJSON(r, &req); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	x, err := s.wishByID(a.UserID, id)
	if err != nil {
		return nil, err
	}
	if x.Earned > 0 {
		return nil, forbidden("That one's already earned.")
	}
	if req.Title != nil && strings.TrimSpace(*req.Title) != "" {
		x.Title = truncate(strings.TrimSpace(*req.Title), 80)
	}
	if req.Icon != nil && wishIcons[*req.Icon] {
		x.Icon = *req.Icon
	}
	if req.Price != nil {
		if *req.Price < x.Price {
			return nil, forbidden("A wish can't get cheaper. Delete it and add it again if it really did.")
		}
		x.Price = min(*req.Price, wishPriceMax)
	}
	if req.NeedStreak != nil {
		if *req.NeedStreak < x.NeedStreak {
			return nil, forbidden("A wish can't get easier.")
		}
		x.NeedStreak = min(*req.NeedStreak, 365)
	}
	if req.NeedLevel != nil {
		if *req.NeedLevel < x.NeedLevel {
			return nil, forbidden("A wish can't get easier.")
		}
		x.NeedLevel = min(*req.NeedLevel, 60)
	}
	_, _ = s.db.Exec(`UPDATE wishes SET title=?, icon=?, price=?, need_streak=?, need_level=? WHERE id=?`, x.Title, x.Icon, x.Price, x.NeedStreak, x.NeedLevel, x.ID)
	if req.Move != 0 {
		s.moveWish(a.UserID, x.ID, req.Move)
	}
	s.hub.notify(a.UserID)
	return map[string]bool{"ok": true}, nil
}

// moveWish swaps a wish with its neighbour in the fill order, renumbering first so equal or
// missing sort values (two adds in the same instant) can't make a swap a no-op.
func (s *Server) moveWish(userID, id int64, dir int) {
	var ids []int64
	rows, err := s.db.Query(`SELECT id FROM wishes WHERE user_id=? AND earned=0 ORDER BY sort, id`, userID)
	if err != nil {
		return
	}
	for rows.Next() {
		var v int64
		_ = rows.Scan(&v)
		ids = append(ids, v)
	}
	rows.Close()
	for i, v := range ids {
		j := i + dir
		if v == id && j >= 0 && j < len(ids) {
			ids[i], ids[j] = ids[j], ids[i]
			break
		}
	}
	for i, v := range ids {
		_, _ = s.db.Exec(`UPDATE wishes SET sort=? WHERE id=?`, i+1, v)
	}
}

func (s *Server) deleteWish(w http.ResponseWriter, r *http.Request, a authed) (any, error) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	_, _ = s.db.Exec(`DELETE FROM wishes WHERE id=? AND user_id=? AND earned=0`, id, a.UserID)
	s.hub.notify(a.UserID)
	return map[string]bool{"ok": true}, nil
}

func (s *Server) claimWish(w http.ResponseWriter, r *http.Request, a authed) (any, error) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	s.mu.Lock()
	defer s.mu.Unlock()
	u, err := s.loadUser(a.UserID)
	if err != nil {
		return nil, err
	}
	x, err := s.wishByID(u.ID, id)
	if err != nil {
		return nil, err
	}
	if x.Earned > 0 {
		return nil, apiErr{409, "Already earned."}
	}
	wl := s.wallet(u)
	switch {
	case wl.Jar < x.Price:
		return nil, forbidden(fmt.Sprintf("₹%d more to go.", x.Price-wl.Jar))
	case wl.Streak < x.NeedStreak:
		return nil, forbidden(fmt.Sprintf("This one needs a %d-day streak. You're on %d.", x.NeedStreak, wl.Streak))
	case wl.Level < x.NeedLevel:
		return nil, forbidden(fmt.Sprintf("This one needs level %d.", x.NeedLevel))
	}
	_, _ = s.db.Exec(`UPDATE wishes SET earned=? WHERE id=?`, nowMs(), x.ID)
	s.addLedgerJ(u.ID, 0, 50, 0, -x.Price, "wish", mustJSON(map[string]any{"wish": x.ID, "title": x.Title, "price": x.Price}))
	s.hub.notify(u.ID)
	return map[string]any{"ok": true}, nil
}

// ---- The daily chest -----------------------------------------------------------------------

// Chest is a surprise for hitting the day's focus goal: a seeded draw (user + date), so opening
// it on two devices or retrying a request can't reroll it.
type Chest struct {
	Ready  bool `json:"ready"`  // the goal is met and it hasn't been opened
	Opened bool `json:"opened"` // opened today
	Coins  int  `json:"coins"`  // what's inside, only once opened
	Jar    int  `json:"jar"`
	Breaks int  `json:"breaks"`
	Rare   bool `json:"rare"`
	Need   int  `json:"need"` // focus minutes still between now and the chest
}

func chestDraw(userID int64, date string) (coins, jar, brk int, rare bool) {
	h := fnv.New64a()
	_, _ = fmt.Fprintf(h, "%d:%s:chest", userID, date)
	v := h.Sum64()
	pick := func(lo, hi int) int { r := lo + int(v%uint64(hi-lo+1)); v /= uint64(hi - lo + 1); return r }
	coins, jar, brk = pick(3, 12)*5, pick(3, 12)*5, []int{0, 5, 5, 10}[pick(0, 3)]
	if pick(0, 7) == 0 { // one day in eight is a big one
		coins, jar, brk, rare = coins+40, jar+80, brk+10, true
	}
	return
}

func (s *Server) chest(u *User) Chest {
	date := u.today()
	var c Chest
	if s.ledgerCount(u.ID, "chest", date) > 0 {
		c.Opened = true
		c.Coins, c.Jar, c.Breaks, c.Rare = chestDraw(u.ID, date)
		return c
	}
	goal, set, _ := s.dayGoal(u)
	if !set || goal <= 0 {
		goal = 60 // with no goal set, an hour of focus opens it
	}
	have := s.liveFocus(u)
	c.Need = max(0, goal-have)
	c.Ready = c.Need == 0
	return c
}

func (s *Server) openChest(w http.ResponseWriter, r *http.Request, a authed) (any, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	u, err := s.loadUser(a.UserID)
	if err != nil {
		return nil, err
	}
	c := s.chest(u)
	if c.Opened {
		return nil, apiErr{409, "Already opened today."}
	}
	if !c.Ready {
		return nil, forbidden(fmt.Sprintf("%d more focused minutes to open it.", c.Need))
	}
	date := u.today()
	coins, jar, brk, rare := chestDraw(u.ID, date)
	got := s.addLedgerJ(u.ID, coins, coins, brk, jar, "chest", date)
	s.hub.notify(u.ID)
	return map[string]any{"coins": coins, "jar": jar, "breaks": got, "rare": rare}, nil
}
