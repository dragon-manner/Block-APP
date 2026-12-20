import { TreeShape } from './Tree';
import { Butterfly, Deer, Pond, Rabbit, Scene, type Sky, type Weather } from './Scene';
import { Pip, type PipMood } from './Pip';
import type { SessionRow } from '../types';

// A week's sessions planted on one island, under a sky that tells you how the week went.
// Positions come from `layout`: hand-placed trees where the user put them, the rest in clear
// ground, stable as the week fills. Depth is faked by size:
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

/** The island's depth, in scene units. It was 44 at every size, and a desktop-wide scene drew a
 *  sliver of ground under a screen of sky; wide scenes get a deeper island (and stand the trees
 *  further apart front to back). Every placement below goes through the same RY. */
const islandRY = (W: number) => Math.round(Math.min(70, Math.max(44, W * 0.066)));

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

/** Bushes are foliage, not ground: drawn in the ground's own colours they read as rocks, and on
 *  dry ground as dark holes. */
const BUSH: Record<Sky, [string, string, string]> = {
  dawn: ['#2F6040', '#3D7A52', '#55956A'],
  day: ['#2E7A45', '#3C9656', '#5BB571'],
  dusk: ['#2D4C40', '#3A5E4E', '#4A735F'],
  night: ['#173A31', '#1F4A3F', '#2B5C4E'],
};

const GROUND: Record<Sky, [string, string, string]> = {
  dawn: ['#3E6B4E', '#4E8460', '#5E9A6F'],
  day: ['#3F8A55', '#4FA866', '#62BE78'],
  dusk: ['#3D4B4E', '#4A5D57', '#566E62'],
  night: ['#16262A', '#1C3134', '#233C3E'],
};

// Tree spacing, in island units (x and y both -1..1 across the ellipse). A tree is far taller
// than the island is deep, so one standing behind another hides it unless they are apart
// sideways: SX is about a canopy's width, and SY makes a full front-to-back gap worth only part
// of that. Measured on the Grove's 640-wide island: a grown canopy is ~0.8 of its tree's size.
const SX = 0.32, SY = 2.2;
/** How much smaller trees are drawn once there are many of them (mirrors `base` below). */
const crowd = (n: number) => (n > 36 ? 0.63 : n > 18 ? 0.76 : n > 10 ? 0.89 : 1);

const parsePos = (pos?: string) => {
  const m = /^([\d.]+),([\d.]+)$/.exec(pos ?? '');
  return m ? { x: Number(m[1]) * 2 - 1, y: Number(m[2]) * 2 - 1 } : null;
};

/** Where each tree of a week stands, in island units, by session id. Trees the user placed by
 *  hand stay where they were put; every other tree takes, in planting order, the spot that
 *  clears the trees before it (and every hand-placed one), so a new tree never lands behind or
 *  inside another. The seeded draw and the planting order make it stable: a tree planted on
 *  Tuesday is where it was when Friday's arrive, on every device and at every size. When the
 *  island is too full for any clear spot, it takes the one with the most room. */
export function layout(sessions: SessionRow[], seed: number) {
  const list = [...sessions].sort((a, b) => a.started - b.started);
  const out = new Map<number, { x: number; y: number }>();
  const taken: { x: number; y: number; w: number }[] = [];
  for (const [i, s] of list.entries()) {
    const p = parsePos(s.pos);
    if (p) {
      out.set(s.id, p);
      taken.push({ ...p, w: crowd(i + 1) });
    }
  }
  const r = rng(seed);
  for (const [i, s] of list.entries()) {
    if (out.has(s.id)) continue;
    const w = crowd(i + 1);
    let best = { x: 0, y: 0, room: -1 };
    for (let k = 0; k < 80; k++) {
      const a = r() * Math.PI * 2;
      const m = Math.sqrt(r());
      const x = Math.cos(a) * m * 0.94, y = Math.sin(a) * m;
      let room = Infinity;
      for (const t of taken) {
        const sx = SX * (w + t.w) / 2;
        room = Math.min(room, ((x - t.x) / sx) ** 2 + ((y - t.y) / SY) ** 2);
      }
      if (room > best.room) best = { x, y, room };
      if (room >= 1) break;
    }
    out.set(s.id, { x: best.x, y: best.y });
    taken.push({ x: best.x, y: best.y, w });
  }
  return out;
}

