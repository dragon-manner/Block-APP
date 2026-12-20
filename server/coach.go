package main

import (
	"fmt"
	"math"
	"slices"
	"strconv"
	"strings"
	"time"
)

// The coach turns the rules into a plan for right now. It scores each day (focus against the
// goal, time on distracting categories, reels, deadlines), sets three checkpoints a day by
// which a share of the focus goal has to be done, and says what to do next: a session of a
// given length, a task, or a break that was earned. Checkpoints settle on their own from the
// ticker: met pays coins and break minutes; missed, with penalties.coachLockdown on, adds a
// debt that locks distracting categories everywhere until a 25-minute session clears it, the
// same way a missed daily goal does (tasks.kind='coach', see lockdown and clearDebt).
//
// It is advice plus one opt-in consequence. Like everything else, it never loosens a rule.

type Checkpoint struct {
	At     string `json:"at"`   // local "12:00"
	Ts     int64  `json:"ts"`   // the same moment, ms
	Need   int    `json:"need"` // focused minutes due by then
	Have   int    `json:"have"`
	Status string `json:"status"` // upcoming | next | met | missed
}

type CoachAction struct {
	Kind    string `json:"kind"` // focus | break | task | none
	Minutes int    `json:"minutes"`
	TaskID  int64  `json:"taskId"`
	Label   string `json:"label"`
}

type CoachDay struct {
	Date        string `json:"date"`
	Score       int    `json:"score"` // -1: no device reported that day
	Focus       int    `json:"focus"`
	Distracting int    `json:"distracting"` // seconds
}

type Coach struct {
	Score       int          `json:"score"` // today so far, 0-100, judged against the pace
	WeekScore   int          `json:"weekScore"`
	Days        []CoachDay   `json:"days"` // the last 7 finished days, oldest first
	Mood        string       `json:"mood"` // locked | focusing | behind | onTrack | ahead | done | rest
	Headline    string       `json:"headline"`
	Detail      string       `json:"detail"`
	Action      CoachAction  `json:"action"`
	Checkpoints []Checkpoint `json:"checkpoints"`
	Goal        int          `json:"goal"`
	GoalSet     bool         `json:"goalSet"`
	Focus       int          `json:"focus"`       // today, including the live part of a session
	Distracting int          `json:"distracting"` // seconds today
	Lockdown    bool         `json:"lockdown"`    // penalties.coachLockdown
	AutoFocus   bool         `json:"autoFocus"`   // penalties.autoFocus
	Exams       []ExamPlan   `json:"exams"`       // open exams in the next three weeks
	BaseGoal    int          `json:"baseGoal"`    // the rules' goal, before exams raise it
}

// ExamPlan is one exam the day's goal is raised for: the study it still needs, spread over the
// days left before it.
type ExamPlan struct {
	ID       int64  `json:"id"`
	Title    string `json:"title"`
	Due      int64  `json:"due"`
	DaysLeft int    `json:"daysLeft"`
	Need     int    `json:"need"` // minutes of study asked for
	Done     int    `json:"done"` // minutes of focus spent on it
	PerDay   int    `json:"perDay"`
}

const examHorizonDays = 21

// autoFocusDelayMs is how long a missed checkpoint's reminder stands before the coach starts a
// session itself: an hour to start one by choice.
const autoFocusDelayMs = 60 * 60 * 1000

func (s *Server) examPlans(u *User) []ExamPlan {
	out := []ExamPlan{}
	today := u.today()
	rows, err := s.db.Query(`SELECT id, title, due, est, focus_min FROM tasks WHERE user_id=? AND kind='exam' AND status='open' AND due>? ORDER BY due`, u.ID, nowMs())
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var e ExamPlan
		var est int
		_ = rows.Scan(&e.ID, &e.Title, &e.Due, &est, &e.Done)
		e.DaysLeft = max(1, daysBetween(today, u.dateOf(e.Due)))
		if e.DaysLeft > examHorizonDays {
			continue
		}
		e.Need = est * 25
		e.PerDay = roundUp5(int(math.Ceil(float64(max(0, e.Need-e.Done)) / float64(e.DaysLeft))))
		out = append(out, e)
	}
	return out
}

