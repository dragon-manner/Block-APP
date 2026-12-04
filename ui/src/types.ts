// Mirrors of the server's JSON (server/*.go). Keep field names in lockstep with the Go tags.

export type AppLimit = { target: string; minutes: number };
export type Quiet = { enabled: boolean; from: string; to: string; blockReels: boolean; categories: string[] };
export type Penalties = {
  overdueReels: number; overdueCoins: number; lockdown: boolean; giveUpCoins: number; giveUpReels: number;
  missedGoalCoins: number; missedGoalReels: number; goalLockdown: boolean; escalate: boolean; breaksLost: number;
  coachLockdown: boolean; autoFocus: boolean;
};
export type Taper = { enabled: boolean; goal: number; weeklyDrop: number; started: string };
export type Rules = {
  reelLimit: number | null;
  appLimits: AppLimit[];
  quiet: Quiet;
  focusCategories: string[];
  penalties: Penalties;
  taper: Taper;
  categoryOverrides: Record<string, string>;
  dailyFocusGoal: number;
};

export type Phase = { kind: 'work' | 'break'; start: number; end: number };
export type Focus = {
  id: number; mode: 'focus' | 'pomodoro'; label: string; taskId: number;
  started: number; ends: number; workMin: number; breakMin: number; cycles: number;
  strict: boolean; categories: string[]; phases: Phase[]; seed: number; deviceId: number;
};

export type Enforce = {
  now: number; date: string; tz: string;
  reels: { limit: number | null; base: number | null; bonus: number; penalty: number; others: number; mine: number };
  limits: { target: string; minutes: number; others: number; mine: number }[];
  focus: Focus | null;
  lockdown: { active: boolean; tasks: string[]; categories: string[] };
  quiet: Quiet;
  passUntil: number;
  categoryOverrides: Record<string, string>;
  armed: boolean;
  nudge: { id: string; title: string; body: string; at: number; level: 1 | 2 | 3 } | null;
};

export type UsageRow = { target: string; name: string; seconds: number; opens: number; reels: number; byDevice: Record<string, number> };
export type DaySummary = {
  date: string; seconds: number; byDevice: Record<string, number>; reels: number; pickups: number;
  focusMin: number; apps: UsageRow[]; hours: Record<string, number[]>; reelLimit: number | null; result: string;
  /** Seconds per app, /history only (server DaySummary.Targets). */
  targets?: Record<string, number>;
};

export type Task = {
  id: number; title: string; notes: string; due: number; est: number; focusMin: number;
  status: 'open' | 'done'; created: number; doneAt: number; penalized: boolean; debtCleared: boolean;
  kind: '' | 'exam' | 'goal' | 'coach';
};

export type Wallet = {
  coins: number; xp: number; level: number; levelFloor: number; levelNext: number; streak: number; bestStreak: number; freezes: number;
  breaks: number; breakCap: number; breakToday: number; breakDaily: number; offences: number;
  /** Rupees in the wish jar (server wishes.go). */
  jar: number;
};
export type Quest = { id: string; kind: 'daily' | 'weekly'; title: string; progress: number; goal: number; coins: number; breaks: number; claimed: boolean };
export type Wish = {
  id: number; title: string; icon: string; price: number; needStreak: number; needLevel: number;
  created: number; earned: number; saved: number; ready: boolean;
};
export type Chest = { ready: boolean; opened: boolean; coins: number; jar: number; breaks: number; rare: boolean; need: number };
export type Species = { id: string; name: string; minMin: number; level: number; price: number; owned: boolean };
export type ShopItem = { id: string; name: string; desc: string; price: number; left: number; disabled: string; kind: 'seed' | 'protect' | 'extra' };
export type Achievement = {
  id: string; group: string; title: string; desc: string; tier: 1 | 2 | 3 | 4 | 5; goal: number; progress: number;
  coins: number; xp: number; breaks: number; unlocked: number;
};
export type Checkpoint = { at: string; ts: number; need: number; have: number; status: 'upcoming' | 'next' | 'met' | 'missed' };
export type Coach = {
  score: number; weekScore: number; days: { date: string; score: number; focus: number; distracting: number }[];
  mood: 'locked' | 'focusing' | 'behind' | 'onTrack' | 'ahead' | 'done' | 'rest';
  headline: string; detail: string; action: { kind: 'focus' | 'break' | 'task' | 'none'; minutes: number; taskId: number; label: string };
  checkpoints: Checkpoint[]; goal: number; goalSet: boolean; focus: number; distracting: number; lockdown: boolean;
  autoFocus: boolean; baseGoal: number;
  exams: { id: number; title: string; due: number; daysLeft: number; need: number; done: number; perDay: number }[];
};
export type Device = { id: number; name: string; platform: string; lastSeen: number; status: any; online: boolean };

export type State = {
  user: { id: number; email: string; tz: string };
  deviceId: number;
  rules: Rules;
  pending: Rules | null;
  pendingFrom: string;
  enforce: Enforce;
  today: DaySummary;
  tasks: Task[];
  wallet: Wallet;
  shop: ShopItem[];
  quests: Quest[];
  wishes: Wish[];
  chest: Chest;
  species: Species[];
  focusSpecies: string;
  devices: Device[];
  achievements: Achievement[];
  coach: Coach;
  stats: { sessions: number; focusMinutes: number; tasksDone: number; withered: number; focusGoal: number };
};

export type SessionRow = { id: number; mode: string; label: string; taskId: number; started: number; ended: number; minutes: number; status: 'completed' | 'abandoned'; seed: number; reason: string; species: string; pos?: string };

export type Category = { id: string; name: string; distracting: boolean };
export type Target = { id: string; name: string; category: string; reels?: boolean; android: string[]; domains: string[]; desktop: string[] };
export type Catalog = { version: number; categories: Category[]; targets: Target[]; browsers: string[] };