/** Island units back to the "x,y" (0..1) a session's pos is stored as. */
export const posOf = (p: { x: number; y: number }) => `${((p.x + 1) / 2).toFixed(3)},${((p.y + 1) / 2).toFixed(3)}`;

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

export type Ground = { dryness: number; wet: number; wind?: number; snow?: boolean };

/** Where Pip stands in a scene of W x H: front left of the island, in scene units. Drawn inside
 *  the SVG so it scales with the forest; on a wide desktop window the HTML Pip that floated over
 *  the corner was a postage stamp beside a 1300px island. Today places its speech bubble from
 *  this, in percentages, which hold because the scene keeps its aspect ratio. */
export function pipSpot(W: number, H: number) {
  const RY = islandRY(W), CX = W / 2, CY = H - RY - 10, RX = W / 2 - 14;
  const size = Math.min(H * 0.36, 112);
  return { x: CX - RX * 0.8, y: CY + RY * 0.28, size };
}

/** A tree planted today is still young: it fills out over its first two days, so the forest
 *  visibly changes from one visit to the next instead of every tree arriving full grown. */
const AGE_FULL_MS = 2 * 86_400_000;
const ageGrowth = (started: number) => Math.min(1, 0.74 + 0.26 * Math.max(0, Date.now() - started) / AGE_FULL_MS);
export type Arrange = { selected: number | null; onSelect: (id: number) => void; onPlace: (x: number, y: number) => void };

