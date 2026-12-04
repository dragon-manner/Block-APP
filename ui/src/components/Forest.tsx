import { TreeShape } from './Tree';
import { Butterfly, Deer, Pond, Rabbit, Scene, type Sky, type Weather } from './Scene';
import type { SessionRow } from '../types';

// A week's sessions planted on one island, under a sky that tells you how the week went.
// Positions come from the week's seed and each tree's index, with a fixed spacing, so a tree
// planted on Tuesday stays where it is when Friday's trees arrive. Depth is faked by size:
// trees further back are smaller and drawn first. Wildlife moves in as the forest grows.

function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RY = 44;

export const TIERS = [
  { min: 0, name: 'Bare ground' },
  { min: 1, name: 'Sapling patch' },
  { min: 5, name: 'Grove' },
  { min: 12, name: 'Woodland' },
  { min: 25, name: 'Forest' },
  { min: 40, name: 'Old growth' },
];
export const tierOf = (n: number) => [...TIERS].reverse().find((t) => n >= t.min)!;

/** The week's weather, from how it went: storm and rain where trees withered, fog over bare
 *  ground, wind and sun as it fills, golden light (or the northern lights at night) for a big
 *  week. The seed picks between equal moods so neighbouring weeks don't all look the same. */
export function forestWeather(grown: number, withered: number, month = new Date().getMonth(), seed = 0, night = false): Weather {
  const winter = month === 11 || month <= 1;
  const monsoon = month >= 5 && month <= 8;
  const pick = <T,>(xs: T[]) => xs[Math.abs(seed) % xs.length];
  if (grown + withered === 0) return 'fog';
  if (withered >= Math.max(2, grown * 0.4)) return 'storm';
  if (withered > 0) return winter ? 'snow' : monsoon ? 'rain' : pick(['rain', 'drizzle'] as Weather[]);
  if (grown >= 12) return night ? 'aurora' : 'golden';
  if (grown >= 6) return pick(['clear', 'clear', 'windy'] as Weather[]);
  if (grown >= 3) return pick(['clear', 'windy', 'cloudy'] as Weather[]);
  return monsoon ? 'drizzle' : 'cloudy';
}

export const WEATHER_WORDS: Record<Weather, string> = {
  clear: 'Clear skies',
  cloudy: 'A few clouds',
  rain: 'Rain over withered trees',
  snow: 'Snow over withered trees',
  storm: 'Storm: too many trees withered',
  fog: 'Fog over bare ground',
  windy: 'A good breeze',
  drizzle: 'A light drizzle',
  golden: 'Golden light: a big week',
  aurora: 'Northern lights: a big week',
};

const GROUND: Record<Sky, [string, string, string]> = {
  dawn: ['#3E6B4E', '#4E8460', '#5E9A6F'],
  day: ['#3F8A55', '#4FA866', '#62BE78'],
  dusk: ['#3D4B4E', '#4A5D57', '#566E62'],
  night: ['#16262A', '#1C3134', '#233C3E'],
};

function spots(n: number, seed: number, CX: number, CY: number, RX: number) {
  const r = rng(seed);
  const pts: { x: number; y: number }[] = [];
  const dmin = 30;
  for (let i = 0; i < n; i++) {
    let best = { x: CX, y: CY, d: -1 };
    for (let k = 0; k < 40; k++) {
      const a = r() * Math.PI * 2;
      const m = Math.sqrt(r());
      const x = CX + Math.cos(a) * m * RX * 0.88;
      const y = CY + Math.sin(a) * m * RY * 0.75;
      const d = Math.min(Infinity, ...pts.map((p) => Math.hypot(p.x - x, (p.y - y) * 2.2)));
      if (d > best.d) best = { x, y, d };
      if (d >= dmin) break;
    }
    pts.push({ x: best.x, y: best.y });
  }
  return pts;
}

/** A withered session: a low stump, not a bare tree. Full-height grey trees made a week of
 *  give-ups look like a fuller grove than the trees actually grown. Same 100x100 box as a tree. */
function Stump() {
  return (
    <g>
      <ellipse cx="50" cy="92" rx="13" ry="3" fill="#000" opacity=".25" />
      <path d="M41 92 L42.5 79 L45 81 L47 77 L50 80.5 L53 76.5 L55.5 80 L58 78 L59 92 Z" fill="#6B6660" />
      <path d="M44 92 L45 82 M50 92 L50.5 81 M55 92 L55.6 82" stroke="#57524C" stroke-width=".8" />
      <path d="M41 92 q-5 0 -8 1.5 M59 92 q5 0 8 1.5" stroke="#6B6660" stroke-width="2" stroke-linecap="round" fill="none" />
      <path d="M53 77.5 l4 -7 m-1.2 2.4 l3 -1" stroke="#6B6660" stroke-width="1.3" stroke-linecap="round" fill="none" />
    </g>
  );
}