// dayGoal is the focus the coach holds today to: the rules' goal, raised to what the coming
// exams need per day. The day's own settlement (missedGoal) still uses the rules' goal alone.
func (s *Server) dayGoal(u *User) (goal int, set bool, exams []ExamPlan) {
	goal, set = coachGoal(u)
	exams = s.examPlans(u)
	need := 0
	for _, e := range exams {
		need += e.PerDay
	}
	// An exam raises the bar, not only to its own need: half of it on top of the usual goal,
	// and never less than all of it.
	if need > 0 {
		goal, set = max(need, goal+need/2), true
	}
	return goal, set, exams
}

// Hours of the day and the share of the goal due by each. The day's plan is judged between
// these, and the goal itself is settled at midnight (settle, missedGoal).
var checkpointPlan = []struct {
	hour  int
	share float64
}{{12, 0.3}, {16, 0.65}, {20, 0.9}}

// A checkpoint settles only this soon after it passes. The ticker runs every 20s; anything
// later means the server was down or the switch was just turned on, and a lockdown for a
// moment nobody was watching would be unfair.
const checkpointWindowMs = 30 * 60 * 1000

// Recommended session lengths, shortest first. 240 is focusStart's ceiling.
var sessionSizes = []int{25, 45, 60, 90, 120, 180}

// maxSuggest caps what the coach asks for in one go, and what it starts by itself after a miss.
// It used to size a session to the whole deficit, push a bad week to two or three hours, and
// auto-start up to two hours of strict focus; a "Start 2h" button read as a punishment, not a
// plan, and people closed the app instead. Two 25s beat one 90 nobody starts.
const maxSuggest = 45

func coachGoal(u *User) (int, bool) {
	if u.Rules.DailyFocusGoal > 0 {
		return u.Rules.DailyFocusGoal, true
	}
	return 60, false // advice still needs a yardstick; nothing is enforced against it
}

func roundUp5(v int) int { return (v + 4) / 5 * 5 }

func sizeFor(min int) int {
	for _, s := range sessionSizes {
		if s >= min {
			return s
		}
	}
	return sessionSizes[len(sessionSizes)-1]
}

func (s *Server) checkpointTs(u *User, date string, hour int) int64 {
	t, err := time.ParseInLocation("2006-01-02", date, u.loc)
	if err != nil {
		return 0
	}
	return time.Date(t.Year(), t.Month(), t.Day(), hour, 0, 0, 0, u.loc).UnixMilli()
}

// liveFocus is today's completed focus plus the elapsed work of a running session, so a
// checkpoint that passes mid-session counts the minutes already done.
func (s *Server) liveFocus(u *User) int {
	n := s.focusMinutes(u, u.today())
	if f := s.activeFocus(u.ID); f != nil {
		now := nowMs()
		for _, p := range f.Phases {
			if p.Kind == "work" && now > p.Start {
				n += int((min(now, p.End) - p.Start) / 60000)
			}
		}
	}
	return n
}

// categoryOf names a target's category the way the UI does (lib.ts targetInfo): an exact
// catalog id, else the catalog entry a raw "android:", "desktop:" or "web:" id would match on
// a device with this catalog, so history stored before a target existed still counts.
func (s *Server) categoryOf(u *User, target string) string {
	if c, ok := u.Rules.CategoryOverrides[target]; ok {
		return c
	}
	kind, rest, _ := strings.Cut(target, ":")
	for _, t := range s.catalog.Targets {
		if t.ID == target {
			return t.Category
		}
	}
	for _, t := range s.catalog.Targets {
		switch kind {
		case "android":
			if slices.Contains(t.Android, rest) {
				return t.Category
			}
		case "web":
			d := strings.TrimPrefix(rest, "www.")
			for _, m := range t.Domains {
				if d == m || strings.HasSuffix(d, "."+m) {
					return t.Category
				}
			}
		case "desktop":
			app := strings.ToLower(rest)
			parts := strings.FieldsFunc(app, func(r rune) bool { return r == '.' || r == '-' || r == '_' || r == ' ' })
			for _, m := range t.Desktop {
				if app == m || (strings.HasSuffix(m, "_") && strings.HasPrefix(app, m)) || slices.Contains(parts, m) {
					return t.Category
				}
			}
		}
	}
	return "other"
}

