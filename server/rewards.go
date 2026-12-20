package main

import (
	"fmt"
	"net/http"
	"strings"
	"time"
)

// Rewards that are earned, not bought. Focus and finished work fill a bank of break minutes;
// a break spends them to pause app and site time limits for a while (the same pass_until the
// old 60-coin breather set, so the enforcement contract is unchanged). Focus sessions, lockdown,
// quiet hours and the reel limit ignore a break, which keeps "shop items never switch a limit
// off" true: a break only spends time the user already worked for, and it is capped per day.
//
// Coins buy what can't loosen anything: tree seeds, streak freezes, forgiveness, a few reels.

const (
	breakBankCap  = 120 // minutes that can sit in the bank; past this, earning stops
	breakDailyCap = 90  // minutes that can be spent per day, however full the bank is
	breakMinOnce  = 5
	breakMaxOnce  = 60
	weekMs        = 7 * 24 * 3600 * 1000
)

// ---- Species -------------------------------------------------------------------------------

// Species is a kind of tree the grove can grow. The client owns the drawings; the server owns
// which ones a user has, so every device plants the same tree for the same session.
type Species struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	MinMin int    `json:"minMin"` // only sessions at least this long can grow it
	Level  int    `json:"level"`  // unlocks free at this level; 0 = only bought with coins
	Price  int    `json:"price"`
	Owned  bool   `json:"owned"`
}

// Real trees with their real names. IDs never change: they're stored in sessions.species and
// in shop:seed:<id> ledger rows, so "worldtree" stays the id of what is now the Banyan.
var speciesList = []Species{
	{ID: "oak", Name: "English oak", Level: 1},
	{ID: "pine", Name: "Scots pine", Level: 1},
	{ID: "blossom", Name: "Magnolia", Level: 1},
	{ID: "maple", Name: "Sugar maple", Level: 2},
	{ID: "apple", Name: "Apple", Level: 2},
	{ID: "mango", Name: "Mango", Level: 3},
	{ID: "willow", Name: "Weeping willow", Level: 3},
	{ID: "birch", Name: "Silver birch", Level: 4},
	{ID: "aspen", Name: "Quaking aspen", Level: 4},
	{ID: "neem", Name: "Neem", Level: 5},
	{ID: "bamboo", Name: "Moso bamboo", Level: 5},
	{ID: "cypress", Name: "Italian cypress", Level: 6, MinMin: 45},
	{ID: "acacia", Name: "Umbrella acacia", Level: 6},
	{ID: "spruce", Name: "Norway spruce", Level: 7},
	{ID: "momiji", Name: "Japanese maple", Level: 7},
	{ID: "peepal", Name: "Peepal", Level: 8},
	{ID: "sakura", Name: "Japanese cherry", Level: 9, MinMin: 45},
	{ID: "gulmohar", Name: "Gulmohar", Level: 10},
	{ID: "wisteria", Name: "Wisteria", Level: 10, MinMin: 45},
	{ID: "ginkgo", Name: "Ginkgo", Level: 11},
	{ID: "baobab", Name: "Baobab", Level: 12, MinMin: 60},
	{ID: "eucalyptus", Name: "Rainbow eucalyptus", Level: 13},
	{ID: "redwood", Name: "Coast redwood", Level: 14, MinMin: 90},
	{ID: "dragonblood", Name: "Dragon blood tree", Level: 16, MinMin: 60},
	{ID: "worldtree", Name: "Banyan", Level: 18, MinMin: 120},
	{ID: "cactus", Name: "Saguaro cactus", Price: 80},
	{ID: "lemon", Name: "Lemon", Price: 120},
	{ID: "palm", Name: "Coconut palm", Price: 150},
	{ID: "mangrove", Name: "Mangrove", Price: 200},
	{ID: "olive", Name: "Olive", Price: 220},
	{ID: "jacaranda", Name: "Jacaranda", Price: 300},
	{ID: "bonsai", Name: "Juniper bonsai", Price: 450},
}

func (s *Server) species(u *User, level int) []Species {
	bought := map[string]bool{}
	rows, err := s.db.Query(`SELECT DISTINCT reason FROM ledger WHERE user_id=? AND reason LIKE 'shop:seed:%'`, u.ID)
	if err == nil {
		for rows.Next() {
			var r string
			_ = rows.Scan(&r)
			bought[strings.TrimPrefix(r, "shop:seed:")] = true
		}
		rows.Close()
	}
	out := make([]Species, len(speciesList))
	for i, sp := range speciesList {
		sp.Owned = (sp.Level > 0 && level >= sp.Level) || bought[sp.ID]
		out[i] = sp
	}
	return out
}

