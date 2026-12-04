import { catalog, state } from './api';
import type { Enforce, Target } from './types';

// ---- Targets -------------------------------------------------------------------------------

// Ids the catalog doesn't know arrive as "android:<package>", "desktop:<window class>" or
// "web:<domain>". Most of them still have a catalog target (a device on an older catalog, or
// an id stored before the target existed), so they are matched the way the clients match:
// package list, window-class segment, domain suffix. What's left is guessed into the neutral
// categories only (browsing, system): a guess must never put an app in a distracting category
// the devices wouldn't enforce. "Other" is only what nothing recognised.
const BROWSER_PKGS: Record<string, string> = {
  'com.brave.browser': 'Brave', 'com.android.chrome': 'Chrome', 'org.mozilla.firefox': 'Firefox', 'com.sec.android.app.sbrowser': 'Samsung Internet',
  'com.opera.browser': 'Opera', 'com.microsoft.emmx': 'Edge', 'com.duckduckgo.mobile.android': 'DuckDuckGo', 'com.kiwibrowser.browser': 'Kiwi',
  'org.mozilla.focus': 'Firefox Focus', 'com.vivaldi.browser': 'Vivaldi', 'app.vanadium.browser': 'Vanadium',
};
const SYSTEM_HINTS = /(^|[._-])(launcher|systemui|settings|kcm|portal|polkit|plasmashell|krunner|kwin|gnome-shell|xdg|hyprland|waybar|rofi|wofi|fuzzel|walker|swaync|lockscreen|inputmethod|keyboard|packageinstaller|permissioncontroller|documentsui|deskclock|clock|calculator|camera|gallery|files|filemanager|dolphin|nautilus|thunar|spectacle|wallpaper|notification|bluetooth|network|nm|pavucontrol|vending|wellbeing)([._-]|$)/;
const PRETTY: Record<string, string> = {
  'desktop:teams-for-linux': 'Teams', 'desktop:kcm_networkmanagement': 'Network settings', 'desktop:kdesystemsettings': 'System settings',
  'desktop:systemsettings': 'System settings', 'desktop:xdg-desktop-portal-gtk': 'File picker', 'desktop:xdg-desktop-portal-kde': 'File picker',
  'web:mail.google.com': 'Gmail', 'web:search.brave.com': 'Brave Search', 'web:platform.claude.com': 'Claude Console', 'web:github.com': 'GitHub',
  'android:com.google.android.deskclock': 'Clock', 'android:com.android.settings': 'Settings', 'android:com.google.android.gm': 'Gmail',
};

function segs(s: string) {
  return s.toLowerCase().split(/[.\-_ ]/).filter(Boolean);
}

function catalogMatch(id: string): Target | undefined {
  const [kind, rest = ''] = id.split(/:(.*)/s);
  const ts = catalog.value.targets;
  if (kind === 'android') return ts.find((t) => t.android.includes(rest));
  if (kind === 'web') {
    const d = rest.replace(/^www\./, '');
    return ts.find((t) => t.domains.some((m) => d === m || d.endsWith('.' + m)));
  }
  if (kind === 'desktop') {
    const app = rest.toLowerCase();
    return ts.find((t) => t.desktop.some((m) => app === m || (m.endsWith('_') && app.startsWith(m)) || segs(app).includes(m)));
  }
  return undefined;
}

function isBrowserId(id: string) {
  const [kind, rest = ''] = id.split(/:(.*)/s);
  if (kind === 'android') return !!BROWSER_PKGS[rest];
  if (kind === 'desktop') return catalog.value.browsers.some((b) => rest.toLowerCase() === b || segs(rest).includes(b));
  return false;
}

