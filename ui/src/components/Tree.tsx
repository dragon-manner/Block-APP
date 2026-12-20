import { cloneElement, type JSX } from 'preact';
import { state } from '../api';

// Trees are the only colour in Canopy: the app is ink, and what you grew is not. A session's
// species comes from the server (sessions.species, picked at start so every device draws the
// same tree); its shape details come from the seed, so the same session always draws the same
// tree. Sessions from before species existed have species '' and map onto the original five by
// seed, which keeps old groves looking the way they did. Longer sessions grow bigger trees; a
// withered one is a bare grey stick whatever it would have been.
//
// Everything is drawn in a 100x100 box standing on y=92. TreeShape returns a <g> so the forest
// can place hundreds of them in one SVG; Tree wraps one in its own <svg>.

function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BARK = '#7A6A55';
const DEAD = '#5C5C5A';

type Ctx = { r: () => number; s: number; lean: number; pal: string[] };
type Drawn = { wood: JSX.Element[]; crown: JSX.Element[]; cy: number };
type Seg = { x1: number; y1: number; x2: number; y2: number; w: number };
type Tip = { x: number; y: number; d: number };

const NAMES: Record<string, string> = {
  oak: 'English oak', pine: 'Scots pine', blossom: 'Magnolia', maple: 'Sugar maple', mango: 'Mango', willow: 'Weeping willow',
  birch: 'Silver birch', neem: 'Neem', bamboo: 'Moso bamboo', cypress: 'Italian cypress', spruce: 'Norway spruce',
  peepal: 'Peepal', sakura: 'Japanese cherry', gulmohar: 'Gulmohar', ginkgo: 'Ginkgo', baobab: 'Baobab',
  redwood: 'Coast redwood', worldtree: 'Banyan', cactus: 'Saguaro cactus', palm: 'Coconut palm', mangrove: 'Mangrove',
  olive: 'Olive', jacaranda: 'Jacaranda', bonsai: 'Juniper bonsai', apple: 'Apple', aspen: 'Quaking aspen',
  acacia: 'Umbrella acacia', momiji: 'Japanese maple', wisteria: 'Wisteria', eucalyptus: 'Rainbow eucalyptus',
  dragonblood: 'Dragon blood tree', lemon: 'Lemon',
};
const LEGACY = ['oak', 'pine', 'blossom', 'maple', 'willow'];

export function speciesFor(species: string | undefined, seed: number) {
  return species && NAMES[species] ? species : LEGACY[Math.abs(seed) % LEGACY.length];
}
export function speciesName(id: string) {
  return state.value?.species.find((x) => x.id === id)?.name ?? NAMES[id] ?? 'Tree';
}

// ---- Building blocks -------------------------------------------------------------------------

function branches(c: Ctx, o: { x?: number; y?: number; len: number; w: number; depth: number; spread: number; n?: number; shrink?: number; angle?: number }) {
  const segs: Seg[] = [];
  const tips: Tip[] = [];
  const go = (x: number, y: number, ang: number, len: number, d: number, w: number) => {
    const rad = (ang * Math.PI) / 180;
    const x2 = x + Math.sin(rad) * len;
    const y2 = y - Math.cos(rad) * len;
    segs.push({ x1: x, y1: y, x2, y2, w });
    // Leaves on the outer two levels, not only the tips, so crowns read as full and round
    // rather than as a fringe on top of bare sticks.
    if (d >= o.depth - 1) tips.push({ x: x2, y: y2, d });
    if (d >= o.depth) return;
    const n = o.n ?? 2 + (c.r() > 0.65 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const a = ang + (i - (n - 1) / 2) * (o.spread + c.r() * 12) + (c.r() - 0.5) * 12;
      go(x2, y2, a, len * ((o.shrink ?? 0.68) + c.r() * 0.12), d + 1, w * 0.66);
    }
  };
  go(o.x ?? 50, o.y ?? 92, o.angle ?? c.lean, o.len, 0, o.w);
  return { segs, tips };
}

// Paths, not lines: a living tree draws each branch in with stroke-dashoffset over pathLength,
// which every engine honours on <path>.
const sticks = (segs: Seg[], color: string, k = 'w') =>
  segs.map((s, i) => <path key={k + i} d={`M${s.x1} ${s.y1} L${s.x2} ${s.y2}`} stroke={color} stroke-width={Math.max(0.7, s.w)} stroke-linecap="round" fill="none" />);

/** Two passes of blobs, dark then light offset up-left, so a crown has volume without shading. */
function clusters(c: Ctx, tips: Tip[], size: number, opts: { flat?: number; pal?: string[] } = {}) {
  const pal = opts.pal ?? c.pal;
  const flat = opts.flat ?? 1;
  const out: JSX.Element[] = [];
  tips.forEach((t, i) => {
    const rr = (size + (i % 3)) * c.s * (t.d === Math.max(...tips.map((x) => x.d)) ? 0.85 : 1);
    out.push(<ellipse key={'a' + i} cx={t.x} cy={t.y} rx={rr} ry={rr * flat} fill={pal[1]} />);
  });
  tips.forEach((t, i) => {
    if (i % 2) return;
    const rr = (size * 0.62 + (i % 2)) * c.s;
    out.push(<ellipse key={'b' + i} cx={t.x - rr * 0.35} cy={t.y - rr * 0.35 * flat} rx={rr} ry={rr * flat} fill={pal[0]} />);
  });
  return out;
}