// pickSpecies chooses what a new session grows: the one asked for if the user owns it and the
// session is long enough, otherwise a seeded pick weighted toward the rarer long-session kinds,
// so a two-hour session usually shows off what only two hours can grow.
func (s *Server) pickSpecies(u *User, want string, workMin int, seed int64) string {
	var pool []Species
	total := 0
	for _, sp := range s.species(u, s.wallet(u).Level) {
		if !sp.Owned || sp.MinMin > workMin {
			continue
		}
		if sp.ID == want {
			return sp.ID
		}
		pool = append(pool, sp)
		total += 1 + sp.MinMin/30
	}
	if total == 0 {
		return "oak"
	}
	r := int(seed % int64(total))
	if r < 0 {
		r = -r
	}
	for _, sp := range pool {
		r -= 1 + sp.MinMin/30
		if r < 0 {
			return sp.ID
		}
	}
	return pool[0].ID
}

// ---- Quests --------------------------------------------------------------------------------

type Quest struct {
	ID       string `json:"id"`
	Kind     string `json:"kind"` // daily | weekly
	Title    string `json:"title"`
	Progress int    `json:"progress"`
	Goal     int    `json:"goal"`
	Coins    int    `json:"coins"`
	Breaks   int    `json:"breaks"`
	Claimed  bool   `json:"claimed"`
}

// weekStart is the Monday of date's week. Forests and weekly quests run Monday to Sunday.
func weekStart(date string) string {
	t, err := time.Parse("2006-01-02", date)
	if err != nil {
		return date
	}
	return addDays(date, -((int(t.Weekday()) + 6) % 7))
}

func (s *Server) countSessions(userID, from, to int64, extra string) int {
	var n int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM sessions WHERE user_id=? AND status='completed' AND started>=? AND started<? `+extra, userID, from, to).Scan(&n)
	return n
}

func (s *Server) quests(u *User) []Quest {
	today := u.today()
	ws := weekStart(today)
	from, to := u.dayStart(today), u.dayStart(addDays(today, 1))
	wFrom, wTo := u.dayStart(ws), u.dayStart(addDays(ws, 7))
	var onTime, clean int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM tasks WHERE user_id=? AND status='done' AND kind='' AND done_at>=? AND done_at<? AND (due=0 OR done_at<=due)`, u.ID, from, to).Scan(&onTime)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM days WHERE user_id=? AND result='clean' AND date>=? AND date<?`, u.ID, ws, addDays(ws, 7)).Scan(&clean)
	trees := s.countSessions(u.ID, from, to, "")
	sets := s.countSessions(u.ID, from, to, "AND mode='pomodoro' AND cycles>=4")
	week := s.countSessions(u.ID, wFrom, wTo, "")
	q := []Quest{
		{ID: "trees2", Kind: "daily", Title: "Plant 2 trees", Progress: trees, Goal: 2, Coins: 15, Breaks: 10},
		{ID: "tasks2", Kind: "daily", Title: "Finish 2 tasks on time", Progress: onTime, Goal: 2, Coins: 20, Breaks: 10},
		{ID: "set", Kind: "daily", Title: "Finish a 4-round Pomodoro set", Progress: sets, Goal: 1, Coins: 25, Breaks: 15},
		{ID: "forest5", Kind: "weekly", Title: "Grow 5 trees this week", Progress: week, Goal: 5, Coins: 30, Breaks: 15},
		{ID: "forest12", Kind: "weekly", Title: "Grow a 12-tree woodland", Progress: week, Goal: 12, Coins: 60, Breaks: 30},
		{ID: "forest25", Kind: "weekly", Title: "Grow a 25-tree forest", Progress: week, Goal: 25, Coins: 120, Breaks: 60},
		{ID: "clean5", Kind: "weekly", Title: "5 clean days this week", Progress: clean, Goal: 5, Coins: 80, Breaks: 30},
	}
	for i := range q {
		q[i].Claimed = s.ledgerCount(u.ID, "quest:"+q[i].ID, questRef(q[i], today)) > 0
		q[i].Progress = min(q[i].Progress, q[i].Goal)
	}
	return q
}

func questRef(q Quest, today string) string {
	if q.Kind == "weekly" {
		return weekStart(today)
	}
	return today
}

func (s *Server) claimQuest(w http.ResponseWriter, r *http.Request, a authed) (any, error) {
	id := r.PathValue("id")
	s.mu.Lock()
	defer s.mu.Unlock()
	u, err := s.loadUser(a.UserID)
	if err != nil {
		return nil, err
	}
	for _, q := range s.quests(u) {
		if q.ID != id {
			continue
		}
		if q.Claimed {
			return nil, apiErr{409, "Already claimed."}
		}
		if q.Progress < q.Goal {
			return nil, forbidden("Not done yet.")
		}
		got := s.addLedgerB(u.ID, q.Coins, q.Coins, q.Breaks, "quest:"+q.ID, questRef(q, u.today()))
		s.hub.notify(u.ID)
		return map[string]any{"coins": q.Coins, "breaks": got}, nil
	}
	return nil, apiErr{404, "No such quest."}
}

// ---- Breaks --------------------------------------------------------------------------------

func (s *Server) breakSpentToday(u *User) int {
	var n int
	_ = s.db.QueryRow(`SELECT COALESCE(-SUM(brk),0) FROM ledger WHERE user_id=? AND reason='break' AND ts>=?`, u.ID, u.dayStart(u.today())).Scan(&n)
	return n
}

func (s *Server) takeBreak(w http.ResponseWriter, r *http.Request, a authed) (any, error) {
	var req struct {
		Minutes int `json:"minutes"`
	}
	if err := readJSON(r, &req); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	u, err := s.loadUser(a.UserID)
	if err != nil {
		return nil, err
	}
	m := req.Minutes
	if m < breakMinOnce || m > breakMaxOnce {
		return nil, bad(fmt.Sprintf("A break is %d to %d minutes.", breakMinOnce, breakMaxOnce))
	}
	if len(u.Rules.AppLimits) == 0 {
		return nil, forbidden("A break pauses app and site time limits, and none are set.")
	}
	// Spending the bank where it can't do anything would just lose the minutes.
	if s.activeFocus(u.ID) != nil {
		return nil, forbidden("Breaks don't apply during a focus session.")
	}
	if s.lockdown(u).Active {
		return nil, forbidden("A break can't lift a lockdown. Work it off first.")
	}
	if bank := s.breakBank(u.ID); bank < m {
		return nil, forbidden(fmt.Sprintf("You've earned %d break minutes so far.", bank))
	}
	if spent := s.breakSpentToday(u); spent+m > breakDailyCap {
		return nil, forbidden(fmt.Sprintf("Breaks are capped at %d minutes a day; %d left today.", breakDailyCap, max(0, breakDailyCap-spent)))
	}
	date := u.today()
	s.ensureDay(u.ID, date)
	until := max(nowMs(), s.day(u.ID, date).PassUntil) + int64(m)*60000
	_, _ = s.db.Exec(`UPDATE days SET pass_until=? WHERE user_id=? AND date=?`, until, u.ID, date)
	s.addLedgerB(u.ID, 0, 0, -m, "break", mustJSON(map[string]any{"minutes": m}))
	s.hub.notify(u.ID)
	return map[string]any{"passUntil": until}, nil
}

// ---- Penalties -----------------------------------------------------------------------------

// offenceMult is what the next penalty is multiplied by: one more for every overdue task,
// give-up or missed goal in the last 7 days, up to x3. A flat penalty was cheap to absorb
// once it became routine.
func (s *Server) offenceMult(u *User) int {
	if !u.Rules.Penalties.Escalate {
		return 1
	}
	var n int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM ledger WHERE user_id=? AND reason IN ('overdue','gave-up','missed-goal') AND ts>?`, u.ID, nowMs()-weekMs).Scan(&n)
	return 1 + min(2, n)
}