function guessName(id: string, fallbackName: string) {
  if (PRETTY[id]) return PRETTY[id];
  const [kind, rest = id] = id.split(/:(.*)/s);
  if (kind === 'android' && BROWSER_PKGS[rest]) return BROWSER_PKGS[rest];
  if (fallbackName && !/^[A-Z]?[a-z]+([_-][a-z]+)+$/.test(fallbackName)) return fallbackName;
  if (kind === 'web') return rest.replace(/^www\./, '');
  if (kind === 'desktop' && rest.startsWith('kcm_')) return rest.slice(4).replace(/[_-]/g, ' ').replace(/^./, (c) => c.toUpperCase()) + ' settings';
  // "com.spotify.music" is Spotify, not Music: the vendor segment names the app far more
  // often than the product word after it does.
  const generic = ['com', 'org', 'net', 'io', 'in', 'co', 'app', 'apps', 'android', 'www', 'google', 'mobile', 'lite', 'exe', 'for', 'linux', 'desktop', 'browser', 'gtk', 'qt', 'kde'];
  const name = rest.split(/[.\-_]/).filter((p) => p && !generic.includes(p.toLowerCase()))[0] || rest;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

const infoCache = new Map<string, { name: string; category: string; known: boolean }>();

export function targetInfo(id: string, fallbackName = ''): { id: string; name: string; category: string; known: boolean } {
  const override = state.value?.rules.categoryOverrides?.[id];
  const t = catalog.value.targets.find((x) => x.id === id);
  if (t) return { id, name: t.name, category: override || t.category, known: true };
  const key = id + '|' + fallbackName;
  let hit = infoCache.get(key);
  if (!hit) {
    const m = catalogMatch(id);
    const name = guessName(id, fallbackName);
    // A matched target names the row, so the phone's Clock and the catalog's Clock & alarms
    // read as one thing; only browsers keep their own name (they match no target anyway).
    if (m) hit = { name: m.name, category: m.category, known: true };
    else if (isBrowserId(id)) hit = { name: id.startsWith('desktop:') ? `${name} (no site named)` : name, category: 'browsing', known: false };
    else if (SYSTEM_HINTS.test(id.split(':').slice(1).join(':').toLowerCase())) hit = { name, category: 'system', known: false };
    else hit = { name, category: 'other', known: false };
    infoCache.set(key, hit);
  }
  return { id, name: hit.name, category: override || hit.category, known: hit.known };
}

/** Where a category sits on the one question that matters: is this time well spent. */
export type Bucket = 'productive' | 'neutral' | 'distracting';
export function bucketOf(category: string): Bucket {
  if (catalog.value.categories.find((c) => c.id === category)?.distracting) return 'distracting';
  return category === 'work' ? 'productive' : 'neutral';
}
export const BUCKETS: { id: Bucket; label: string; color: string }[] = [
  { id: 'productive', label: 'Productive', color: '#9887ef' },
  { id: 'neutral', label: 'Neutral', color: '#7C808C' },
  { id: 'distracting', label: 'Distracting', color: '#e76624' },
];

export function categoryName(id: string) {
  return catalog.value.categories.find((c) => c.id === id)?.name ?? id;
}

export const distractingCategories = () => catalog.value.categories.filter((c) => c.distracting).map((c) => c.id);

export function pickableTargets(): Target[] {
  return catalog.value.targets;
}

// ---- Data colours ----------------------------------------------------------------------------
// Categories use the validated dataviz palette (dark steps; passes CVD and contrast on the
// graphite surface), in a fixed slot per category so a filter never repaints the rest. The
// eight hues are all spoken for; System and Other are neutral greys of different lightness
// rather than generated ninth and tenth hues. Devices get their own soft tints so a device
// never shares a colour with a category in the same chart. Everything is labelled as well.

export type Ink = { color: string; hatch: boolean; slot: number; text: string };
const CAT_ORDER = ['social', 'video', 'games', 'news', 'shopping', 'messaging', 'work', 'browsing', 'system', 'other'];
const CAT_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263', '#A2A5AF', '#5F626C'];
export const INKS = CAT_COLORS;
const DEVICE_COLORS = ['#7DD3FC', '#FDBA74', '#C4B5FD', '#86EFAC', '#FDA4AF', '#FDE68A'];

export function catInk(id: string): Ink {
  let i = CAT_ORDER.indexOf(id);
  if (i < 0) i = CAT_ORDER.length - 1;
  return { color: CAT_COLORS[i], hatch: false, slot: i, text: i === 3 || i === 8 ? '#0b0b0b' : '#ffffff' };
}
export function inkCss(i: Ink) {
  return i.color;
}
export function inkFill(i: Ink) {
  return i.color;
}
export function inkText(i: Ink) {
  return i.text;
}

/** An app's colour is its category's, so the same app reads the same everywhere. */
export function swatch(id: string) {
  return catInk(targetInfo(id).category).color;
}
export function swatchText(id: string) {
  return catInk(targetInfo(id).category).text;
}

export function deviceInk(deviceId: string | number): Ink {
  const ids = (state.value?.devices ?? []).map((d) => String(d.id)).sort((a, b) => Number(a) - Number(b));
  const i = Math.max(0, ids.indexOf(String(deviceId)));
  return { color: DEVICE_COLORS[i % DEVICE_COLORS.length], hatch: false, slot: i, text: '#0b0b0b' };
}
export function deviceColor(deviceId: string | number) {
  return deviceInk(deviceId).color;
}
export function deviceFill(deviceId: string | number) {
  return deviceInk(deviceId).color;
}

// ---- Time ----------------------------------------------------------------------------------

export function dur(sec: number, short = false): string {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return short ? `${h}h${m ? ` ${m}m` : ''}` : `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return sec > 0 ? '<1m' : '0m';
}

export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(ss)}` : `${pad(m)}:${pad(ss)}`;
}

export function when(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(now)) / 86400000);
  const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (diff === 0) return `Today ${t}`;
  if (diff === 1) return `Tomorrow ${t}`;
  if (diff === -1) return `Yesterday ${t}`;
  if (Math.abs(diff) < 7) return `${d.toLocaleDateString([], { weekday: 'short' })} ${t}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${t}`;
}

export function ago(ms: number): string {
  const s = (Date.now() - ms) / 1000;
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export function dateLabel(date: string, style: 'short' | 'long' = 'short') {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return style === 'long'
    ? dt.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })
    : dt.toLocaleDateString([], { weekday: 'short', day: 'numeric' });
}

export function addDays(date: string, n: number) {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

// ---- Enforcement, as the UI explains it ----------------------------------------------------

export function minutesOfDay(d = new Date()) {
  return d.getHours() * 60 + d.getMinutes();
}

export function hhmm(s: string) {
  const [h, m] = s.split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : -1;
}

export function quietActive(e: Enforce, now = new Date()) {
  const q = e.quiet;
  if (!q?.enabled) return false;
  const f = hhmm(q.from), t = hhmm(q.to), m = minutesOfDay(now);
  if (f < 0 || t < 0 || f === t) return false;
  return f < t ? m >= f && m < t : m >= f || m < t;
}

export function currentPhase(e: Enforce, now: number) {
  return e.focus?.phases.find((p) => now >= p.start && now < p.end) ?? null;
}

export function reelTotal(e: Enforce) {
  return e.reels.others + e.reels.mine;
}

export function plural(n: number, one: string, many = one + 's') {
  return `${n} ${n === 1 ? one : many}`;
}

export function cls(...xs: (string | false | null | undefined)[]) {
  return xs.filter(Boolean).join(' ');
}