func (s *Server) distractingSeconds(u *User, from, to string) map[string]int {
	out := map[string]int{}
	dis := s.catalog.distracting()
	rows, err := s.db.Query(`SELECT date, target, SUM(seconds) FROM usage WHERE user_id=? AND date>=? AND date<=? GROUP BY date, target`, u.ID, from, to)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var d, t string
		var sec int
		_ = rows.Scan(&d, &t, &sec)
		if dis[s.categoryOf(u, t)] {
			out[d] += sec
		}
	}
	return out
}

// dayScore weighs a day out of 100: half focus against the goal, a quarter time kept off
// distractions (three hours scores zero), a tenth reels, the rest deadlines kept.
func dayScore(focus, goal, distracting, reels int, reelLimit *int, onTime, overdue int) int {
	f := math.Min(1, float64(focus)/float64(max(1, goal)))
	d := 1 - math.Min(1, float64(distracting)/10800)
	cap := 40
	if reelLimit != nil {
		cap = max(5, *reelLimit)
	}
	r := 1 - math.Min(1, float64(reels)/float64(cap))
	t := float64(onTime+1) / float64(onTime+overdue+1)
	return int(math.Round(100 * (0.5*f + 0.25*d + 0.1*r + 0.15*t)))
}

func (s *Server) tasksOnTimeAndOverdue(u *User, date string) (onTime, overdue int) {
	from, to := u.dayStart(date), u.dayStart(addDays(date, 1))
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM tasks WHERE user_id=? AND kind='' AND status='done' AND due>0 AND done_at<=due AND done_at>=? AND done_at<?`, u.ID, from, to).Scan(&onTime)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM tasks WHERE user_id=? AND kind='' AND penalized=1 AND due>=? AND due<?`, u.ID, from, to).Scan(&overdue)
	return
}

func (s *Server) coachDays(u *User, goal int) []CoachDay {
	today := u.today()
	from, to := addDays(today, -7), addDays(today, -1)
	dis := s.distractingSeconds(u, from, to)
	out := []CoachDay{}
	for d := from; d <= to; d = addDays(d, 1) {
		var reported, reels int
		_ = s.db.QueryRow(`SELECT COUNT(*), COALESCE(SUM(reels),0) FROM hours WHERE user_id=? AND date=?`, u.ID, d).Scan(&reported, &reels)
		focus := s.focusMinutes(u, d)
		cd := CoachDay{Date: d, Score: -1, Focus: focus, Distracting: dis[d]}
		if reported > 0 || focus > 0 {
			day := s.day(u.ID, d)
			var limit *int
			if day.ReelLimit.Valid {
				v := int(day.ReelLimit.Int64)
				limit = &v
			}
			ot, od := s.tasksOnTimeAndOverdue(u, d)
			cd.Score = dayScore(focus, goal, dis[d], reels, limit, ot, od)
		}
		out = append(out, cd)
	}
	return out
}

func (s *Server) checkpoints(u *User, goal, have int) []Checkpoint {
	today := u.today()
	now := nowMs()
	out := make([]Checkpoint, 0, len(checkpointPlan))
	next := false
	for _, c := range checkpointPlan {
		cp := Checkpoint{At: fmt.Sprintf("%02d:00", c.hour), Ts: s.checkpointTs(u, today, c.hour), Need: roundUp5(int(math.Ceil(float64(goal) * c.share))), Have: have}
		switch {
		case now >= cp.Ts && s.ledgerCount(u.ID, "coach-ok", today+"@"+cp.At) > 0:
			cp.Status = "met"
		case now >= cp.Ts && s.ledgerCount(u.ID, "coach-miss", today+"@"+cp.At) > 0:
			cp.Status = "missed"
		case now >= cp.Ts:
			// Passed while nothing was settling it (see checkpointWindowMs): judged, not paid.
			if have >= cp.Need {
				cp.Status = "met"
			} else {
				cp.Status = "missed"
			}
		case !next:
			cp.Status, next = "next", true
		default:
			cp.Status = "upcoming"
		}
		out = append(out, cp)
	}
	return out
}

