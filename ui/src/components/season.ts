// The time of year, as Canopy dresses for it: a season (Indian calendar: the monsoon is a season
// of its own) and, around its dates, a festival. Scene.tsx draws them; Today greets with them.
// Cosmetic only. Lunar festivals move every year, so their dates are listed per year; a year
// that isn't listed simply has no lunar festival rather than a wrong one.

export type Season = 'winter' | 'spring' | 'summer' | 'monsoon' | 'autumn';
export type FestivalId = 'newyear' | 'sankranti' | 'republic' | 'holi' | 'eid' | 'independence' | 'ganesh' | 'navratri' | 'diwali' | 'christmas';
export type Festival = { id: FestivalId; name: string; greeting: string; hue: string };

const FESTIVALS: Record<FestivalId, Omit<Festival, 'id'>> = {
  newyear: { name: 'New Year', greeting: 'Happy New Year', hue: '#FCD34D' },
  sankranti: { name: 'Makar Sankranti', greeting: 'Happy Sankranti', hue: '#FB923C' },
  republic: { name: 'Republic Day', greeting: 'Happy Republic Day', hue: '#FB923C' },
  holi: { name: 'Holi', greeting: 'Happy Holi', hue: '#F472B6' },
  eid: { name: 'Eid', greeting: 'Eid Mubarak', hue: '#5EE08F' },
  independence: { name: 'Independence Day', greeting: 'Happy Independence Day', hue: '#FB923C' },
  ganesh: { name: 'Ganesh Chaturthi', greeting: 'Ganpati Bappa Morya', hue: '#FDBA74' },
  navratri: { name: 'Navratri', greeting: 'Happy Navratri', hue: '#F472B6' },
  diwali: { name: 'Diwali', greeting: 'Happy Diwali', hue: '#FCD34D' },
  christmas: { name: 'Christmas', greeting: 'Merry Christmas', hue: '#F87171' },
};

// [first day, last day] per year, inclusive. Fixed-date festivals are in fixedWindows.
const LUNAR: Partial<Record<FestivalId, Record<number, [string, string]>>> = {
  holi: { 2026: ['03-03', '03-04'], 2027: ['03-21', '03-22'], 2028: ['03-10', '03-11'] },
  eid: { 2026: ['03-20', '03-21'], 2027: ['03-09', '03-10'], 2028: ['02-26', '02-27'] },
  ganesh: { 2026: ['09-14', '09-24'], 2027: ['09-04', '09-14'], 2028: ['08-23', '09-02'] },
  navratri: { 2026: ['10-11', '10-20'], 2027: ['09-30', '10-09'], 2028: ['09-19', '09-28'] },
  diwali: { 2026: ['11-06', '11-10'], 2027: ['10-27', '10-31'], 2028: ['10-15', '10-19'] },
};

const fixedWindows: [FestivalId, string, string][] = [
  ['newyear', '01-01', '01-01'],
  ['sankranti', '01-14', '01-15'],
  ['republic', '01-26', '01-26'],
  ['independence', '08-15', '08-15'],
  ['christmas', '12-20', '12-26'],
  ['newyear', '12-31', '12-31'],
];

const md = (d: Date) => `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function festivalOn(d = new Date()): Festival | null {
  // A way to preview one: localStorage['keel.festival'] = 'diwali'.
  let forced: string | null = null;
  try { forced = localStorage.getItem('keel.festival'); } catch {}
  if (forced && forced in FESTIVALS) return { id: forced as FestivalId, ...FESTIVALS[forced as FestivalId] };
  const k = md(d);
  for (const [id, years] of Object.entries(LUNAR) as [FestivalId, Record<number, [string, string]>][]) {
    const w = years[d.getFullYear()];
    if (w && k >= w[0] && k <= w[1]) return { id, ...FESTIVALS[id] };
  }
  for (const [id, a, b] of fixedWindows) if (k >= a && k <= b) return { id, ...FESTIVALS[id] };
  return null;
}

export function seasonOn(d = new Date()): Season {
  let forced: string | null = null;
  try { forced = localStorage.getItem('keel.season'); } catch {}
  if (forced && ['winter', 'spring', 'summer', 'monsoon', 'autumn'].includes(forced)) return forced as Season;
  const m = d.getMonth();
  return m === 11 || m <= 1 ? 'winter' : m <= 3 ? 'spring' : m === 4 ? 'summer' : m <= 8 ? 'monsoon' : 'autumn';
}

/** Marks the document so the chrome can dress up too (styles.css [data-festival]). */
export function applySeason() {
  const f = festivalOn();
  const r = document.documentElement;
  r.dataset.season = seasonOn();
  if (f) {
    r.dataset.festival = f.id;
    r.style.setProperty('--festival', f.hue);
  } else {
    delete r.dataset.festival;
  }
}
