package main

import (
	"sort"
	"strings"
	"time"
)

// Achievements are milestones that unlock on their own: the server checks them on every
// freshUser (so the 20s ticker grants them even with every device asleep) and pays each one
// exactly once through an "ach:<id>" ledger row, whose timestamp is the unlock time the
// clients show and toast. Nothing here can loosen a rule: rewards are coins, XP and break
// minutes, and break minutes still go through the capped bank (addLedgerB).
//
// IDs never change once shipped: they are the ledger key, and renaming one would pay it again.

type Achievement struct {
	ID       string `json:"id"`
	Group    string `json:"group"` // trees | focus | tasks | streak | discipline | collection
	Title    string `json:"title"`
	Desc     string `json:"desc"`
	Tier     int    `json:"tier"` // 1 common … 5 legendary
	Goal     int    `json:"goal"`
	Progress int    `json:"progress"`
	Coins    int    `json:"coins"`
	XP       int    `json:"xp"`
	Breaks   int    `json:"breaks"`
	Unlocked int64  `json:"unlocked"` // ms; 0 while locked
}

type achDef struct {
	id, group, metric, title, desc string
	goal, tier                     int
}

// What each tier pays. Legendary is meant to feel like an event: a fat coin purse and an
// hour in the bank (capped at breakBankCap like every other earning).
var tierPay = [6][3]int{{}, {25, 50, 5}, {60, 120, 10}, {150, 300, 20}, {400, 800, 40}, {1000, 2000, 60}}