// settleCheckpoints pays or charges each checkpoint once, just after it passes. Called from
// freshUser under s.mu.
func (s *Server) settleCheckpoints(u *User) bool {
	goal, set, _ := s.dayGoal(u)
	if !set {
		return false
	}
	today := u.today()
	now := nowMs()
	changed := false
	var have = -1
	for _, c := range checkpointPlan {
		at := fmt.Sprintf("%02d:00", c.hour)
		ts := s.checkpointTs(u, today, c.hour)
		if now < ts || now-ts > checkpointWindowMs {
			continue
		}
		ref := today + "@" + at
		if s.ledgerCount(u.ID, "coach-ok", ref) > 0 || s.ledgerCount(u.ID, "coach-miss", ref) > 0 {
			continue
		}
		// A day no device has reported yet (asleep, phone off) isn't judged.
		var reported int
		_ = s.db.QueryRow(`SELECT COUNT(*) FROM hours WHERE user_id=? AND date=?`, u.ID, today).Scan(&reported)
		if reported == 0 {
			continue
		}
		if have < 0 {
			have = s.liveFocus(u)
		}
		need := roundUp5(int(math.Ceil(float64(goal) * c.share)))
		if have >= need {
			s.addLedgerB(u.ID, 10, 20, 5, "coach-ok", ref)
		} else {
			s.addLedger(u.ID, 0, 0, "coach-miss", ref)
			if u.Rules.Penalties.CoachLockdown {
				_, _ = s.db.Exec(`INSERT INTO tasks(user_id, title, notes, due, est, created, penalized, kind) VALUES(?,?,?,?,1,?,1,'coach')`,
					u.ID, fmt.Sprintf("Catch up: the %s checkpoint", hourLabel(c.hour)),
					fmt.Sprintf("%d of %d focused minutes by %s. A 25-minute focus session clears this.", have, need, hourLabel(c.hour)),
					now, now)
			}
		}
		changed = true
	}
	return changed
}

func hourLabel(h int) string {
	switch {
	case h == 0:
		return "midnight"
	case h == 12:
		return "noon"
	case h < 12:
		return fmt.Sprintf("%d AM", h)
	default:
		return fmt.Sprintf("%d PM", h-12)
	}
}