const avgY = (tips: Tip[]) => tips.reduce((a, t) => a + t.y, 0) / Math.max(1, tips.length);

// ---- Species ---------------------------------------------------------------------------------

const DRAW: Record<string, { pal: string[]; draw: (c: Ctx) => Drawn }> = {
  mango: {
    pal: ['#4C9A3C', '#2E6B2A', '#F5A623'],
    draw: (c) => {
      const b = branches(c, { len: 22 * c.s, w: 5.4 * c.s, depth: 4, spread: 28 });
      const crown = clusters(c, b.tips, 11, { flat: 0.85 });
      // Mangoes hang below the leaves on thin stalks.
      b.tips.forEach((t, i) => i % 3 === 0 && crown.push(
        <g key={'mg' + i}>
          <line x1={t.x} y1={t.y + 4} x2={t.x + 1} y2={t.y + 9} stroke="#3B5A26" stroke-width=".7" />
          <ellipse cx={t.x + 1.4} cy={t.y + 11} rx={2.2 * c.s} ry={3 * c.s} fill={c.pal[2]} />
        </g>,
      ));
      return { wood: sticks(b.segs, '#6B5442'), crown, cy: avgY(b.tips) };
    },
  },
  neem: {
    pal: ['#8FCB5A', '#5E9E3A', '#B8E08A'],
    draw: (c) => {
      // Feathery: many small leaflet clusters on a wide, open frame.
      const b = branches(c, { len: 24 * c.s, w: 4.6 * c.s, depth: 4, spread: 30, n: 3, shrink: 0.64 });
      return { wood: sticks(b.segs, '#7D6E62'), crown: clusters(c, b.tips, 6.2), cy: avgY(b.tips) };
    },
  },
  peepal: {
    pal: ['#6CC04A', '#3F8F2F', '#A6DE7C'],
    draw: (c) => {
      const b = branches(c, { len: 24 * c.s, w: 5.2 * c.s, depth: 4, spread: 32 });
      const crown = clusters(c, b.tips, 9.5);
      // Its heart-shaped leaves with the long drip tip, a few hanging off the crown's edge.
      b.tips.forEach((t, i) => i % 3 === 0 && crown.push(
        <path key={'h' + i} d={`M${t.x} ${t.y + 6} c -3 -3 -3 -6 0 -5 c 3 -1 3 2 0 5 l 0 3`} fill={c.pal[2]} stroke={c.pal[1]} stroke-width=".4" />,
      ));
      return { wood: sticks(b.segs, '#8A7A68'), crown, cy: avgY(b.tips) };
    },
  },
  gulmohar: {
    pal: ['#F04A2A', '#B8321C', '#FF9A4C'],
    draw: (c) => {
      // Flame of the forest: a wide umbrella of red-orange flowers over feathery green.
      const b = branches(c, { len: 20 * c.s, w: 4.6 * c.s, depth: 4, spread: 42, shrink: 0.72 });
      const crown = clusters(c, b.tips, 8.5, { flat: 0.55, pal: ['#6FAE48', '#4A8A33'] });
      crown.push(...clusters(c, b.tips.filter((_, i) => i % 2 === 0), 6.5, { flat: 0.6 }).map((el, i) => <g key={'gf' + i} transform="translate(0 -3)">{el}</g>));
      return { wood: sticks(b.segs, '#5E4A3C'), crown, cy: avgY(b.tips) };
    },
  },
  mangrove: {
    pal: ['#4E9E63', '#2F7045', '#7CC28E'],
    draw: (c) => {
      const s = c.s;
      const wood: JSX.Element[] = [<ellipse key="water" cx="50" cy="92" rx={26 * s} ry="3.5" fill="#3E7FB8" opacity=".85" />];
      // Prop roots arch out of the water and meet the trunk well above it.
      for (let i = -3; i <= 3; i++) {
        if (i === 0) continue;
        wood.push(<path key={'pr' + i} d={`M${50 + i * 6 * s} 92 Q ${50 + i * 4 * s} ${92 - 14 * s} 50 ${92 - 18 * s}`} stroke="#6B5844" stroke-width={1.6 * s} fill="none" stroke-linecap="round" />);
      }
      const b = branches(c, { y: 92 - 16 * s, len: 18 * s, w: 4 * s, depth: 3, spread: 34, n: 3 });
      wood.push(...sticks(b.segs, '#6B5844'));
      return { wood, crown: clusters(c, b.tips, 8.5, { flat: 0.8 }), cy: avgY(b.tips) };
    },
  },
  oak: {
    pal: ['#7CC05A', '#4E8F3A', '#A9DB7E'],
    draw: (c) => {
      const b = branches(c, { len: 24 * c.s, w: 5 * c.s, depth: 4, spread: 25 });
      return { wood: sticks(b.segs, BARK), crown: clusters(c, b.tips, 10), cy: avgY(b.tips) };
    },
  },
  maple: {
    pal: ['#F28C3A', '#C9541C', '#FFC070'],
    draw: (c) => {
      const b = branches(c, { len: 23 * c.s, w: 4.8 * c.s, depth: 4, spread: 30 });
      const crown = clusters(c, b.tips, 9.5);
      b.tips.forEach((t, i) => i % 4 === 0 && crown.push(<circle key={'m' + i} cx={t.x + 3} cy={t.y + 5} r={2.4 * c.s} fill={c.pal[2]} />));
      return { wood: sticks(b.segs, BARK), crown, cy: avgY(b.tips) };
    },
  },
  blossom: {
    pal: ['#F7B8CC', '#E08AA8', '#FFFFFF'],
    draw: (c) => {
      const b = branches(c, { len: 23 * c.s, w: 4.6 * c.s, depth: 4, spread: 27 });
      const crown = clusters(c, b.tips, 9.5);
      b.tips.forEach((t, i) => i % 2 === 0 && crown.push(<circle key={'f' + i} cx={t.x + 3 * c.s} cy={t.y - 2 * c.s} r={2.2 * c.s} fill={c.pal[2]} />));
      return { wood: sticks(b.segs, '#6E5A4A'), crown, cy: avgY(b.tips) };
    },
  },
  sakura: {
    pal: ['#FF9DBB', '#E5668F', '#FFE3EC'],
    draw: (c) => {
      const b = branches(c, { len: 21 * c.s, w: 4.6 * c.s, depth: 4, spread: 36, shrink: 0.74 });
      const crown = clusters(c, b.tips, 8.5, { flat: 0.8 });
      for (let i = 0; i < 6; i++) {
        const t = b.tips[Math.floor(c.r() * b.tips.length)];
        crown.push(<ellipse key={'p' + i} cx={t.x + (c.r() - 0.5) * 16} cy={t.y + 12 + c.r() * 18} rx={1.6} ry={1} fill={c.pal[2]} transform={`rotate(${c.r() * 90} ${t.x} ${t.y})`} />);
      }
      return { wood: sticks(b.segs, '#4A3A35'), crown, cy: avgY(b.tips) };
    },
  },
  jacaranda: {
    pal: ['#B79CF0', '#8463D6', '#DCCDFB'],
    draw: (c) => {
      const b = branches(c, { len: 20 * c.s, w: 4.4 * c.s, depth: 4, spread: 40, shrink: 0.72 });
      return { wood: sticks(b.segs, '#6A5A4C'), crown: clusters(c, b.tips, 9, { flat: 0.62 }), cy: avgY(b.tips) };
    },
  },
  // ---- 2.8 additions. Each has one thing you can name from across the room: fruit, a white
  // trunk, a flat top, red lace, hanging flowers, a striped trunk, a dome.
  apple: {
    pal: ['#86C95A', '#4F8F36', '#E5483B'],
    draw: (c) => {
      const b = branches(c, { len: 20 * c.s, w: 5 * c.s, depth: 4, spread: 30 });
      const crown = clusters(c, b.tips, 10, { flat: 0.85 });
      b.tips.forEach((t, i) => i % 2 === 0 && crown.push(<circle key={'ap' + i} cx={t.x + (c.r() - 0.5) * 8} cy={t.y + 2 + c.r() * 5} r={1.9 * c.s} fill={c.pal[2]} />));
      return { wood: sticks(b.segs, '#6E5440'), crown, cy: avgY(b.tips) };
    },
  },
  lemon: {
    pal: ['#5FAE45', '#3A7F30', '#F7D74A'],
    draw: (c) => {
      const b = branches(c, { len: 18 * c.s, w: 4.8 * c.s, depth: 4, spread: 34 });
      const crown = clusters(c, b.tips, 10.5, { flat: 0.92 });
      b.tips.forEach((t, i) => i % 2 === 1 && crown.push(<ellipse key={'lm' + i} cx={t.x + (c.r() - 0.5) * 9} cy={t.y + 3 + c.r() * 4} rx={1.7 * c.s} ry={2.2 * c.s} fill={c.pal[2]} />));
      return { wood: sticks(b.segs, '#6B5A45'), crown, cy: avgY(b.tips) };
    },
  },
  aspen: {
    pal: ['#F5D24B', '#D9A825', '#FFE88A'],
    draw: (c) => {
      // Birch's white trunk with golden coin leaves: an aspen stand in its autumn.
      const b = branches(c, { len: 30 * c.s, w: 3.6 * c.s, depth: 3, spread: 20, n: 2, shrink: 0.68 });
      const wood = sticks(b.segs.slice(1), '#9A978C');
      const t = b.segs[0];
      wood.unshift(<line key="trunk" x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke="#F1EFE6" stroke-width={t.w} stroke-linecap="round" />);
      for (let i = 1; i < 5; i++) {
        const k = i / 5;
        wood.push(<ellipse key={'ey' + i} cx={t.x1 + (t.x2 - t.x1) * k} cy={t.y1 + (t.y2 - t.y1) * k} rx={t.w * 0.28} ry={0.7} fill="#3A3833" />);
      }
      const crown = clusters(c, b.tips, 6);
      b.tips.forEach((t2, i) => crown.push(<circle key={'co' + i} cx={t2.x + (c.r() - 0.5) * 12} cy={t2.y + (c.r() - 0.5) * 10} r={1.5 * c.s} fill={c.pal[2]} />));
      return { wood, crown, cy: avgY(b.tips) };
    },
  },
  acacia: {
    pal: ['#8DBA4E', '#5E8A35', '#B5D67A'],
    draw: (c) => {
      // The savanna umbrella: a tall bare fork and a crown flat as a table.
      const s = c.s;
      const b = branches(c, { len: 28 * s, w: 4.2 * s, depth: 2, spread: 30, n: 2, shrink: 0.82 });
      const top = Math.min(...b.tips.map((t) => t.y));
      const crown: JSX.Element[] = [];
      for (let i = 0; i < 9; i++) crown.push(<ellipse key={'u' + i} cx={50 + (i - 4) * 6.6 * s} cy={top + 1 + Math.abs(i - 4) * 0.9} rx={8 * s} ry={4 * s} fill={c.pal[1]} />);
      for (let i = 0; i < 7; i++) crown.push(<ellipse key={'v' + i} cx={48 + (i - 3) * 6.6 * s} cy={top - 2.5 + Math.abs(i - 3) * 0.8} rx={6 * s} ry={2.8 * s} fill={c.pal[0]} />);
      return { wood: sticks(b.segs, '#7A6249'), crown, cy: top };
    },
  },
  momiji: {
    pal: ['#E8553F', '#B5322A', '#F59A6A'],
    draw: (c) => {
      const b = branches(c, { len: 19 * c.s, w: 4 * c.s, depth: 4, spread: 38, shrink: 0.74 });
      const crown = clusters(c, b.tips, 7, { flat: 0.7 });
      b.tips.forEach((t, i) => i % 3 === 0 && crown.push(<circle key={'mo' + i} cx={t.x + (c.r() - 0.5) * 10} cy={t.y - 2} r={1.4 * c.s} fill={c.pal[2]} />));
      return { wood: sticks(b.segs, '#4E3B33'), crown, cy: avgY(b.tips) };
    },
  },
  wisteria: {
    pal: ['#B79CF0', '#8A6AD8', '#E0D2FF'],
    draw: (c) => {
      const s = c.s;
      const b = branches(c, { len: 22 * s, w: 4.4 * s, depth: 3, spread: 40, shrink: 0.74 });
      const crown = clusters(c, b.tips, 6, { pal: ['#8CC468', '#5E9442'], flat: 0.7 });
      // Flowers hang in tapering strings below the leaves.
      b.tips.forEach((t, i) => {
        for (let k = 0; k < 2; k++) {
          const dx = (k ? 3.5 : -3) * s;
          for (let j = 0; j < 5; j++) crown.push(<circle key={`w${i}${k}${j}`} cx={t.x + dx + (j % 2 ? 0.6 : -0.6)} cy={t.y + 4 + j * 3 * s} r={(2.3 - j * 0.36) * s} fill={c.pal[(i + j) % 3]} />);
        }
      });
      return { wood: sticks(b.segs, '#6A5A4C'), crown, cy: avgY(b.tips) };
    },
  },
  eucalyptus: {
    pal: ['#7FB55A', '#4E8A3C', '#A6D47E'],
    draw: (c) => {
      // Rainbow eucalyptus: the bark peels in green, orange, purple and blue stripes.
      const b = branches(c, { len: 30 * c.s, w: 5 * c.s, depth: 3, spread: 26, n: 2 });
      const t = b.segs[0];
      const wood = sticks(b.segs.slice(1), '#8B6F5A');
      ['#6FAE6A', '#E8954A', '#9C6BC2', '#4E8FB8'].forEach((col, j) => {
        const off = (j - 1.5) * (t.w / 4);
        wood.unshift(<line key={'e' + j} x1={t.x1 + off} y1={t.y1} x2={t.x2 + off * 0.7} y2={t.y2} stroke={col} stroke-width={t.w / 4 + 0.35} stroke-linecap="round" />);
      });
      return { wood, crown: clusters(c, b.tips, 7.5, { flat: 0.8 }), cy: avgY(b.tips) };
    },
  },
  dragonblood: {
    pal: ['#4F8A3A', '#2F6328', '#6DAA4E'],
    draw: (c) => {
      // Many upright branches under one dense, flat-bottomed dome.
      const s = c.s;
      const b = branches(c, { len: 18 * s, w: 6 * s, depth: 3, spread: 22, n: 3, shrink: 0.8 });
      const xs = b.tips.map((t) => t.x);
      const top = Math.min(...b.tips.map((t) => t.y));
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const rx = (Math.max(...xs) - Math.min(...xs)) / 2 + 7 * s;
      const crown = [
        <ellipse key="d1" cx={cx} cy={top + 1} rx={rx} ry={10 * s} fill={c.pal[1]} />,
        <ellipse key="d2" cx={cx - 2} cy={top - 2} rx={rx * 0.82} ry={7 * s} fill={c.pal[0]} />,
        <ellipse key="d3" cx={cx - 6} cy={top - 4.5} rx={rx * 0.38} ry={3.4 * s} fill={c.pal[2]} opacity=".75" />,
      ];
      return { wood: sticks(b.segs, '#8A7A66'), crown, cy: top };
    },
  },
  willow: {
    pal: ['#B6DC88', '#86B85A', '#D5EDB6'],
    draw: (c) => {
      const b = branches(c, { len: 24 * c.s, w: 4.8 * c.s, depth: 3, spread: 34 });
      const crown: JSX.Element[] = [];
      b.tips.forEach((t, i) => {
        for (let k = -1; k <= 1; k++) {
          const dx = k * 4 * c.s;
          const len = (22 + (i % 3) * 5) * c.s;
          crown.push(<path key={`s${i}${k}`} d={`M${t.x + dx} ${t.y - 3} q ${dx * 0.6 + 2} ${len * 0.5} ${dx * 0.3} ${len}`} stroke={c.pal[(i + k + 3) % 2]} stroke-width={2.1 * c.s} fill="none" stroke-linecap="round" />);
        }
      });
      crown.push(...clusters(c, b.tips, 6.5));
      return { wood: sticks(b.segs, BARK), crown, cy: avgY(b.tips) };
    },
  },
  birch: {
    pal: ['#D8E37A', '#A9BE4A', '#EEF4B4'],
    draw: (c) => {
      const b = branches(c, { len: 32 * c.s, w: 3.4 * c.s, depth: 3, spread: 18, n: 2, shrink: 0.66 });
      const wood = sticks(b.segs.slice(1), '#8E8C84');
      const t = b.segs[0];
      wood.unshift(<line key="trunk" x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke="#EDEBE3" stroke-width={t.w} stroke-linecap="round" />);
      for (let i = 1; i < 6; i++) {
        const k = i / 6;
        const x = t.x1 + (t.x2 - t.x1) * k, y = t.y1 + (t.y2 - t.y1) * k;
        wood.push(<line key={'mk' + i} x1={x - t.w * 0.45} y1={y} x2={x + t.w * (c.r() * 0.4)} y2={y - 0.6} stroke="#2A2A28" stroke-width={0.9} />);
      }
      return { wood, crown: clusters(c, b.tips, 6.5), cy: avgY(b.tips) };
    },
  },
  ginkgo: {
    pal: ['#F7CF3A', '#D9A21A', '#FFE58A'],
    draw: (c) => {
      const b = branches(c, { len: 24 * c.s, w: 4.4 * c.s, depth: 4, spread: 22, n: 2 });
      const crown: JSX.Element[] = [];
      b.tips.forEach((t, i) => {
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * 360 + i * 37;
          const rr = 5.5 * c.s;
          crown.push(<path key={`g${i}${k}`} d={`M${t.x} ${t.y} l ${-rr} ${-rr * 1.2} a ${rr} ${rr * 0.8} 0 0 1 ${rr * 2} 0 z`} fill={c.pal[(i + k) % 2]} transform={`rotate(${a} ${t.x} ${t.y})`} />);
        }
      });
      return { wood: sticks(b.segs, '#6A5A48'), crown, cy: avgY(b.tips) };
    },
  },
  olive: {
    pal: ['#B7C6A2', '#8A9C74', '#D4DEC6'],
    draw: (c) => {
      const s = c.s;
      const wood = [
        <path key="t" d={`M${48 - 3 * s} 92 C ${44} ${80}, ${58} ${72}, ${49} ${92 - 34 * s} M${52 + 3 * s} 92 C ${58} ${80}, ${44} ${72}, ${51} ${92 - 34 * s}`} stroke="#6E6152" stroke-width={3.4 * s} fill="none" stroke-linecap="round" />,
      ];
      const b = branches(c, { y: 92 - 32 * s, len: 12 * s, w: 2.6 * s, depth: 3, spread: 38, n: 3, angle: 0 });
      wood.push(...sticks(b.segs, '#6E6152'));
      const crown = clusters(c, b.tips, 6, { flat: 0.7 });
      b.tips.forEach((t, i) => i % 3 === 0 && crown.push(<circle key={'o' + i} cx={t.x + 2} cy={t.y + 3} r={1.5} fill="#3F4A22" />));
      return { wood, crown, cy: avgY(b.tips) };
    },
  },
  pine: {
    pal: ['#3F9963', '#256B42', '#5DB57F'],
    draw: (c) => conifer(c, { tiers: 4, height: 62, width: 24, snow: false, trunk: BARK }),
  },
  spruce: {
    pal: ['#3A7F6A', '#225849', '#FFFFFF'],
    draw: (c) => conifer(c, { tiers: 5, height: 66, width: 23, snow: true, trunk: '#6A5A48' }),
  },
  redwood: {
    pal: ['#4C8A55', '#2F633B', '#6BA673'],
    draw: (c) => {
      const s = c.s;
      const h = 84 * s;
      const top = 92 - h;
      const wood = [<path key="t" d={`M${46 - 2 * s} 92 L ${49} ${top + 6} L ${51} ${top + 6} L ${54 + 2 * s} 92 Z`} fill="#A0503A" />];
      const crown: JSX.Element[] = [];
      for (let i = 0; i < 7; i++) {
        const y = top + 8 + i * h * 0.085;
        const w = (6 + i * 1.9) * s;
        crown.push(<ellipse key={'r' + i} cx={50 + (i % 2 ? 2 : -2) * s} cy={y} rx={w} ry={5 * s} fill={c.pal[i % 2]} />);
      }
      return { wood, crown, cy: top + h * 0.3 };
    },
  },
  cypress: {
    pal: ['#3A8058', '#24573A', '#56A07A'],
    draw: (c) => {
      const s = c.s;
      const top = 92 - 74 * s;
      const wood = [<line key="t" x1={50} y1={92} x2={50} y2={92 - 12 * s} stroke={BARK} stroke-width={3 * s} stroke-linecap="round" />];
      const flame = (w: number, t: number, fill: string, k: string) => (
        <path key={k} d={`M50 ${t} C ${50 + w} ${t + 22 * s}, ${50 + w * 0.95} ${92 - 16 * s}, 50 ${92 - 9 * s} C ${50 - w * 0.95} ${92 - 16 * s}, ${50 - w} ${t + 22 * s}, 50 ${t} Z`} fill={fill} />
      );
      return { wood, crown: [flame(12 * s, top, c.pal[1], 'a'), flame(6 * s, top + 8 * s, c.pal[0], 'b')], cy: top + 30 * s };
    },
  },
  baobab: {
    pal: ['#7DAE52', '#5A8A3A', '#A2CE78'],
    draw: (c) => {
      const s = c.s;
      const top = 92 - 46 * s;
      const wood = [<path key="t" d={`M${38 - 4 * s} 92 C ${42} ${78}, ${43} ${64}, ${44} ${top} L ${56} ${top} C ${57} ${64}, ${58} ${78}, ${62 + 4 * s} 92 Z`} fill="#A28A6C" />];
      const tips: Tip[] = [];
      for (let i = 0; i < 5; i++) {
        const a = -60 + i * 30 + (c.r() - 0.5) * 10;
        const rad = (a * Math.PI) / 180;
        const x2 = 50 + Math.sin(rad) * 18 * s, y2 = top - Math.cos(rad) * 12 * s;
        wood.push(<line key={'b' + i} x1={50 + (i - 2) * 2.5} y1={top + 2} x2={x2} y2={y2} stroke="#A28A6C" stroke-width={3 * s} stroke-linecap="round" />);
        tips.push({ x: x2, y: y2, d: 1 });
      }
      return { wood, crown: clusters(c, tips, 8, { flat: 0.45 }), cy: top - 8 * s };
    },
  },
  worldtree: {
    pal: ['#5CC08A', '#2E8757', '#9BE0B6'],
    draw: (c) => {
      const s = c.s;
      const wood: JSX.Element[] = [];
      for (let i = 0; i < 5; i++) {
        const dx = (i - 2) * 9 * s;
        wood.push(<path key={'root' + i} d={`M50 ${86} Q ${50 + dx * 0.6} 90 ${50 + dx * 1.6} 93`} stroke="#6B5643" stroke-width={2.6 * s} fill="none" stroke-linecap="round" />);
      }
      const b = branches(c, { len: 26 * s, w: 8 * s, depth: 4, spread: 30, n: 3, shrink: 0.62 });
      wood.push(...sticks(b.segs, '#6B5643'));
      // The banyan's aerial roots: thin prop roots dropping from the branches to the ground.
      b.segs.filter((g, i) => i > 0 && g.w > 2 * s && i % 2 === 0).forEach((g, i) => {
        const x = (g.x1 + g.x2) / 2;
        wood.push(<path key={'ar' + i} d={`M${x} ${(g.y1 + g.y2) / 2} L ${x + (i % 2 ? 1 : -1)} 91`} stroke="#8A7458" stroke-width={0.9 * s} fill="none" />);
      });
      const crown = clusters(c, b.tips, 9);
      b.tips.forEach((t, i) => i % 3 === 1 && crown.push(<circle key={'fr' + i} cx={t.x + 2} cy={t.y + 2} r={1.8 * s} fill="#FFD15C" />));
      return { wood, crown, cy: avgY(b.tips) };
    },
  },
  bamboo: {
    pal: ['#8CC152', '#5E8F33', '#B5DB86'],
    draw: (c) => {
      const s = c.s;
      const wood: JSX.Element[] = [];
      const crown: JSX.Element[] = [];
      [-9, 0, 8].forEach((dx, j) => {
        const h = (58 + j * 7 - Math.abs(dx)) * s;
        const x = 50 + dx * s;
        wood.push(<line key={'st' + j} x1={x} y1={92} x2={x + c.lean * 0.4} y2={92 - h} stroke={c.pal[j % 2]} stroke-width={3.2 * s} stroke-linecap="round" />);
        for (let k = 1; k < 6; k++) {
          const y = 92 - (h * k) / 6;
          wood.push(<line key={`n${j}${k}`} x1={x - 2 * s} y1={y} x2={x + 2 * s} y2={y} stroke="#4A7028" stroke-width={1} />);
          if (k >= 3) {
            const side = (k + j) % 2 ? 1 : -1;
            crown.push(<path key={`l${j}${k}`} d={`M${x} ${y} q ${side * 6 * s} ${-3 * s} ${side * 12 * s} ${1 * s} q ${-side * 6 * s} ${2 * s} ${-side * 12 * s} ${-1 * s}`} fill={c.pal[(k + j) % 2 ? 0 : 2]} />);
          }
        }
      });
      return { wood, crown, cy: 92 - 40 * s };
    },
  },
  cactus: {
    pal: ['#5DB078', '#3D8A56', '#FF7097'],
    draw: (c) => {
      const s = c.s;
      const h = 48 * s;
      const w = 11 * s;
      const top = 92 - h;
      const body = (x1: number, y1: number, x2: number, y2: number, k: string, ww = w) => (
        <line key={k} x1={x1} y1={y1} x2={x2} y2={y2} stroke={c.pal[0]} stroke-width={ww} stroke-linecap="round" />
      );
      const arms = [
        body(50, top + 4 * s, 50, 92 - w / 2, 'b'),
        <path key="la" d={`M50 ${92 - h * 0.45} H ${38 * 1 + (1 - s) * 6} V ${92 - h * 0.78}`} stroke={c.pal[0]} stroke-width={w * 0.62} fill="none" stroke-linecap="round" stroke-linejoin="round" />,
        <path key="ra" d={`M50 ${92 - h * 0.62} H ${62 - (1 - s) * 6} V ${92 - h * 0.9}`} stroke={c.pal[0]} stroke-width={w * 0.62} fill="none" stroke-linecap="round" stroke-linejoin="round" />,
      ];
      const ribs = [-2.5, 2.5].map((dx, i) => <line key={'rib' + i} x1={50 + dx * s} y1={top + 6 * s} x2={50 + dx * s} y2={90} stroke={c.pal[1]} stroke-width={0.9} />);
      return { wood: [...arms, ...ribs], crown: [<circle key="fl" cx={50} cy={top + 1} r={3.4 * s} fill={c.pal[2]} />, <circle key="fc" cx={50} cy={top + 1} r={1.2 * s} fill="#FFE07A" />], cy: top };
    },
  },
  palm: {
    pal: ['#5CBF60', '#3B8F40', '#8ADB8C'],
    draw: (c) => {
      const s = c.s;
      const tx = 50 + 10 * s * (c.lean >= 0 ? 1 : -1), ty = 92 - 62 * s;
      const wood = [<path key="t" d={`M50 92 Q ${50 - (tx - 50) * 0.3} ${92 - 36 * s} ${tx} ${ty}`} stroke="#B08A5A" stroke-width={4.2 * s} fill="none" stroke-linecap="round" />];
      for (let i = 1; i < 7; i++) {
        const k = i / 7;
        const x = (1 - k) * (1 - k) * 50 + 2 * (1 - k) * k * (50 - (tx - 50) * 0.3) + k * k * tx;
        const y = (1 - k) * (1 - k) * 92 + 2 * (1 - k) * k * (92 - 36 * s) + k * k * ty;
        wood.push(<line key={'ring' + i} x1={x - 2 * s} y1={y} x2={x + 2 * s} y2={y + 0.5} stroke="#8A6A42" stroke-width={0.9} />);
      }
      const crown: JSX.Element[] = [];
      for (let i = 0; i < 7; i++) {
        const a = -150 + i * 50 + (c.r() - 0.5) * 12;
        const rad = (a * Math.PI) / 180;
        const L = 26 * s;
        const ex = tx + Math.cos(rad) * L, ey = ty + Math.sin(rad) * L * 0.55 + 10 * s;
        const mx = tx + Math.cos(rad) * L * 0.5, my = ty + Math.sin(rad) * L * 0.5 - 6 * s;
        crown.push(<path key={'fr' + i} d={`M${tx} ${ty} Q ${mx} ${my - 4 * s} ${ex} ${ey} Q ${mx} ${my + 3 * s} ${tx} ${ty} Z`} fill={c.pal[i % 2]} />);
      }
      crown.push(<circle key="nut" cx={tx} cy={ty + 2} r={2.2 * s} fill="#7A5A32" />);
      return { wood, crown, cy: ty };
    },
  },
  bonsai: {
    pal: ['#5FAE6C', '#3F8049', '#8BCB96'],
    draw: (c) => {
      const s = c.s;
      const wood = [
        <path key="pot" d="M34 84 H66 L62 93 H38 Z" fill="#8C8C8A" />,
        <rect key="rim" x="32" y="82" width="36" height="3" rx="1.5" fill="#A6A6A4" />,
        <path key="t" d={`M50 83 C ${42} ${74}, ${60} ${66}, ${50} ${84 - 30 * s} C ${46} ${84 - 36 * s}, ${54} ${84 - 40 * s}, ${52} ${84 - 44 * s}`} stroke="#6A5340" stroke-width={3.6 * s} fill="none" stroke-linecap="round" />,
      ];
      const pads: Tip[] = [
        { x: 50 - 13 * s, y: 84 - 28 * s, d: 1 },
        { x: 50 + 13 * s, y: 84 - 34 * s, d: 1 },
        { x: 52, y: 84 - 46 * s, d: 1 },
      ];
      const crown: JSX.Element[] = [];
      pads.forEach((p, i) => {
        crown.push(<ellipse key={'pa' + i} cx={p.x} cy={p.y} rx={12 * s} ry={5.5 * s} fill={c.pal[1]} />);
        crown.push(<ellipse key={'pb' + i} cx={p.x - 2 * s} cy={p.y - 2 * s} rx={8 * s} ry={3.5 * s} fill={c.pal[0]} />);
      });
      return { wood, crown, cy: 84 - 36 * s };
    },
  },
};