var achDefs = []achDef{
	{"trees-1", "trees", "trees", "First seed", "Finish your first focus session.", 1, 1},
	{"trees-10", "trees", "trees", "Copse", "Grow 10 trees.", 10, 1},
	{"trees-50", "trees", "trees", "Grove keeper", "Grow 50 trees.", 50, 2},
	{"trees-100", "trees", "trees", "Woodland", "Grow 100 trees.", 100, 3},
	{"trees-250", "trees", "trees", "Forester", "Grow 250 trees.", 250, 4},
	{"trees-500", "trees", "trees", "Old growth", "Grow 500 trees.", 500, 5},
	{"week-12", "trees", "bestWeek", "Woodland week", "12 trees in one week.", 12, 2},
	{"week-25", "trees", "bestWeek", "Forest week", "25 trees in one week.", 25, 3},
	{"week-40", "trees", "bestWeek", "Old-growth week", "40 trees in one week.", 40, 5},

	{"hours-1", "focus", "focusHours", "First hour", "One hour of focus, all told.", 1, 1},
	{"hours-10", "focus", "focusHours", "Ten hours", "10 hours of focus.", 10, 2},
	{"hours-50", "focus", "focusHours", "Fifty hours", "50 hours of focus.", 50, 3},
	{"hours-100", "focus", "focusHours", "Hundred hours", "100 hours of focus.", 100, 4},
	{"hours-500", "focus", "focusHours", "Deep roots", "500 hours of focus.", 500, 5},
	{"long-60", "focus", "longest", "The hour", "One unbroken 60-minute session.", 60, 1},
	{"long-120", "focus", "longest", "Two-hour block", "One unbroken two-hour session.", 120, 3},
	{"long-180", "focus", "longest", "Three-hour monk", "One unbroken three-hour session.", 180, 4},
	{"long-240", "focus", "longest", "Four hours, no phone", "One unbroken four-hour session.", 240, 5},
	{"day-120", "focus", "bestDay", "Two-hour day", "Two focused hours in one day.", 120, 2},
	{"day-240", "focus", "bestDay", "Four-hour day", "Four focused hours in one day.", 240, 3},
	{"day-360", "focus", "bestDay", "Six-hour day", "Six focused hours in one day.", 360, 4},
	{"day-480", "focus", "bestDay", "Full shift", "Eight focused hours in one day.", 480, 5},
	{"sets-1", "focus", "sets", "Full set", "Finish a 4-round Pomodoro set.", 1, 1},
	{"sets-10", "focus", "sets", "Ten sets", "Finish 10 Pomodoro sets.", 10, 2},
	{"sets-50", "focus", "sets", "Tomato farmer", "Finish 50 Pomodoro sets.", 50, 4},
	{"early-1", "focus", "early", "Early bird", "Start a session before 8 AM.", 1, 1},
	{"early-10", "focus", "early", "Dawn shift", "10 sessions started before 8 AM.", 10, 2},

	{"tasks-1", "tasks", "tasks", "Ticked", "Finish a task.", 1, 1},
	{"tasks-10", "tasks", "tasks", "Closer", "Finish 10 tasks.", 10, 1},
	{"tasks-50", "tasks", "tasks", "Finisher", "Finish 50 tasks.", 50, 2},
	{"tasks-100", "tasks", "tasks", "Hundred done", "Finish 100 tasks.", 100, 3},
	{"tasks-500", "tasks", "tasks", "Machine", "Finish 500 tasks.", 500, 5},
	{"ontime-5", "tasks", "onTime", "Punctual", "5 tasks done before their deadline.", 5, 1},
	{"ontime-25", "tasks", "onTime", "Reliable", "25 tasks done before their deadline.", 25, 2},
	{"ontime-100", "tasks", "onTime", "Clockwork", "100 tasks done before their deadline.", 100, 4},
	{"debts-1", "tasks", "debts", "Paid up", "Work off a lockdown.", 1, 1},
	{"debts-10", "tasks", "debts", "Debt collector", "Work off 10 lockdowns.", 10, 2},

	{"streak-3", "streak", "bestStreak", "Three in a row", "A 3-day streak.", 3, 1},
	{"streak-7", "streak", "bestStreak", "Steady week", "A 7-day streak.", 7, 2},
	{"streak-14", "streak", "bestStreak", "Fortnight", "A 14-day streak.", 14, 3},
	{"streak-30", "streak", "bestStreak", "Steady month", "A 30-day streak.", 30, 4},
	{"streak-100", "streak", "bestStreak", "Hundred days", "A 100-day streak.", 100, 5},
	{"clean-1", "streak", "cleanDays", "Clean day", "A day inside every limit, goal met.", 1, 1},
	{"clean-10", "streak", "cleanDays", "Ten clean days", "10 clean days.", 10, 2},
	{"clean-30", "streak", "cleanDays", "Thirty clean days", "30 clean days.", 30, 3},
	{"clean-100", "streak", "cleanDays", "Hundred clean days", "100 clean days.", 100, 4},
	{"goal-1", "streak", "goalDays", "Goal", "Hit the daily focus goal.", 1, 1},
	{"goal-7", "streak", "goalDays", "Seven goals", "Hit the focus goal on 7 days.", 7, 2},
	{"goal-30", "streak", "goalDays", "Thirty goals", "Hit the focus goal on 30 days.", 30, 3},
	{"goal-100", "streak", "goalDays", "Hundred goals", "Hit the focus goal on 100 days.", 100, 5},

	{"noreels-1", "discipline", "zeroReels", "Reel-free day", "A whole day without a single reel.", 1, 1},
	{"noreels-7", "discipline", "zeroReels", "Reel-free week", "7 days without reels.", 7, 3},
	{"noreels-30", "discipline", "zeroReels", "Unhooked", "30 days without reels.", 30, 5},
	{"light-1", "discipline", "lightDays", "Light day", "Under two hours of screen time in a day.", 1, 1},
	{"light-10", "discipline", "lightDays", "Light month", "10 days under two hours.", 10, 3},
	{"coach-10", "discipline", "coachOk", "On pace", "Meet 10 coach checkpoints.", 10, 2},
	{"coach-50", "discipline", "coachOk", "Coached", "Meet 50 coach checkpoints.", 50, 3},
	{"coach-200", "discipline", "coachOk", "Self-driving", "Meet 200 coach checkpoints.", 200, 5},
	{"nogiveup-20", "discipline", "cleanRun", "No regrets", "20 trees in a row without giving up.", 20, 3},

	{"species-5", "collection", "species", "Botanist", "Grow 5 different species.", 5, 2},
	{"species-12", "collection", "species", "Arborist", "Grow 12 different species.", 12, 3},
	// Was "every species there is" when there were 24; there are more now, so it says what it counts.
	{"species-24", "collection", "species", "Arboretum", "Grow 24 different species.", 24, 5},
	{"level-5", "collection", "level", "Level 5", "Reach level 5.", 5, 1},
	{"level-10", "collection", "level", "Level 10", "Reach level 10.", 10, 2},
	{"level-20", "collection", "level", "Level 20", "Reach level 20.", 20, 4},
	{"quests-10", "collection", "quests", "Questing", "Claim 10 quests.", 10, 1},
	{"quests-50", "collection", "quests", "Quest master", "Claim 50 quests.", 50, 3},
}