func (s *Server) coach(u *User, e Enforce, w Wallet) Coach {
	goal, set, exams := s.dayGoal(u)
	focus := s.liveFocus(u)
	today := u.today()
	base, _ := coachGoal(u)
	c := Coach{Goal: goal, GoalSet: set, Focus: focus, Lockdown: u.Rules.Penalties.CoachLockdown, AutoFocus: u.Rules.Penalties.AutoFocus, Exams: exams, BaseGoal: base}
	c.Distracting = s.distractingSeconds(u, today, today)[today]
	c.Days = s.coachDays(u, goal)
	sum, n := 0, 0
	for _, d := range c.Days {
		if d.Score >= 0 {
			sum += d.Score
			n++
		}
	}
	c.WeekScore = -1
	if n > 0 {
		c.WeekScore = sum / n
	}
	c.Checkpoints = s.checkpoints(u, goal, focus)

	// Today is judged against the pace (the goal pro-rated from 8 AM to 10 PM), not the whole
	// goal, so a good morning scores well before the evening's work is done.
	now := u.now()
	frac := math.Max(0.1, math.Min(1, (float64(now.Hour())+float64(now.Minute())/60-8)/14))
	ot, od := s.tasksOnTimeAndOverdue(u, today)
	c.Score = dayScore(focus, max(1, int(float64(goal)*frac)), c.Distracting, e.Reels.Others+e.Reels.Mine, e.Reels.Limit, ot, od)

	var next *Checkpoint
	for i := range c.Checkpoints {
		if c.Checkpoints[i].Status == "next" {
			next = &c.Checkpoints[i]
			break
		}
	}
	weekNote := ""
	if c.WeekScore >= 0 && c.WeekScore < 45 {
		weekNote = fmt.Sprintf(" Your last week scored %d out of 100.", c.WeekScore)
	}
	focusAct := func(m int, label string) CoachAction {
		m = gentle(m)
		return CoachAction{Kind: "focus", Minutes: m, Label: label}
	}
	var overdueID int64
	var overdueTitle string
	_ = s.db.QueryRow(`SELECT id, title FROM tasks WHERE user_id=? AND status='open' AND kind='' AND due>0 AND due<? ORDER BY due LIMIT 1`, u.ID, nowMs()).Scan(&overdueID, &overdueTitle)

	switch {
	case e.Lockdown.Active:
		c.Mood = "locked"
		c.Headline = "Work off the lockdown."
		c.Detail = fmt.Sprintf("Distractions stay closed on every device until %q is cleared. Each 25-minute session clears one debt.", e.Lockdown.Tasks[0])
		c.Action = focusAct(25, "Work it off")
	case e.Focus != nil:
		c.Mood = "focusing"
		left := max(0, int((e.Focus.Ends-nowMs())/60000))
		c.Headline = "Stay with it."
		c.Detail = fmt.Sprintf("%d minutes left. When it ends you'll be at %d of %d minutes today.", left, focus+left, goal)
		c.Action = CoachAction{Kind: "none"}
	case overdueID != 0:
		c.Mood = "behind"
		c.Headline = "Finish what's overdue first."
		c.Detail = fmt.Sprintf("%q is past its deadline. Put a session on it now.", overdueTitle)
		c.Action = CoachAction{Kind: "task", Minutes: 25, TaskID: overdueID, Label: "Focus on it"}
	case focus >= goal:
		c.Mood = "done"
		c.Headline = "Goal done. The rest of the day is yours."
		c.Detail = fmt.Sprintf("%d focused minutes today.", focus)
		if w.Breaks >= 10 && len(u.Rules.AppLimits) > 0 {
			m := min(30, w.Breaks/5*5, max(0, w.BreakDaily-w.BreakToday)/5*5)
			if m >= 5 {
				c.Detail += fmt.Sprintf(" You've banked %d minutes of free time: take %d off your app limits.", w.Breaks, m)
				c.Action = CoachAction{Kind: "break", Minutes: m, Label: fmt.Sprintf("Take %d min off", m)}
			}
		}
		if c.Action.Kind == "" {
			c.Action = focusAct(25, "Bank more free time")
		}
	case next != nil:
		deficit := next.Need - focus
		left := int((next.Ts - nowMs()) / 60000)
		when := hourLabel(time.UnixMilli(next.Ts).In(u.loc).Hour())
		if deficit <= 0 {
			c.Mood = "ahead"
			c.Headline = fmt.Sprintf("Ahead of pace. Next checkpoint at %s.", when)
			c.Detail = fmt.Sprintf("%d of %d minutes done. Bank another session while it's easy.", focus, goal)
			c.Action = focusAct(sizeFor(max(25, min(60, goal-focus))), "Get further ahead")
			break
		}
		m := gentle(sizeFor(deficit))
		if left <= deficit+10 {
			c.Mood = "behind"
			c.Headline = fmt.Sprintf("A short session now keeps you on pace for %s.", when)
		} else {
			c.Mood = "onTrack"
			c.Headline = fmt.Sprintf("Next checkpoint at %s: %d minutes to go.", when, deficit)
		}
		c.Detail = fmt.Sprintf("%d of %d minutes done.%s", focus, next.Need, weekNote)
		if c.Distracting > 2*3600 {
			c.Detail += fmt.Sprintf(" %dh %dm on distractions today already.", c.Distracting/3600, c.Distracting%3600/60)
		}
		if c.Lockdown {
			c.Detail += " Miss it and distractions lock until you make it up."
		}
		c.Action = focusAct(m, fmt.Sprintf("Start %s", sizeLabel(m)))
		if len(exams) > 0 {
			c.Action = CoachAction{Kind: "task", Minutes: m, TaskID: exams[0].ID, Label: "Study for " + exams[0].Title}
		}
	default:
		rem := goal - focus
		c.Mood = "behind"
		c.Headline = fmt.Sprintf("%d minutes left on today's goal.", rem)
		c.Detail = "The last checkpoint has passed. Close the day out before midnight." + weekNote
		m := gentle(rem)
		c.Action = focusAct(m, fmt.Sprintf("Start %s", sizeLabel(m)))
	}
	if !set && c.Mood != "locked" && c.Mood != "focusing" {
		c.Detail += " Set a daily focus goal in Limits and the coach holds you to it."
	}
	return c
}