function conifer(c: Ctx, o: { tiers: number; height: number; width: number; snow: boolean; trunk: string }): Drawn {
  const h = o.height * c.s;
  const top = 92 - h;
  const tx = 50 + c.lean * 0.4;
  const wood = [<line key="t" x1={50} y1={92} x2={tx} y2={top + 8} stroke={o.trunk} stroke-width={3.8 * c.s} stroke-linecap="round" />];
  const crown: JSX.Element[] = [];
  for (let i = 0; i < o.tiers; i++) {
    const k = i / o.tiers;
    const y = 92 - h * (0.26 + k * 0.7);
    const x = 50 + (tx - 50) * (0.26 + k * 0.7);
    const w = o.width * c.s * (1 - k * 0.72);
    const th = (h / o.tiers) * 1.45;
    crown.push(<path key={'tier' + i} d={`M${x - w} ${y} L${x} ${y - th} L${x + w} ${y} Z`} fill={c.pal[i % 2]} stroke-linejoin="round" />);
    if (o.snow) {
      const sw = w * 0.42;
      crown.push(<path key={'snow' + i} d={`M${x - sw} ${y - th * 0.58} L${x} ${y - th} L${x + sw} ${y - th * 0.58} L${x + sw * 0.4} ${y - th * 0.5} L${x} ${y - th * 0.6} L${x - sw * 0.4} ${y - th * 0.5} Z`} fill={c.pal[2]} />);
    }
  }
  return { wood, crown, cy: 92 - h * 0.6 };
}