func (s *Server) achievementMetrics(u *User) map[string]int {
	m := map[string]int{}
	q := func(key, sql string, args ...any) {
		var n int
		_ = s.db.QueryRow(sql, args...).Scan(&n)
		m[key] = n
	}
	today := u.today()
	q("tasks", `SELECT COUNT(*) FROM tasks WHERE user_id=? AND status='done' AND kind=''`, u.ID)
	q("onTime", `SELECT COUNT(*) FROM tasks WHERE user_id=? AND status='done' AND kind='' AND due>0 AND done_at<=due`, u.ID)
	q("debts", `SELECT COUNT(*) FROM tasks WHERE user_id=? AND penalized=1 AND debt_cleared=1`, u.ID)
	q("cleanDays", `SELECT COUNT(*) FROM days WHERE user_id=? AND result='clean'`, u.ID)
	q("goalDays", `SELECT COUNT(*) FROM ledger WHERE user_id=? AND reason='focus-goal'`, u.ID)
	q("coachOk", `SELECT COUNT(*) FROM ledger WHERE user_id=? AND reason='coach-ok'`, u.ID)
	q("quests", `SELECT COUNT(*) FROM ledger WHERE user_id=? AND reason LIKE 'quest:%'`, u.ID)
	// Finished days only: today with no reels yet proves nothing.
	q("zeroReels", `SELECT COUNT(*) FROM (SELECT date FROM hours WHERE user_id=? AND date<? GROUP BY date HAVING SUM(reels)=0)`, u.ID, today)
	q("lightDays", `SELECT COUNT(*) FROM (SELECT date FROM usage WHERE user_id=? AND date<? GROUP BY date HAVING SUM(seconds)>1800 AND SUM(seconds)<7200)`, u.ID, today)
	q("species", `SELECT COUNT(DISTINCT species) FROM sessions WHERE user_id=? AND status='completed' AND species<>''`, u.ID)
	m["bestStreak"] = u.Best
	m["level"] = s.wallet(u).Level

	// The session-shaped metrics need local dates and hours, so they're counted here.
	rows, err := s.db.Query(`SELECT started, work_min*cycles, mode, cycles, status FROM sessions WHERE user_id=? AND status IN ('completed','abandoned') ORDER BY started`, u.ID)
	if err == nil {
		perDay, perWeek := map[string]int{}, map[string]int{}
		run := 0
		for rows.Next() {
			var started int64
			var mins, cycles int
			var mode, status string
			_ = rows.Scan(&started, &mins, &mode, &cycles, &status)
			if status != "completed" {
				run = 0
				continue
			}
			run++
			m["cleanRun"] = max(m["cleanRun"], run)
			m["trees"]++
			m["focusMin"] += mins
			m["longest"] = max(m["longest"], mins)
			if mode == "pomodoro" && cycles >= 4 {
				m["sets"]++
			}
			t := time.UnixMilli(started).In(u.loc)
			if t.Hour() < 8 && t.Hour() >= 4 {
				m["early"]++
			}
			d := t.Format("2006-01-02")
			perDay[d] += mins
			perWeek[weekStart(d)]++
		}
		rows.Close()
		for _, v := range perDay {
			m["bestDay"] = max(m["bestDay"], v)
		}
		for _, v := range perWeek {
			m["bestWeek"] = max(m["bestWeek"], v)
		}
		m["focusHours"] = m["focusMin"] / 60
	}
	return m
}

func (s *Server) unlockedAchievements(userID int64) map[string]int64 {
	out := map[string]int64{}
	rows, err := s.db.Query(`SELECT reason, MIN(ts) FROM ledger WHERE user_id=? AND reason LIKE 'ach:%' GROUP BY reason`, userID)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var r string
		var ts int64
		_ = rows.Scan(&r, &ts)
		out[strings.TrimPrefix(r, "ach:")] = ts
	}
	return out
}

func (s *Server) achievements(u *User) []Achievement {
	m := s.achievementMetrics(u)
	got := s.unlockedAchievements(u.ID)
	out := make([]Achievement, 0, len(achDefs))
	for _, d := range achDefs {
		p := tierPay[d.tier]
		out = append(out, Achievement{
			ID: d.id, Group: d.group, Title: d.title, Desc: d.desc, Tier: d.tier, Goal: d.goal,
			Progress: min(m[d.metric], d.goal), Coins: p[0], XP: p[1], Breaks: p[2], Unlocked: got[d.id],
		})
	}
	return out
}

// grantAchievements pays every milestone that is reached and not yet paid. XP from one grant
// can reach a level milestone, which the next pass (the next tick) picks up.
func (s *Server) grantAchievements(u *User) bool {
	m := s.achievementMetrics(u)
	got := s.unlockedAchievements(u.ID)
	var due []achDef
	for _, d := range achDefs {
		if got[d.id] == 0 && m[d.metric] >= d.goal {
			due = append(due, d)
		}
	}
	// Lowest tier first, so a burst of retroactive unlocks lands in a readable order.
	sort.SliceStable(due, func(i, j int) bool { return due[i].tier < due[j].tier })
	for _, d := range due {
		p := tierPay[d.tier]
		s.addLedgerB(u.ID, p[0], p[1], p[2], "ach:"+d.id, d.title)
	}
	return len(due) > 0
}
