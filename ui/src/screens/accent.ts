import { bridge } from '../bridge';

// Themes are earned by level and only swap the accent (--lime): primary buttons, chips, meters.
// Lime is the default again. Cosmetic only: no reward in Canopy may loosen a limit. The pref key
// moves with each default change ('look', 'accent', now 'theme3'): applyAccent saves whatever
// is applied, so an old key can't tell a chosen theme from an old default.
export const ACCENTS = [
  { id: 'lime', name: 'Lime', main: '#C2DE5B', ink: '#141A00', wash: '#1F2914', level: 1 },
  { id: 'marigold', name: 'Marigold', main: '#F0B43C', ink: '#1B1300', wash: '#2A2213', level: 1 },
  { id: 'paper', name: 'Paper', main: '#ECEAE4', ink: '#0E0E0D', wash: '#262522', level: 2 },
  { id: 'mint', name: 'Mint', main: '#5CE6B0', ink: '#00281A', wash: '#14291F', level: 4 },
  { id: 'sky', name: 'Sky', main: '#7CC4FF', ink: '#00213A', wash: '#15222E', level: 6 },
  { id: 'lilac', name: 'Lilac', main: '#BFA3FF', ink: '#1E0E45', wash: '#221D30', level: 8 },
  { id: 'rose', name: 'Rose', main: '#FF8DB4', ink: '#3D0019', wash: '#2E1A21', level: 12 },
  { id: 'ember', name: 'Ember', main: '#FF8A4C', ink: '#2A0E00', wash: '#2E1C13', level: 20 },
];

export function currentAccent() {
  return bridge.pref('theme3') || 'lime';
}

export function applyAccent(id = currentAccent()) {
  const a = ACCENTS.find((x) => x.id === id) ?? ACCENTS[0];
  const r = document.documentElement.style;
  r.setProperty('--lime', a.main);
  r.setProperty('--lime-ink', a.ink);
  r.setProperty('--lime-wash', a.wash);
  // The glass look needs the accent at an alpha (tints, the tab indicator) and a darker edge
  // under the pressable buttons. Plain rgb() channels, not color-mix(): Android WebViews
  // before Chrome 111 drop any declaration that uses it and lost every tint.
  const [cr, cg, cb] = [1, 3, 5].map((i) => parseInt(a.main.slice(i, i + 2), 16));
  r.setProperty('--lime-rgb', `${cr}, ${cg}, ${cb}`);
  r.setProperty('--lime-deep', `rgb(${Math.round(cr * 0.62)}, ${Math.round(cg * 0.62)}, ${Math.round(cb * 0.62)})`);
  bridge.pref('theme3', a.id);
}