export function Forest({ sessions, seed, onPick, compact, animate, label, sky = 'day', weather, width = 400, height = 230, rainbow, ground, arrange, pip }: {
  sessions: SessionRow[]; seed: number; onPick?: (s: SessionRow) => void; compact?: boolean; animate?: boolean; label?: string; sky?: Sky; weather?: Weather;
  width?: number; height?: number; rainbow?: boolean;
  /** Pip on the island (Today, Grove). `bump` replays its hop; the tap target is the Pip itself. */
  pip?: { mood: PipMood; bump?: boolean; onTap?: () => void };
  /** The real ground: dry after a dry spell, puddled after rain (components/weather.ts). */
  ground?: Ground | null;
  /** Arranging: tap a tree to pick it up, tap the ground to plant it there. */
  arrange?: Arrange;
}) {
  const alive = !compact || animate;
  const W = width, H = height, RY = islandRY(W), CX = W / 2, CY = H - RY - 10, RX = W / 2 - 14;
  const list = [...sessions].sort((a, b) => a.started - b.started);
  const grown = list.filter((x) => x.status === 'completed').length;
  const wx = weather ?? forestWeather(grown, list.length - grown, new Date().getMonth(), seed, sky === 'night');
  const spots = layout(list, seed);
  // Wide scenes (the Today hero) spread the island, so trees scale up with it.
  const base = 92 * crowd(list.length) * Math.min(1.35, Math.max(1, W / 520));
  const at = (s: SessionRow) => {
    const p = spots.get(s.id)!;
    return { x: CX + p.x * RX * 0.88, y: CY + p.y * RY * 0.75 };
  };
  const placed = list
    .map((s, i) => {
      const p = at(s);
      const depth = 0.72 + 0.42 * ((p.y - (CY - RY)) / (2 * RY));
      const dead = s.status !== 'completed';
      const size = base * depth * (dead ? 0.62 : 0.78 + 0.32 * Math.min(1, s.minutes / 90));
      return { s, i, x: p.x, y: p.y, size, dead, growth: dead ? 1 : ageGrowth(s.started) };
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
  // Bushes and stones so a week with one tree is still a place, not a flat lawn.
  const bushes = compact ? [] : Array.from({ length: 5 }, (_, i) => {
    const a = r() * Math.PI * 2, m = 0.55 + r() * 0.4;
    return { x: CX + Math.cos(a) * m * RX * 0.9, y: CY + Math.sin(a) * m * RY * 0.8, k: 0.7 + r() * 0.6, stone: i % 2 === 1 };
  });
  const [g1, g2, g3] = GROUND[sky];
  const day = sky !== 'night';
  const dry = ground?.dryness ?? 0, wet = ground?.wet ?? 0;
  const tuftColor = dry > 0.5 ? '#B49A5C' : g3;
  // Taps on the island, in its own coordinates, back to 0..1 (clamped inside the ellipse).
  const placeAt = (e: MouseEvent) => {
    if (!arrange || arrange.selected === null) return;
    const svg = (e.currentTarget as SVGGraphicsElement).ownerSVGElement;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(ctm.inverse());
    let nx = (p.x - CX) / (RX * 0.88), ny = (p.y - CY) / (RY * 0.75);
    const d = Math.hypot(nx, ny);
    if (d > 1) { nx /= d; ny /= d; }
    arrange.onPlace((nx + 1) / 2, (ny + 1) / 2);
  };
  return (
    <Scene sky={sky} weather={wx} width={W} height={H} lite={compact} rainbow={rainbow} birds={compact ? 0 : 1 + Math.min(3, Math.floor(grown / 8))} label={label ?? `${grown} trees`} wind={ground?.wind}>
      <ellipse cx={CX} cy={CY + 10} rx={RX} ry={RY} fill="#000" opacity=".25" />
      <ellipse cx={CX} cy={CY} rx={RX} ry={RY} fill={g1} />
      <ellipse cx={CX} cy={CY - 3} rx={RX - 8} ry={RY - 6} fill={g2} />
      <ellipse cx={CX - 30} cy={CY - 8} rx={RX - 70} ry={RY - 22} fill={g3} opacity=".5" />
      {/* The real ground: browning and cracking through a dry spell, greener with puddles after
          rain, white under snow. */}
      {dry > 0.05 && <ellipse class="ground-fade" cx={CX} cy={CY - 2} rx={RX - 4} ry={RY - 4} fill="#A8844A" opacity={Math.min(0.62, dry * 0.68)} />}
      {dry > 0.45 && Array.from({ length: Math.round(4 + dry * 8) }, (_, i) => {
        const a = r() * Math.PI * 2, m = 0.2 + Math.sqrt(r()) * 0.7, x = CX + Math.cos(a) * m * RX * 0.85, y = CY + Math.sin(a) * m * RY * 0.7;
        return <path key={'ck' + i} d={`M${x} ${y} l 5 2 l 3 -2 l 6 3 m -9 -1 l -2 4`} stroke="#6E5230" stroke-width=".8" fill="none" opacity={0.25 + dry * 0.35} />;
      })}
      {wet > 0.1 && dry < 0.05 && <ellipse class="ground-fade" cx={CX} cy={CY - 2} rx={RX - 4} ry={RY - 4} fill="#2E8C4A" opacity={wet * 0.22} />}
      {wet > 0.35 && !compact && [[-0.45, 0.35, 26], [0.3, 0.55, 20], [0.55, -0.1, 14]].slice(0, wet > 0.7 ? 3 : 2).map(([dx, dy, w], i) => (
        <g key={'pd' + i}>
          <ellipse cx={CX + dx * RX} cy={CY + dy * RY} rx={w} ry={w / 4.5} fill="#5E9BCF" opacity=".55" />
          <ellipse cx={CX + dx * RX - 3} cy={CY + dy * RY - 1} rx={w * 0.5} ry={w / 12} fill="#CFE6FF" opacity=".4" />
        </g>
      ))}
      {ground?.snow && <ellipse cx={CX} cy={CY - 3} rx={RX - 6} ry={RY - 5} fill="#F4F8FF" opacity=".55" />}
      {arrange && <ellipse cx={CX} cy={CY} rx={RX} ry={RY} fill="transparent" style={{ cursor: arrange.selected !== null ? 'crosshair' : 'default' }} onClick={placeAt as any} />}
      {!compact && grown >= 20 && <Pond x={CX + RX * 0.58} y={CY + 14} w={64} />}
      {tufts.map((t, i) => (
        <path key={i} d={`M${t.x - 2} ${t.y} l 1 -4 M${t.x} ${t.y} l 0 -5 M${t.x + 2} ${t.y} l -1 -4`} stroke={tuftColor} stroke-width="1.1" stroke-linecap="round" />
      ))}
      {flowers.map((f, i) => <circle key={'f' + i} cx={f.x} cy={f.y} r="1.6" fill={f.c} />)}
      {bushes.map((b, i) => b.stone ? (
        <g key={'st' + i}>
          <ellipse cx={b.x} cy={b.y} rx={7 * b.k} ry={3.6 * b.k} fill={day ? '#8C9390' : '#3F4847'} />
          <ellipse cx={b.x - 2 * b.k} cy={b.y - 1.2 * b.k} rx={3.6 * b.k} ry={1.5 * b.k} fill="#fff" opacity=".18" />
        </g>
      ) : (
        <g key={'bu' + i}>
          <ellipse cx={b.x} cy={b.y + 1} rx={10 * b.k} ry={3 * b.k} fill="#000" opacity=".16" />
          <ellipse cx={b.x - 4 * b.k} cy={b.y - 3 * b.k} rx={6 * b.k} ry={5 * b.k} fill={BUSH[sky][0]} />
          <ellipse cx={b.x + 4 * b.k} cy={b.y - 4 * b.k} rx={7 * b.k} ry={6 * b.k} fill={BUSH[sky][1]} />
          <ellipse cx={b.x + 1 * b.k} cy={b.y - 7 * b.k} rx={4.5 * b.k} ry={3.6 * b.k} fill={BUSH[sky][2]} />
          {day && grown > 0 && <circle cx={b.x + 5 * b.k} cy={b.y - 6 * b.k} r={1.4 * b.k} fill={['#FFD15C', '#FF8DB4', '#FFFFFF'][i % 3]} />}
        </g>
      ))}
      {placed.map(({ s, i, x, y, size, dead, growth }) => (
        <g key={s.id} class={`forest-tree ${arrange?.selected === s.id ? 'picked' : ''}`} style={{ animationDelay: `${Math.min(1.2, i * 0.045)}s` }} onClick={() => (arrange ? arrange.onSelect(s.id) : onPick?.(s))}>
          {arrange?.selected === s.id && <ellipse cx={x} cy={y + 1} rx={size * 0.32} ry={size * 0.09} fill="none" stroke="#FFFFFF" stroke-width="1.6" stroke-dasharray="3 3" />}
          <title>{s.label || (dead ? 'Withered' : `${s.minutes} min`)}</title>
          <g transform={`translate(${x - size / 2} ${y - size * 0.92}) scale(${size / 100})`}>
            {dead ? <Stump /> : (
              // Each tree on its own clock and tempo, so the grove moves like wind, not in step.
              <g class={alive ? 'sway' : undefined} style={{ animationDelay: `${-((s.id * 1.7) % 9)}s`, '--tempo': (0.82 + (s.id % 5) * 0.11).toFixed(2) } as any}>
                <TreeShape seed={s.seed} species={s.species} minutes={s.minutes} growth={growth} />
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
      {pip && !compact && (() => {
        const sp = pipSpot(W, H);
        return (
          <g class={`scene-pip ${pip.bump ? 'boing' : ''}`} transform={`translate(${sp.x - sp.size / 2} ${sp.y - sp.size * 0.93})`} onClick={pip.onTap} style={{ cursor: pip.onTap ? 'pointer' : undefined }}>
            <Pip mood={pip.mood} size={sp.size} />
          </g>
        );
      })()}
      {list.length === 0 && !compact && (
        <text x={CX} y={CY + 4} text-anchor="middle" fill="#E9ECF4" opacity=".75" font-size="12" font-weight="700" font-family="Manrope, system-ui">No trees yet this week</text>
      )}
    </Scene>
  );
}