// missedGoal charges a day that ended under the focus goal: coins, the next day's reels, banked
// break minutes, and with goalLockdown a debt that locks distractions until it is worked off.
func (s *Server) missedGoal(u *User, date string, focus int) {
	p := u.Rules.Penalties
	mult := s.offenceMult(u)
	next := addDays(date, 1)
	reels := p.MissedGoalReels * mult
	if reels > 0 {
		s.ensureDay(u.ID, next)
		_, _ = s.db.Exec(`UPDATE days SET penalty=penalty+? WHERE user_id=? AND date=?`, reels, u.ID, next)
	}
	s.addLedgerB(u.ID, -p.MissedGoalCoins*mult, 0, -p.BreaksLost, "missed-goal",
		mustJSON(map[string]any{"date": date, "focus": focus, "goal": u.Rules.DailyFocusGoal, "reels": reels, "mult": mult}))
	// Only for the day that just ended: a server catching up on a week offline shouldn't stack
	// seven lockdowns for days the user can no longer do anything about.
	if p.GoalLockdown && date == addDays(u.today(), -1) {
		t, _ := time.Parse("2006-01-02", date)
		_, _ = s.db.Exec(`INSERT INTO tasks(user_id, title, notes, due, est, created, penalized, kind) VALUES(?,?,?,?,1,?,1,'goal')`,
			u.ID, fmt.Sprintf("Make up %s's focus goal", t.Weekday()),
			fmt.Sprintf("%d of %d focused minutes. A 25-minute focus session clears this.", focus, u.Rules.DailyFocusGoal),
			u.dayStart(next), nowMs())
	}
}

// clearDebt lifts one lockdown debt. A goal debt has nothing left to do once cleared, so it
// closes; an overdue task stays open, since the work itself is still owed.
func (s *Server) clearDebt(id int64) {
	_, _ = s.db.Exec(`UPDATE tasks SET debt_cleared=1,
		status=CASE WHEN kind IN ('goal','coach') THEN 'done' ELSE status END,
		done_at=CASE WHEN kind IN ('goal','coach') THEN ? ELSE done_at END WHERE id=?`, nowMs(), id)
}