export function Forest({ sessions, seed, onPick, compact, animate, label, sky = 'day', weather, width = 400, height = 230, rainbow }: {
  sessions: SessionRow[]; seed: number; onPick?: (s: SessionRow) => void; compact?: boolean; animate?: boolean; label?: string; sky?: Sky; weather?: Weather;
  width?: number; height?: number; rainbow?: boolean;
}) {
  const alive = !compact || animate;
  const W = width, H = height, CX = W / 2, CY = H - 54, RX = W / 2 - 14;
  const list = [...sessions].sort((a, b) => a.started - b.started);
  const grown = list.filter((x) => x.status === 'completed').length;
  const wx = weather ?? forestWeather(grown, list.length - grown, new Date().getMonth(), seed, sky === 'night');
  const pts = spots(list.length, seed, CX, CY, RX);
  // Wide scenes (the Today hero) spread the island, so trees scale up with it.
  const base = (list.length > 36 ? 58 : list.length > 18 ? 70 : list.length > 10 ? 82 : 92) * Math.min(1.35, Math.max(1, W / 520));
  const placed = list
    .map((s, i) => {
      const p = pts[i];
      const depth = 0.72 + 0.42 * ((p.y - (CY - RY)) / (2 * RY));
      const dead = s.status !== 'completed';
      const size = base * depth * (dead ? 0.62 : 0.78 + 0.32 * Math.min(1, s.minutes / 90));
      return { s, i, x: p.x, y: p.y, size, dead };
    })
    .sort((a, b) => a.y - b.y);
  const r = rng(seed ^ 0x5bd1e995);
  const tufts = Array.from({ length: compact ? 8 : 26 }, () => {
    const a = r() * Math.PI * 2, m = Math.sqrt(r());
    return { x: CX + Math.cos(a) * m * RX * 0.92, y: CY + Math.sin(a) * m * RY * 0.85 };
  });
  const flowers = compact ? [] : Array.from({ length: Math.min(18, grown * 2) }, (_, i) => {
    const a = r() * Math.PI * 2, m = Math.sqrt(r());
    return { x: CX + Math.cos(a) * m * RX * 0.9, y: CY + Math.sin(a) * m * RY * 0.82, c: ['#FFD15C', '#FF8DB4', '#FFFFFF', '#BFA3FF'][i % 4] };
  });
  const [g1, g2, g3] = GROUND[sky];
  const day = sky !== 'night';
  return (
    <Scene sky={sky} weather={wx} width={W} height={H} lite={compact} rainbow={rainbow} birds={compact ? 0 : 1 + Math.min(3, Math.floor(grown / 8))} label={label ?? `${grown} trees`}>
      <ellipse cx={CX} cy={CY + 10} rx={RX} ry={RY} fill="#000" opacity=".25" />
      <ellipse cx={CX} cy={CY} rx={RX} ry={RY} fill={g1} />
      <ellipse cx={CX} cy={CY - 3} rx={RX - 8} ry={RY - 6} fill={g2} />
      <ellipse cx={CX - 30} cy={CY - 8} rx={RX - 70} ry={RY - 22} fill={g3} opacity=".5" />
      {!compact && grown >= 20 && <Pond x={CX + RX * 0.58} y={CY + 14} w={64} />}
      {tufts.map((t, i) => (
        <path key={i} d={`M${t.x - 2} ${t.y} l 1 -4 M${t.x} ${t.y} l 0 -5 M${t.x + 2} ${t.y} l -1 -4`} stroke={g3} stroke-width="1.1" stroke-linecap="round" />
      ))}
      {flowers.map((f, i) => <circle key={'f' + i} cx={f.x} cy={f.y} r="1.6" fill={f.c} />)}
      {placed.map(({ s, i, x, y, size, dead }) => (
        <g key={s.id} class="forest-tree" style={{ animationDelay: `${Math.min(1.2, i * 0.045)}s` }} onClick={() => onPick?.(s)}>
          <title>{s.label || (dead ? 'Withered' : `${s.minutes} min`)}</title>
          <g transform={`translate(${x - size / 2} ${y - size * 0.92}) scale(${size / 100})`}>
            {dead ? <Stump /> : (
              // Each tree on its own clock and tempo, so the grove moves like wind, not in step.
              <g class={alive ? 'sway' : undefined} style={{ animationDelay: `${-((s.id * 1.7) % 9)}s`, animationDuration: `${6.5 + (s.id % 5) * 0.9}s` }}>
                <TreeShape seed={s.seed} species={s.species} minutes={s.minutes} />
              </g>
            )}
          </g>
        </g>
      ))}
      {alive && grown >= 2 && Array.from({ length: Math.min(compact ? 3 : 6, Math.ceil(grown / 3)) }, (_, k) => {
        const t = placed.filter((p) => !p.dead)[(k * 5) % Math.max(1, grown)];
        return t ? <ellipse key={'lf' + k} class="leaf-fall" cx={t.x} cy={t.y - t.size * 0.62} rx="1.6" ry="1" fill={['#E9C25B', '#C9853A', '#8DBF5A'][k % 3]} style={{ '--d': `${10 + (k % 4) * 3}s`, '--delay': `${k * 2.3}s` } as any} /> : null;
      })}
      {!compact && grown >= 3 && <Rabbit x={CX - 120} y={CY + 22} s={0.9} />}
      {!compact && grown >= 8 && <Rabbit x={CX + 40} y={CY + 28} s={0.8} delay={-2} />}
      {!compact && grown >= 12 && <Deer x={CX - 60} y={CY + 30} s={1.1} />}
      {!compact && grown >= 30 && <Deer x={CX + RX * 0.8} y={CY + 4} s={0.9} flip />}
      {!compact && day && wx === 'clear' && grown >= 1 && (
        <>
          <Butterfly x={CX - 90} y={CY - 40} color="#FFB547" />
          <Butterfly x={CX + 60} y={CY - 56} color="#A78BFA" delay={-3} />
        </>
      )}
      {list.length === 0 && !compact && (
        <text x={CX} y={CY + 4} text-anchor="middle" fill="#E9ECF4" opacity=".75" font-size="12" font-weight="700" font-family="Manrope, system-ui">No trees yet this week</text>
      )}
    </Scene>
  );
}
