import { Fragment, type ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { cls, inkCss, inkFill, inkText, type Ink } from '../lib';

// Hand-drawn SVG charts in the ink palette: no chart library (the UI ships inside the Android
// APK and the VPS binary). Every chart has a hover layer; identity is never colour alone (a
// legend or a label always names the series).

// ---- Trend: a smooth line over days or hours, the period before as a dashed ghost -------------
//
// The line chart came back after a stacked-column version read as noise. The detail lives in
// the hover/tap tooltip instead: the breakdown of each point (categories, or devices) and the
// value before. Drawn at the container's real width so text stays its size on a phone.

export function Trend({ points, prev, labels, titles, format, onPick, height = 200, goal, avg, breakdown, bands, highlight, prevLabel = 'before', color = 'var(--hue, var(--lime))' }: {
  points: number[]; prev?: number[]; labels: string[]; titles?: string[]; format: (v: number) => string; onPick?: (i: number) => void;
  height?: number; goal?: number; avg?: number; breakdown?: ColSeg[][]; bands?: { from: number; to: number; label: string }[]; highlight?: number;
  prevLabel?: string; color?: string;
}) {
  const [box, measured] = useWidth(280);
  const [hover, setHover] = useState<number | null>(null);
  const uid = useMemo(() => `tr${++flowUid}`, []);
  const W = measured || 640, H = height, B = 22, T = bands ? 18 : 10, L = 38, Rr = 6;
  const n = points.length;
  const top = Math.max(1, goal ?? 0, avg ?? 0, ...points, ...(prev ?? []));
  const step = NICE.find((x) => top / x <= 3) ?? NICE[NICE.length - 1];
  const max = Math.max(top * 1.1, step);
  const x = (i: number) => (n <= 1 ? W / 2 : L + (i / (n - 1)) * (W - L - Rr));
  const y = (v: number) => H - B - (v / max) * (H - B - T);
  // Horizontal tangents at each point: smooth, and never dips below zero between two values.
  const path = (vals: number[]) => vals.map((v, i) => (i === 0 ? `M${x(0)} ${y(v)}` : `C ${(x(i - 1) + x(i)) / 2} ${y(vals[i - 1])}, ${(x(i - 1) + x(i)) / 2} ${y(v)}, ${x(i)} ${y(v)}`)).join(' ');
  const line = path(points);
  const area = `${line} L ${x(n - 1)} ${H - B} L ${x(0)} ${H - B} Z`;
  const ticks = Array.from({ length: Math.floor(max / step) }, (_, i) => (i + 1) * step);
  const idx = (e: MouseEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    return Math.max(0, Math.min(n - 1, Math.round((((e.clientX - r.left) / r.width) * W - L) / ((W - L - Rr) / Math.max(1, n - 1)))));
  };
  const every = n > 24 ? Math.ceil(n / 7) : 1;
  const h = hover;
  const rows = h !== null && breakdown?.[h] ? [...breakdown[h]].filter((r) => r.value > 0).sort((a, b) => b.value - a.value).slice(0, 6) : [];
  return (
    <div class="chart" ref={box}>
      {measured > 0 && (
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H}
          onPointerMove={(e) => e.pointerType === 'mouse' && setHover(idx(e))}
          onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}
          onClick={(e) => {
            const i = idx(e);
            const touch = ['touch', 'pen'].includes((e as any).pointerType);
            if (touch && hover !== i) setHover(i);
            else if (onPick) onPick(i);
            else setHover(hover === i ? null : i);
          }}
          style={{ cursor: onPick ? 'pointer' : 'default' }}>
          <defs>
            <linearGradient id={`${uid}-a`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color={color} stop-opacity=".38" />
              <stop offset="1" stop-color={color} stop-opacity="0" />
            </linearGradient>
          </defs>
          {bands?.map((b, i) => (
            <g key={'bd' + i}>
              {i % 2 === 1 && <rect x={x(b.from)} y={T - 16} width={x(Math.min(n - 1, b.to)) - x(b.from)} height={H - B - T + 16} rx="10" fill="rgba(255,255,255,.025)" />}
              <text class="chart-axis" x={x(b.from) + 6} y={T - 5}>{b.label}</text>
            </g>
          ))}
          {ticks.map((v, i) => (
            <g key={'t' + i}>
              <line class="chart-grid" x1={L} x2={W} y1={y(v)} y2={y(v)} />
              <text class="chart-axis" x={L - 8} y={y(v) + 3.5} text-anchor="end">{format(v)}</text>
            </g>
          ))}
          {goal ? <g><line x1={L} x2={W} y1={y(goal)} y2={y(goal)} stroke="var(--lime)" stroke-dasharray="2 5" opacity=".8" /><text class="chart-axis chart-label" x={L + 6} y={y(goal) - 6} style={{ fill: 'var(--lime)' }}>Limit {format(goal)}</text></g> : null}
          {avg ? <g><line x1={L} x2={W} y1={y(avg)} y2={y(avg)} stroke="var(--text-3)" stroke-dasharray="3 5" /><text class="chart-axis chart-label" x={W - 4} y={y(avg) - 6} text-anchor="end">avg {format(avg)}</text></g> : null}
          <path class="area-path" d={area} fill={`url(#${uid}-a)`} />
          {prev && prev.length === n && <path d={path(prev)} fill="none" stroke="var(--text-3)" stroke-width={1.6} stroke-dasharray="4 5" />}
          <path class="line-path" d={line} fill="none" stroke={color} stroke-width={2.6} stroke-linejoin="round" stroke-linecap="round" pathLength={1000} />
          {n <= 31 && points.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={n <= 14 ? 4 : 2.6} fill="var(--surface)" stroke={color} stroke-width={2} />)}
          {labels.map((l, i) => l && i % every === 0 && <text key={'l' + i} class="chart-axis" x={x(i)} y={H - 6} text-anchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} style={i === highlight ? { fill: 'var(--text)' } : undefined}>{l}</text>)}
          {h !== null && (
            <g>
              <line x1={x(h)} x2={x(h)} y1={T} y2={H - B} stroke="var(--text-3)" />
              {prev && prev[h] !== undefined && <circle cx={x(h)} cy={y(prev[h])} r={4} fill="var(--text-3)" />}
              <circle cx={x(h)} cy={y(points[h])} r={6} fill={color} stroke="var(--surface)" stroke-width={2.5} />
            </g>
          )}
        </svg>
      )}
      {h !== null && (
        <div class="chart-tip" style={{ left: `${Math.min(82, Math.max(18, (x(h) / W) * 100))}%`, top: `${(y(points[h]) / H) * 100}%` }}>
          {titles?.[h] || labels[h]} · <b>{format(points[h])}</b>
          {prev && prev[h] !== undefined && <span class="muted"> · {prevLabel} {format(prev[h])}</span>}
          {rows.length > 1 && (
            <div class="tip-rows">
              {rows.map((r) => <Fragment key={r.key}><i style={{ background: r.color }} /><span>{r.name}</span><span>{format(r.value)}</span></Fragment>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---- Wheel: a two-ring sunburst, groups inside and their items outside ----------------------

export type WheelGroup = { id: string; label: string; value: number; ink: Ink; items: { id: string; label: string; value: number }[] };

function arc(r0: number, r1: number, a0: number, a1: number) {
  const c = 150;
  const p = (r: number, a: number) => `${c + r * Math.cos(a)} ${c + r * Math.sin(a)}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p(r1, a0)} A ${r1} ${r1} 0 ${large} 1 ${p(r1, a1)} L ${p(r0, a1)} A ${r0} ${r0} 0 ${large} 0 ${p(r0, a0)} Z`;
}

export function Wheel({ groups, format, centerLabel = 'Total', onPick }: { groups: WheelGroup[]; format: (v: number) => string; centerLabel?: string; onPick?: (id: string) => void }) {
  const [hot, setHot] = useState<{ g: string; i?: string } | null>(null);
  const total = groups.reduce((s, g) => s + g.value, 0) || 1;
  const pad = 0.012;
  let a = -Math.PI / 2;
  const segs = groups.map((g) => {
    const a0 = a;
    const a1 = a + (g.value / total) * Math.PI * 2;
    a = a1;
    let b = a0;
    const items = g.items.map((it, k) => {
      const b0 = b;
      const b1 = b + (it.value / Math.max(1, g.value)) * (a1 - a0);
      b = b1;
      return { ...it, b0, b1, k };
    });
    return { g, a0, a1, items };
  });
  const hg = hot && groups.find((g) => g.id === hot.g);
  const hi = hot?.i && hg?.items.find((x) => x.id === hot.i);
  const shown = hi ? { label: hi.label, value: hi.value } : hg ? { label: hg.label, value: hg.value } : { label: centerLabel, value: total };
  const dimG = (id: string) => hot && hot.g !== id;
  return (
    <div class="wheel">
      <svg viewBox="0 0 300 300" style={{ maxWidth: 300 }} onPointerLeave={() => setHot(null)}>
        {segs.map(({ g, a0, a1, items }, gi) => (
          <g key={g.id}>
            <path
              class={cls('wheel-arc', dimG(g.id) && 'dim', hot?.g === g.id && !hot.i && 'hot')}
              style={{ animationDelay: `${gi * 0.05}s` }}
              d={arc(58, 98, a0 + pad, Math.max(a0 + pad, a1 - pad))}
              fill={inkFill(g.ink)}
              onPointerEnter={() => setHot({ g: g.id })}
              onClick={() => onPick?.('c:' + g.id)}
            />
            {items.map((it) => (
              <path
                key={it.id}
                class={cls('wheel-arc', (dimG(g.id) || (hot?.i && hot.i !== it.id)) && 'dim', hot?.i === it.id && 'hot')}
                style={{ animationDelay: `${0.15 + gi * 0.05}s` }}
                d={arc(102, 140, it.b0 + pad / 2, Math.max(it.b0 + pad / 2, it.b1 - pad / 2))}
                fill={inkFill(g.ink)}
                opacity={it.k % 2 ? 0.55 : 0.85}
                onPointerEnter={() => setHot({ g: g.id, i: it.id })}
                onClick={() => !it.id.endsWith(':rest') && onPick?.('a:' + it.id)}
              />
            ))}
          </g>
        ))}
        <text class="wheel-center" x="150" y="140" text-anchor="middle" fill="var(--bone-muted)" font-size="12" font-weight="700" style={{ textTransform: 'uppercase', letterSpacing: '.1em' }}>{shown.label.length > 18 ? shown.label.slice(0, 17) + '…' : shown.label}</text>
        <text class="wheel-center" x="150" y="166" text-anchor="middle" fill="var(--bone)" font-size="26" font-weight="700">{format(shown.value)}</text>
        <text x="150" y="185" text-anchor="middle" fill="var(--bone-faint)" font-size="11.5" font-weight="650">{Math.round((shown.value / total) * 100)}%</text>
      </svg>
      <div class="wheel-list">
        {groups.map((g) => (
          <button key={g.id} class={cls('wheel-row', hot?.g === g.id && 'on')} onPointerEnter={() => setHot({ g: g.id })} onPointerLeave={() => setHot(null)} onClick={() => (onPick ? onPick('c:' + g.id) : setHot(hot?.g === g.id ? null : { g: g.id }))}>
            <i style={{ background: inkCss(g.ink) }} />
            <span class="grow">
              <b>{g.label}</b>
              <span class="muted small block">{g.items.slice(0, 3).map((x) => x.label).join(', ')}{g.items.length > 3 ? ` +${g.items.length - 3}` : ''}</span>
            </span>
            <span class="num">{format(g.value)}</span>
            <span class="muted small num" style={{ width: 34, textAlign: 'right' }}>{Math.round((g.value / total) * 100)}%</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---- Flow: a Sankey built from whole paths (Insights: when → device → category → app) -----------
//
// The input is paths, not links: each path is one node per column with a value (an app's time
// on one device, split across that device's hours). Links are summed from them for drawing,
// but a selection is answered from the paths, so selecting the Pixel lights only the minutes
// that actually ran through the Pixel, band by band, and nothing it never touched. The old
// version walked links transitively; since category → app links are shared by every device,
// selecting one device lit every app of every category it had touched, on every device.

export type FlowNode = { id: string; label: string; ink: Ink };
export type FlowPath = { keys: string[]; value: number };

/** What of each node flows through `id`: the selection's footprint, per node. */
export function through(paths: FlowPath[], id: string | null) {
  const out: Record<string, number> = {};
  if (!id) return out;
  for (const p of paths) {
    if (!p.keys.includes(id)) continue;
    for (const k of p.keys) out[k] = (out[k] ?? 0) + p.value;
  }
  return out;
}

let flowUid = 0;

export function useWidth(min = 300) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(min, Math.round(el.clientWidth))));
    ro.observe(el);
    setW(Math.max(min, Math.round(el.clientWidth)));
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function Flow({ columns, paths, format, heads, selected, onSelect }: {
  columns: FlowNode[][]; paths: FlowPath[]; format: (v: number) => string; heads?: string[];
  selected: string | null; onSelect: (id: string | null) => void;
}) {
  const [box, measured] = useWidth(300);
  const [hover, setHover] = useState<string | null>(null);
  const uid = useMemo(() => `fl${++flowUid}`, []);
  const W = measured || 720;
  const narrow = W < 560;
  const n = columns.length;
  const NW = narrow ? 8 : 11, PAD = narrow ? 6 : 8, TOP = heads ? 22 : 6;
  const LEFT = narrow ? 78 : 104, RIGHT = narrow ? 104 : 150;
  const colX = columns.map((_, i) => LEFT + (i * (W - LEFT - RIGHT - NW)) / Math.max(1, n - 1));
  const layout = useMemo(() => {
    const links = new Map<string, { from: string; to: string; value: number }>();
    const val: Record<string, number> = {};
    for (const p of paths) {
      for (const k of p.keys) val[k] = (val[k] ?? 0) + p.value;
      for (let i = 0; i + 1 < p.keys.length; i++) {
        const key = p.keys[i] + '>' + p.keys[i + 1];
        const l = links.get(key) ?? { from: p.keys[i], to: p.keys[i + 1], value: 0 };
        l.value += p.value;
        links.set(key, l);
      }
    }
    const rows = Math.max(...columns.map((c) => c.length));
    const H = Math.max(narrow ? 300 : 280, rows * (narrow ? 30 : 32) + TOP + 10);
    const k = Math.min(...columns.map((c) => {
      const tot = c.reduce((s, nd) => s + (val[nd.id] ?? 0), 0);
      return tot ? (H - TOP - 10 - PAD * (c.length - 1)) / tot : Infinity;
    }));
    const pos: Record<string, { x: number; y: number; h: number; col: number }> = {};
    columns.forEach((c, ci) => {
      const tot = c.reduce((s, nd) => s + Math.max(2, (val[nd.id] ?? 0) * k), 0) + PAD * (c.length - 1);
      let y = TOP + (H - TOP - 10 - tot) / 2;
      for (const nd of c) {
        const h = Math.max(2, (val[nd.id] ?? 0) * k);
        pos[nd.id] = { x: colX[ci], y, h, col: ci };
        y += h + PAD;
      }
    });
    // Bands leave a node in the order of their other end, so they don't cross at the node.
    const so: Record<string, number> = {}, ti: Record<string, number> = {};
    const list = [...links.values()].filter((l) => pos[l.from] && pos[l.to]);
    const bySrc = [...list].sort((a, b) => pos[a.to].y - pos[b.to].y);
    const byDst = [...list].sort((a, b) => pos[a.from].y - pos[b.from].y);
    const sy: Record<string, number> = {}, ty: Record<string, number> = {};
    for (const l of bySrc) { sy[l.from + '>' + l.to] = pos[l.from].y + (so[l.from] ?? 0); so[l.from] = (so[l.from] ?? 0) + l.value * k; }
    for (const l of byDst) { ty[l.from + '>' + l.to] = pos[l.to].y + (ti[l.to] ?? 0); ti[l.to] = (ti[l.to] ?? 0) + l.value * k; }
    const band = (x0: number, y0: number, x1: number, y1: number, h: number) => {
      const mx = (x0 + x1) / 2;
      return `M${x0} ${y0} C ${mx} ${y0}, ${mx} ${y1}, ${x1} ${y1} L ${x1} ${y1 + h} C ${mx} ${y1 + h}, ${mx} ${y0 + h}, ${x0} ${y0 + h} Z`;
    };
    const bands = list.map((l) => {
      const key = l.from + '>' + l.to;
      return { l, key, x0: pos[l.from].x + NW, x1: pos[l.to].x, y0: sy[key], y1: ty[key], h: l.value * k };
    });
    return { pos, bands, H, val, k, band };
  }, [columns, paths, W]);
  const active = selected ?? hover;
  // Hover settles before it redraws: sweeping the pointer across the chart used to re-render
  // every band for every node it crossed, which is what read as jank.
  const hoverTimer = useRef(0);
  const hoverTo = (id: string | null) => {
    clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => setHover(id), id ? 70 : 120);
  };
  const lit = useMemo(() => through(paths, active), [paths, active]);
  // The lit share of each link, from the paths that run through the selection.
  const litLinks = useMemo(() => {
    const out: Record<string, number> = {};
    if (!active) return out;
    for (const p of paths) {
      if (!p.keys.includes(active)) continue;
      for (let i = 0; i + 1 < p.keys.length; i++) {
        const key = p.keys[i] + '>' + p.keys[i + 1];
        out[key] = (out[key] ?? 0) + p.value;
      }
    }
    return out;
  }, [paths, active]);
  const nodes = columns.flat();
  const inkOf: Record<string, Ink> = {};
  for (const nd of nodes) inkOf[nd.id] = nd.ink;
  const { pos, bands, H, val, k, band } = layout;
  // The parts that don't change with the selection are built once per layout and reused, so a
  // selection only re-renders the lit paths and the node labels.
  const still = useMemo(() => (
    <>
      <defs>
        {bands.map(({ l, x0, x1 }, i) => (
          <linearGradient key={i} id={`${uid}-${i}`} gradientUnits="userSpaceOnUse" x1={x0} x2={x1} y1="0" y2="0">
            <stop offset="0" stop-color={inkOf[l.from]?.color ?? '#888'} />
            <stop offset="1" stop-color={inkOf[l.to]?.color ?? '#888'} />
          </linearGradient>
        ))}
        <clipPath id={`${uid}-reveal`}><rect class="flow-reveal" x="0" y="0" width={W} height={H} /></clipPath>
      </defs>
      <g clip-path={`url(#${uid}-reveal)`} class="flow-base">
        {bands.map(({ l, x0, x1, y0, y1, h }, i) => (
          <path key={'b' + i} class="flow-band" d={band(x0, y0, x1, y1, h)} fill={`url(#${uid}-${i})`}>
            <title>{`${nodes.find((x) => x.id === l.from)?.label} → ${nodes.find((x) => x.id === l.to)?.label}: ${format(l.value)}`}</title>
          </path>
        ))}
      </g>
    </>
  ), [layout]);
  return (
    <div class="chart" ref={box}>
      {measured > 0 && (
        <svg class={active ? 'flow has-sel' : 'flow'} viewBox={`0 0 ${W} ${H}`} width={W} height={H} onPointerLeave={() => hoverTo(null)} role="img" aria-label="How screen time flows from devices to categories to apps">
          {still}
          {heads?.map((h, i) => (
            <text key={h} class="flow-head" x={i === 0 ? colX[i] + NW : i === n - 1 ? colX[i] : colX[i] + NW / 2} y={12} text-anchor={i === 0 ? 'end' : i === n - 1 ? 'start' : 'middle'}>{h}</text>
          ))}
          {active && (
            <g class="flow-lit" key={active}>
              {bands.map(({ key, x0, x1, y0, y1 }, i) => {
                const v = litLinks[key];
                return v ? <path key={'l' + i} d={band(x0, y0, x1, y1, v * k)} fill={`url(#${uid}-${i})`} /> : null;
              })}
            </g>
          )}
          {nodes.map((nd, ni) => {
            const p = pos[nd.id];
            if (!p) return null;
            const first = p.col === 0, last = p.col === n - 1;
            const tx = first ? p.x - 6 : p.x + NW + 6;
            const on = !active || (lit[nd.id] ?? 0) > 0;
            const max = last ? (narrow ? 14 : 20) : first ? (narrow ? 11 : 14) : narrow ? 12 : 16;
            const lh = active && lit[nd.id] ? lit[nd.id] * k : 0;
            const showSub = p.h > 22 && (!narrow || last || first);
            return (
              <g key={nd.id} class={cls('flow-node', !on && 'dim')} style={{ animationDelay: `${0.15 + ni * 0.015}s` }}
                onPointerEnter={(e) => e.pointerType === 'mouse' && hoverTo(nd.id)}
                onClick={() => onSelect(selected === nd.id ? null : nd.id)}>
                <rect class="flow-hit" x={first ? 0 : p.x - 4} y={p.y - 3} width={first ? p.x + NW + 4 : last ? W - p.x + 4 : NW + 90} height={p.h + 6} fill="transparent" />
                <rect x={p.x} y={p.y} width={NW} height={p.h} rx={2} fill={inkFill(nd.ink)} opacity={active && !lh ? 0.5 : 1} />
                {lh > 0 && lh < p.h - 0.5 && <rect x={p.x - 2} y={p.y} width={NW + 4} height={lh} rx={2} fill="none" stroke="var(--text)" stroke-width="1.2" />}
                {selected === nd.id && <rect x={p.x - 3} y={p.y - 3} width={NW + 6} height={p.h + 6} rx={3} fill="none" stroke="var(--text)" stroke-width="1.5" />}
                <text class="flow-label" x={tx} y={p.y + p.h / 2 + (showSub ? -2 : 4)} text-anchor={first ? 'end' : 'start'}>{nd.label.length > max ? nd.label.slice(0, max - 1) + '…' : nd.label}</text>
                {showSub && <text class="flow-sub" x={tx} y={p.y + p.h / 2 + 11} text-anchor={first ? 'end' : 'start'}>{active && lit[nd.id] !== undefined && lit[nd.id] < (val[nd.id] ?? 0) - 1 ? `${format(lit[nd.id])} of ${format(val[nd.id] ?? 0)}` : format(val[nd.id] ?? 0)}</text>}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

// ---- Treemap: area is time, grouped by category -----------------------------------------------

type Rect = { x: number; y: number; w: number; h: number };

function squarify(vals: number[], W: number, H: number): Rect[] {
  const total = vals.reduce((s, v) => s + v, 0) || 1;
  const areas = vals.map((v) => (v / total) * W * H);
  const out: Rect[] = [];
  let rx = 0, ry = 0, rw = W, rh = H;
  let row: number[] = [];
  const worst = (r: number[], side: number) => {
    const s = r.reduce((a, b) => a + b, 0);
    const mx = Math.max(...r), mn = Math.min(...r);
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
  };
  const place = (r: number[]) => {
    const s = r.reduce((a, b) => a + b, 0);
    if (rw >= rh) {
      const cw = s / rh;
      let cy = ry;
      for (const a of r) { out.push({ x: rx, y: cy, w: cw, h: a / cw }); cy += a / cw; }
      rx += cw; rw -= cw;
    } else {
      const ch = s / rw;
      let cx = rx;
      for (const a of r) { out.push({ x: cx, y: ry, w: a / ch, h: ch }); cx += a / ch; }
      ry += ch; rh -= ch;
    }
  };
  let i = 0;
  while (i < areas.length) {
    const side = Math.min(rw, rh);
    if (row.length === 0 || worst([...row, areas[i]], side) <= worst(row, side)) {
      row.push(areas[i]);
      i++;
    } else {
      place(row);
      row = [];
    }
  }
  if (row.length) place(row);
  return out;
}

export function Treemap({ items, format, tall, onPick }: { items: { id: string; label: string; sub: string; value: number; ink: Ink }[]; format: (v: number) => string; tall?: boolean; onPick?: (id: string) => void }) {
  const W = 100, H = tall || innerWidth < 640 ? 100 : 56;
  const list = items.filter((x) => x.value > 0);
  const rects = squarify(list.map((x) => x.value), W, H);
  return (
    <div class="treemap" style={{ aspectRatio: `${W} / ${H}` }}>
      {list.map((it, i) => {
        const r = rects[i];
        const small = r.w < 14 || r.h < 12;
        const solid = !it.ink.hatch;
        return (
          <div
            key={it.id}
            class="tm-cell"
            onClick={() => onPick?.('a:' + it.id)}
            title={`${it.label} · ${it.sub} · ${format(it.value)}`}
            style={{ left: `${(r.x / W) * 100}%`, top: `${(r.y / H) * 100}%`, width: `${(r.w / W) * 100}%`, height: `${(r.h / H) * 100}%`, background: inkCss(it.ink), color: inkText(it.ink), animationDelay: `${i * 0.03}s` }}
          >
            {!small && (
              <>
                <b style={solid ? undefined : { background: 'var(--ink-850)', padding: '1px 5px', borderRadius: 5, alignSelf: 'flex-start' }}>{it.label}</b>
                {r.h >= 20 && <span style={solid ? undefined : { background: 'var(--ink-850)', padding: '1px 5px', borderRadius: 5, alignSelf: 'flex-start' }}>{format(it.value)}</span>}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---- Columns: one bar per day or hour, stacked by whatever names the time --------------------
//
// Drawn at the container's real pixel width (useWidth), so axis text stays 10.5px on a phone
// instead of being scaled down with a fixed viewBox. A tap shows the column's breakdown; a
// second tap (or a click with a mouse) opens it, where there is somewhere to open.

const NICE = [1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 14400, 21600, 28800, 43200, 86400, 172800];

export type ColSeg = { key: string; value: number; color: string; name: string };
export type Col = { label: string; segs: ColSeg[]; title?: string; marker?: number };

export function Columns({ cols, height = 170, format, onPick, avg, goal, goalLabel = 'Goal', bands, highlight, axis = true, markerLabel = 'Before', minW = 280, compactTip }: {
  cols: Col[]; height?: number; format: (v: number) => string; onPick?: (i: number) => void; avg?: number; goal?: number; goalLabel?: string;
  bands?: { from: number; to: number; label: string }[]; highlight?: number; axis?: boolean; markerLabel?: string; minW?: number; compactTip?: boolean;
}) {
  const [box, measured] = useWidth(minW);
  const [hover, setHover] = useState<number | null>(null);
  const W = measured || 600, H = height;
  const L = axis ? 34 : 0, B = 18, T = bands ? 16 : 6;
  const n = cols.length;
  const totals = cols.map((c) => c.segs.reduce((s, x) => s + x.value, 0));
  const top = Math.max(1, goal ?? 0, avg ?? 0, ...totals, ...cols.map((c) => c.marker ?? 0));
  // Round gridlines (1h, 2h, 30m, 10 reels), not halves of whatever the tallest bar was.
  const step = NICE.find((x) => top / x <= 3) ?? NICE[NICE.length - 1];
  const max = Math.max(top * 1.08, step);
  const slot = (W - L) / Math.max(1, n);
  const bw = Math.max(2, Math.min(36, slot * (n > 20 ? 0.66 : 0.6)));
  const x = (i: number) => L + i * slot + (slot - bw) / 2;
  const y = (v: number) => H - B - (v / max) * (H - B - T);
  const ticks = Array.from({ length: Math.floor(max / step) }, (_, i) => (i + 1) * step);
  const every = n > 24 ? Math.ceil(n / 8) : n > 14 ? 3 : 1;
  const pick = (e: PointerEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const i = Math.floor(((e.clientX - r.left) / r.width * W - L) / slot);
    return i >= 0 && i < n ? i : null;
  };
  const h = hover;
  return (
    <div class="chart" ref={box}>
      {measured > 0 && (
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H}
          onPointerMove={(e) => e.pointerType === 'mouse' && setHover(pick(e))}
          onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}
          onClick={(e) => {
            const i = pick(e as unknown as PointerEvent);
            if (i === null) return setHover(null);
            // WebKitGTK (the Linux desktop app) leaves pointerType empty on click: only a
            // real touch or pen gets the tap-to-preview step, or a mouse would need two clicks.
            const touch = ['touch', 'pen'].includes((e as any).pointerType);
            if (touch && hover !== i) setHover(i);
            else if (onPick) onPick(i);
            else setHover(hover === i ? null : i);
          }}
          style={{ cursor: onPick ? 'pointer' : 'default' }}>
          {bands?.map((b, i) => (
            <g key={'bd' + i}>
              {i % 2 === 1 && <rect x={L + b.from * slot} y={T - 14} width={(b.to - b.from) * slot} height={H - B - T + 14} fill="rgba(255,255,255,.025)" />}
              <text class="chart-axis" x={L + b.from * slot + 4} y={T - 4}>{b.label}</text>
            </g>
          ))}
          {axis && ticks.map((v, i) => (
            <g key={'t' + i}>
              <line class="chart-grid" x1={L} x2={W} y1={y(v)} y2={y(v)} />
              <text class="chart-axis" x={L - 6} y={y(v) + 3.5} text-anchor="end">{format(v)}</text>
            </g>
          ))}
          <line class="chart-base" x1={L} x2={W} y1={H - B} y2={H - B} />
          {cols.map((c, i) => {
            let acc = 0;
            const segs = c.segs.filter((sg) => sg.value > 0);
            return (
              <g key={i} opacity={h !== null && h !== i ? 0.55 : 1}>
                {h === i && <rect x={L + i * slot} y={T} width={slot} height={H - B - T} fill="rgba(255,255,255,.04)" />}
                {segs.map((sg, k) => {
                  const y1 = y(acc + sg.value), y0 = y(acc);
                  acc += sg.value;
                  const top = k === segs.length - 1;
                  // 1px of surface between stacked segments so neighbours never merge.
                  const hh = Math.max(0.5, y0 - y1 - (top ? 0 : 1));
                  return <rect key={sg.key} class="col-rect" style={{ animationDelay: `${Math.min(0.4, i * 0.012)}s` }} x={x(i)} y={y1} width={bw} height={hh} rx={top ? Math.min(2.5, bw / 3) : 0} fill={sg.color} />;
                })}
                {i === highlight && <circle cx={x(i) + bw / 2} cy={H - B + 2} r={2} fill="var(--lime)" />}
                {c.marker !== undefined && c.marker > 0 && <line x1={x(i) - 2} x2={x(i) + bw + 2} y1={y(c.marker)} y2={y(c.marker)} stroke="var(--text-2)" stroke-width="2" stroke-linecap="round" opacity=".7" />}
                {c.label && i % every === 0 && <text class="chart-axis" x={x(i) + bw / 2} y={H - 4} text-anchor="middle" fill={i === highlight ? 'var(--text)' : undefined}>{c.label}</text>}
              </g>
            );
          })}
          {avg !== undefined && avg > 0 && (
            <g>
              <line x1={L} x2={W} y1={y(avg)} y2={y(avg)} stroke="var(--text-2)" stroke-dasharray="3 4" />
              <text class="chart-axis chart-label" x={W} y={y(avg) - 4} text-anchor="end" style={{ fill: 'var(--text-2)' }}>avg {format(avg)}</text>
            </g>
          )}
          {goal !== undefined && goal > 0 && (
            <g>
              <line x1={L} x2={W} y1={y(goal)} y2={y(goal)} stroke="var(--lime)" stroke-dasharray="2 4" opacity=".8" />
              <text class="chart-axis chart-label" x={L + 4} y={y(goal) - 4} style={{ fill: 'var(--lime)' }}>{goalLabel} {format(goal)}</text>
            </g>
          )}
        </svg>
      )}
      {h !== null && cols[h] && (
        <div class="chart-tip" style={{ left: `${Math.min(84, Math.max(16, ((x(h) + bw / 2) / W) * 100))}%`, top: `${(y(totals[h]) / H) * 100}%` }}>
          {cols[h].title || cols[h].label} · <b>{format(totals[h])}</b>
          {cols[h].marker !== undefined && <span class="muted"> · {markerLabel} {format(cols[h].marker!)}</span>}
          {!compactTip && cols[h].segs.filter((sg) => sg.value > 0).length > 1 && (
            <div class="tip-rows">
              {[...cols[h].segs].filter((sg) => sg.value > 0).sort((a, b) => b.value - a.value).slice(0, 6).map((sg) => (
                <Fragment key={sg.key}><i style={{ background: sg.color }} /><span>{sg.name}</span><span>{format(sg.value)}</span></Fragment>
              ))}
            </div>
          )}
          {onPick && <div class="muted small" style={{ marginTop: 4 }}>Tap again to open</div>}
        </div>
      )}
    </div>
  );
}

export function Stat({ label, children, sub, invert }: { label: string; children: ComponentChildren; sub?: ComponentChildren; invert?: boolean }) {
  return (
    <div class={cls('kpi', invert && 'invert')}>
      <span class="kpi-label">{label}</span>
      <strong>{children}</strong>
      {sub && <span class="muted small">{sub}</span>}
    </div>
  );
}
