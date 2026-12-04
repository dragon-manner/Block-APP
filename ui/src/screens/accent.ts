import { bridge } from '../bridge';

// Themes are earned by level and only swap the accent (--lime keeps its old name): primary
// buttons, chips, meters. Marigold is the default since the graphite redesign. Cosmetic only:
// no reward in Keel may loosen a limit. The pref key moved again, to 'accent': 'look' holds
// 'lime' for everyone who never chose (applyAccent saves the default), so it can't tell a
// chosen lime from the old default.
export const ACCENTS = [
  { id: 'marigold', name: 'Marigold', main: '#F0B43C', ink: '#1B1300', wash: '#2A2213', level: 1 },
  { id: 'paper', name: 'Paper', main: '#ECEAE4', ink: '#0E0E0D', wash: '#262522', level: 2 },
  { id: 'lime', name: 'Lime', main: '#C6F432', ink: '#141A00', wash: '#232A12', level: 3 },
  { id: 'mint', name: 'Mint', main: '#5CE6B0', ink: '#00281A', wash: '#14291F', level: 4 },
  { id: 'sky', name: 'Sky', main: '#7CC4FF', ink: '#00213A', wash: '#15222E', level: 6 },
  { id: 'lilac', name: 'Lilac', main: '#BFA3FF', ink: '#1E0E45', wash: '#221D30', level: 8 },
  { id: 'rose', name: 'Rose', main: '#FF8DB4', ink: '#3D0019', wash: '#2E1A21', level: 12 },
  { id: 'ember', name: 'Ember', main: '#FF8A4C', ink: '#2A0E00', wash: '#2E1C13', level: 20 },
];

export function currentAccent() {
  return bridge.pref('accent') || 'marigold';
}

export function applyAccent(id = currentAccent()) {
  const a = ACCENTS.find((x) => x.id === id) ?? ACCENTS[0];
  const r = document.documentElement.style;
  r.setProperty('--lime', a.main);
  r.setProperty('--lime-ink', a.ink);
  r.setProperty('--lime-wash', a.wash);
  bridge.pref('accent', a.id);
}