function dead(c: Ctx): Drawn {
  const b = branches(c, { len: 22 * c.s, w: 4 * c.s, depth: 3, spread: 30, n: 2 });
  const crown = b.tips.slice(0, 3).map((t, i) => <circle key={'d' + i} cx={t.x + 2} cy={t.y + 8 + i * 3} r="1.4" fill={DEAD} />);
  return { wood: sticks(b.segs, DEAD), crown, cy: 60 };
}

// ---- Rendering -------------------------------------------------------------------------------

export type TreeProps = { seed: number; species?: string; growth?: number; minutes?: number; withered?: boolean; live?: boolean };

export function TreeShape({ seed, species, growth = 1, minutes = 25, withered = false, live = false }: TreeProps) {
  const id = speciesFor(species, seed);
  const spec = DRAW[id];
  const r = rng(seed);
  const s = 0.6 + 0.4 * Math.min(1, minutes / 90);
  const lean = withered ? (r() > 0.5 ? 10 : -10) : (r() - 0.5) * 6;
  const c: Ctx = { r, s, lean, pal: spec.pal };
  const d = withered ? dead(c) : spec.draw(c);
  const g = Math.max(0.04, Math.min(1, growth));
  if (live && !withered) {
    // A session in progress: branches draw in one after another over the first 60%, then the
    // leaves pop in one by one. Each element animates as it mounts, so a growth tick only
    // moves what's new and the tree visibly builds itself instead of scaling a picture.
    // It starts as a sapling (small, a sprout of leaves at the tip) rather than a full-height
    // bare pole, which is what a 25-minute session showed for its first ten minutes.
    const woodN = Math.max(1, Math.ceil(Math.min(1, g / 0.5) * d.wood.length));
    const crownN = Math.ceil(Math.max(0, Math.min(1, (g - 0.12) / 0.88)) * d.crown.length);
    const k = 0.38 + 0.62 * Math.min(1, g * 1.15);
    const tip = (() => {
      const m = /M[\d.]+ [\d.]+ L([\d.]+) ([\d.]+)/.exec(String((d.wood.find((w) => w.type === 'path' && /^M[\d.]+ [\d.]+ L/.test(String(w.props.d))) as any)?.props.d ?? ''));
      return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: 50, y: d.cy };
    })();
    const sprout = Math.max(0, 1 - crownN / Math.max(1, d.crown.length / 4));
    return (
      <g transform={`translate(50 92) scale(${k}) translate(-50 -92)`} class="tree-grow">
        <ellipse cx="50" cy="93" rx={20 * s} ry="3" fill="#000" opacity=".25" />
        {d.wood.slice(0, woodN).map((el) => cloneElement(el, { class: 'grow-stick', pathLength: 1 }))}
        {sprout > 0 && (
          <g class="sprout" opacity={sprout} transform={`translate(${tip.x} ${tip.y})`}>
            <path d="M0 0 C -9 -2 -11 -10 -3 -11 C -1 -7 0 -4 0 0 Z" fill={spec.pal[0]} />
            <path d="M0 0 C 9 -3 11 -11 3 -12 C 1 -8 0 -4 0 0 Z" fill={spec.pal[1] ?? spec.pal[0]} />
          </g>
        )}
        <g class="sway-crown">
          {d.crown.slice(0, crownN).map((el, i) => <g key={'c' + i} class="grow-leaf" style={{ animationDelay: `${(i % 8) * 0.06}s` }}>{el}</g>)}
        </g>
      </g>
    );
  }
  // Growth: the whole tree rises from a sapling, and the crown fills in over the last 65%.
  const whole = 0.3 + 0.7 * g;
  const leaf = Math.max(0, Math.min(1, (g - 0.35) / 0.65));
  return (
    <g transform={g < 1 ? `translate(50 92) scale(${whole}) translate(-50 -92)` : undefined}>
      <ellipse cx="50" cy="93" rx={20 * s} ry="3" fill="#000" opacity=".28" />
      {d.wood}
      {leaf > 0 && <g transform={leaf < 1 ? `translate(50 ${d.cy}) scale(${leaf}) translate(-50 ${-d.cy})` : undefined}>{d.crown}</g>}
    </g>
  );
}

export function Tree({ size = 64, title, class: cl, ...p }: TreeProps & { size?: number; title?: string; class?: string }) {
  const name = p.withered ? 'Withered tree' : speciesName(speciesFor(p.species, p.seed));
  return (
    <svg class={cl} viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={title ?? name}>
      {title && <title>{title}</title>}
      <TreeShape {...p} />
    </svg>
  );
}

export const ALL_SPECIES = Object.keys(NAMES);