// gentle turns a session the coach wants into one a person will start: 25 minutes for a small
// gap, [maxSuggest] for anything bigger. The rest of the gap is the next one.
func gentle(m int) int {
	if m <= 25 {
		return 25
	}
	return maxSuggest
}

func sizeLabel(m int) string {
	if m >= 60 && m%60 == 0 {
		return fmt.Sprintf("%dh", m/60)
	}
	if m > 60 {
		return fmt.Sprintf("%dh %dm", m/60, m%60)
	}
	return fmt.Sprintf("%d min", m)
}

// A miss is something the coach holds the user to: a checkpoint passed under its share of the
// goal, or a task whose deadline passed with the task still open. Each one climbs the same
// ladder (penalties.autoFocus): a warning when it happens, a last warning at warnAgainMs, and at
// autoFocusDelayMs, with nothing started in between, a strict focus session started by the
// coach. Every rung is its own nudge id, so every device notifies once per rung.
type miss struct {
	ts     int64
	ref    string // ledger ref of the coach-auto row: "date@HH:MM" or "task:<id>"
	what   string // "the noon checkpoint" | the task's title
	taskID int64
	mins   int
}

const (
	warnAgainMs = 30 * 60 * 1000
	// A miss older than this is left to the day's settlement: a server that was down all
	// afternoon shouldn't start a session for something from hours ago the moment it's back.
	missStaleMs = autoFocusDelayMs + 2*60*60*1000
)

// latestMiss is today's most recent missed checkpoint: its ledger time and its ref (date@HH:MM).
func (s *Server) latestMiss(u *User) (ts int64, ref string) {
	_ = s.db.QueryRow(`SELECT ts, ref FROM ledger WHERE user_id=? AND reason='coach-miss' AND ref LIKE ? ORDER BY ts DESC LIMIT 1`, u.ID, u.today()+"@%").Scan(&ts, &ref)
	return
}

// currentMiss is the newest of today's missed checkpoint and today's newest overdue task.
func (s *Server) currentMiss(u *User) *miss {
	var m *miss
	if ts, ref := s.latestMiss(u); ts != 0 {
		_, at, _ := strings.Cut(ref, "@")
		h, _ := strconv.Atoi(strings.TrimSuffix(at, ":00"))
		m = &miss{ts: ts, ref: ref, what: "the " + hourLabel(h) + " checkpoint", mins: s.catchUp(u, ref)}
	}
	var id, due int64
	var title string
	var est, done int
	// Only plain tasks: an exam just closes, and goal/coach debts are misses already.
	err := s.db.QueryRow(`SELECT id, title, due, est, focus_min FROM tasks WHERE user_id=? AND kind='' AND status='open' AND due>=? AND due<=? ORDER BY due DESC LIMIT 1`,
		u.ID, u.dayStart(u.today()), nowMs()).Scan(&id, &title, &due, &est, &done)
	if err == nil && (m == nil || due > m.ts) {
		m = &miss{ts: due, ref: fmt.Sprintf("task:%d", id), what: title, taskID: id,
			mins: clampInt(roundUp5(est*25-done), 25, maxSuggest)}
	}
	return m
}

func (s *Server) sessionSince(u *User, ts int64) bool {
	var n int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM sessions WHERE user_id=? AND started>=?`, u.ID, ts).Scan(&n)
	return n > 0
}

// catchUp is how long a session should be to get back toward the checkpoint that was missed:
// the gap, but never past [maxSuggest], since the coach may start it by itself.
func (s *Server) catchUp(u *User, ref string) int {
	goal, _, _ := s.dayGoal(u)
	_, at, _ := strings.Cut(ref, "@")
	share := 0.9
	for _, c := range checkpointPlan {
		if fmt.Sprintf("%02d:00", c.hour) == at {
			share = c.share
		}
	}
	need := roundUp5(int(math.Ceil(float64(goal) * share)))
	return clampInt(roundUp5(need-s.liveFocus(u)), 25, maxSuggest)
}

// awake: the coach doesn't start sessions at night, when a deadline set for midnight or an
// 11 PM checkpoint would otherwise lock the phone of someone asleep.
func awake(u *User) bool {
	h := u.now().Hour()
	return h >= 7 && h < 23
}

// autoFocus starts the catch-up session itself when a miss has had both warnings and nothing
// was started. It is a strict session like any other: every device locks distractions, it
// ends on its own at its end time, and giving up costs what giving up costs. A task's session
// is tied to the task, so its minutes count on it and 25 of them work off its lockdown.
// Called from freshUser under s.mu, so the ticker starts it on time with every device asleep.
func (s *Server) autoFocus(u *User) bool {
	if !u.Rules.Penalties.AutoFocus {
		return false
	}
	m := s.currentMiss(u)
	if m == nil || nowMs() < m.ts+autoFocusDelayMs || nowMs() > m.ts+missStaleMs || s.ledgerCount(u.ID, "coach-auto", m.ref) > 0 {
		return false
	}
	// Anything started since the miss (kept, given up or running) was the user answering it.
	if s.activeFocus(u.ID) != nil || s.sessionSince(u, m.ts) || !awake(u) {
		return false
	}
	start := nowMs()
	f := FocusState{Mode: "focus", WorkMin: m.mins, Cycles: 1, Strict: true, Started: start}
	f.Phases = phasesFor(&f)
	f.Ends = f.Phases[len(f.Phases)-1].End
	seed := randSeed()
	species := s.pickSpecies(u, "", m.mins, seed)
	task, label := m.taskID, "Catch-up, started by the coach"
	if task == 0 {
		if ex := s.examPlans(u); len(ex) > 0 {
			task = ex[0].ID
		}
	} else {
		label = truncate("Overdue: "+m.what, 80)
	}
	_, err := s.db.Exec(`INSERT INTO sessions(user_id, device_id, mode, label, task_id, started, ends, work_min, break_min, cycles, strict, categories, seed, species)
		VALUES(?,0,'focus',?,?,?,?,?,0,1,1,?,?,?)`, u.ID, label, task, start, f.Ends, m.mins, mustJSON(u.Rules.FocusCategories), seed, species)
	if err != nil {
		return false
	}
	s.addLedger(u.ID, 0, 0, "coach-auto", m.ref)
	return true
}

// nudge is the reminder for right now, if there is one. Every device notifies once per ID.
func (s *Server) nudge(u *User, f *FocusState) *Nudge {
	m := s.currentMiss(u)
	if m == nil {
		return nil
	}
	clockAt := func(ms int64) string { return time.UnixMilli(ms).In(u.loc).Format("3:04 PM") }
	if s.ledgerCount(u.ID, "coach-auto", m.ref) > 0 {
		if f != nil && f.Started >= m.ts {
			return &Nudge{ID: "auto:" + m.ref, Level: 3, Title: "Focus started",
				Body: fmt.Sprintf("Two warnings and nothing started, so the coach started %d minutes of focus for %s. Distractions are locked until %s.", f.WorkMin, m.what, clockAt(f.Ends))}
		}
		return nil
	}
	now := nowMs()
	if s.activeFocus(u.ID) != nil || s.sessionSince(u, m.ts) || now > m.ts+autoFocusDelayMs+15*60*1000 {
		return nil
	}
	verb := "You missed " + m.what
	if m.taskID != 0 {
		verb = fmt.Sprintf("“%s” is overdue", m.what)
	}
	if !u.Rules.Penalties.AutoFocus {
		return &Nudge{ID: "miss:" + m.ref, Level: 1, Title: "Time to focus",
			Body: fmt.Sprintf("%s. %d minutes of focus now helps you catch up.", verb, m.mins)}
	}
	at := m.ts + autoFocusDelayMs
	if !awake(u) {
		return &Nudge{ID: "miss:" + m.ref, Level: 1, Title: "Time to focus",
			Body: fmt.Sprintf("%s. Start %d minutes of focus.", verb, m.mins)}
	}
	if now >= m.ts+warnAgainMs {
		return &Nudge{ID: "last:" + m.ref, Level: 2, At: at, Title: "Last reminder",
			Body: fmt.Sprintf("%s and nothing's started. At %s Canopy starts %d minutes of strict focus for you.", verb, clockAt(at), m.mins)}
	}
	return &Nudge{ID: "miss:" + m.ref, Level: 1, At: at, Title: "Time to focus",
		Body: fmt.Sprintf("%s. Start %d minutes now. If nothing's started by %s, Canopy starts it for you.", verb, m.mins, clockAt(at))}
}
