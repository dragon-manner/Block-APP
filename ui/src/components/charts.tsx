import { Fragment, type ComponentChildren } from 'preact';
import { useMemo, useRef, useState } from 'preact/hooks';
import { cls, inkCss, inkFill, inkText, type Ink } from '../lib';

// Hand-drawn SVG charts in the ink palette: no chart library (the UI ships inside the Android
// APK and the VPS binary). Every chart has a hover layer; identity is never colour alone (a
// legend or a label always names the series).

// ---- Trend: one series over days, with the previous period as a dashed ghost --------------------

export function Trend({ points, prev, labels, format, onPick, height = 190, goal }: {
  points: number[]; prev?: number[]; labels: string[]; format: (v: number) => string; onPick?: (i: number) => void; height?: number; goal?: number;
}) {
  // A narrower box on phones so axis text isn't scaled down to nothing.
  const W = innerWidth < 640 ? 380 : 640, H = height, B = 22, T = 10;
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const n = points.length;
  const max = Math.max(1, goal ?? 0, ...points, ...(prev ?? [])) * 1.08;
  const x = (i: number) => (n <= 1 ? W / 2 : (i / (n - 1)) * W);
  const y = (v: number) => H - B - (v / max) * (H - B - T);
  // Horizontal tangents at each point: smooth, and never dips below zero between two days.
  const path = (vals: number[]) =>
    vals.map((v, i) => (i === 0 ? `M${x(0)} ${y(v)}` : `C ${(x(i - 1) + x(i)) / 2} ${y(vals[i - 1])}, ${(x(i - 1) + x(i)) / 2} ${y(v)}, ${x(i)} ${y(v)}`)).join(' ');
  const line = path(points);
  const area = `${line} L ${x(n - 1)} ${H - B} L ${x(0)} ${H - B} Z`;
  const pick = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left) / r.width) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  const grid = [0.25, 0.5, 0.75, 1].map((k) => max * k / 1.08);
  return (
    <div class="chart">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} onPointerMove={pick} onPointerLeave={() => setHover(null)} onClick={() => hover !== null && onPick?.(hover)} style={{ cursor: onPick ? 'pointer' : 'default', touchAction: 'pan-y' }}>
        {grid.map((g, i) => (
          <g key={i}>
            <line class="chart-grid" x1={0} x2={W} y1={y(g)} y2={y(g)} />
            <text class="chart-axis" x={W} y={y(g) - 4} text-anchor="end">{format(g)}</text>
          </g>
        ))}
        {goal ? <line x1={0} x2={W} y1={y(goal)} y2={y(goal)} stroke="var(--bone-muted)" stroke-dasharray="2 5" /> : null}
        <defs>
          <linearGradient id="trend-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="var(--accent)" stop-opacity=".35" />
            <stop offset="1" stop-color="var(--accent)" stop-opacity="0" />
          </linearGradient>
        </defs>
        <path class="area-path" d={area} fill="url(#trend-area)" />
        {prev && prev.length === n && <path d={path(prev)} fill="none" stroke="var(--bone-faint)" stroke-width={1.5} stroke-dasharray="4 5" />}
        <path class="line-path" d={line} fill="none" stroke="var(--accent)" stroke-width={2.4} stroke-linejoin="round" pathLength={1000} />
        {points.map((v, i) => n <= 14 && <circle key={i} cx={x(i)} cy={y(v)} r={3.4} fill="var(--ink-850)" stroke="var(--accent)" stroke-width={2} />)}
        {labels.map((l, i) => l && <text key={'l' + i} class="chart-axis" x={x(i)} y={H - 6} text-anchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{l}</text>)}
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--bone-faint)" />
            <circle cx={x(hover)} cy={y(points[hover])} r={5} fill="var(--accent)" stroke="var(--ink-850)" stroke-width={2} />
          </g>
        )}
      </svg>
      {hover !== null && (
        <div class="chart-tip" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(points[hover]) / H) * 100}%` }}>
          {labels[hover] || `#${hover + 1}`} · <b>{format(points[hover])}</b>
          {prev && prev[hover] !== undefined && <span style={{ opacity: 0.6 }}> · before {format(prev[hover])}</span>}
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

// ---- Flow: a Sankey across any number of columns (Insights: when → device → category → app) ---

export type FlowNode = { id: string; label: string; ink: Ink };
export type FlowLink = { from: string; to: string; value: number };

let flowUid = 0;

export function Flow({ columns, links, format, onPick, heads }: {
  columns: FlowNode[][]; links: FlowLink[]; format: (v: number) => string; onPick?: (id: string) => void; heads?: string[];
}) {
  const [hot, setHot] = useState<string | null>(null);
  const uid = useMemo(() => `fl${++flowUid}`, []);
  const W = 780, NW = 12, PAD = 9, TOP = heads ? 26 : 8, LEFT = 96, RIGHT = 128;
  const n = columns.length;
  const colX = columns.map((_, i) => LEFT + (i * (W - LEFT - RIGHT - NW)) / Math.max(1, n - 1));
  const layout = useMemo(() => {
    const inV: Record<string, number> = {}, outV: Record<string, number> = {};
    for (const l of links) {
      outV[l.from] = (outV[l.from] ?? 0) + l.value;
      inV[l.to] = (inV[l.to] ?? 0) + l.value;
    }
    // A node is as tall as the larger of what flows in and out; they differ only where a
    // device reported hours but no apps (or the reverse).
    const val: Record<string, number> = {};
    for (const c of columns) for (const nd of c) val[nd.id] = Math.max(inV[nd.id] ?? 0, outV[nd.id] ?? 0);
    const rows = Math.max(...columns.map((c) => c.length));
    const H = Math.max(260, rows * 34 + TOP + 12);
    const k = Math.min(...columns.map((c) => {
      const tot = c.reduce((s, nd) => s + (val[nd.id] ?? 0), 0);
      return tot ? (H - TOP - 12 - PAD * (c.length - 1)) / tot : Infinity;
    }));
    const pos: Record<string, { x: number; y: number; h: number; col: number }> = {};
    columns.forEach((c, ci) => {
      const tot = c.reduce((s, nd) => s + Math.max(2, (val[nd.id] ?? 0) * k), 0) + PAD * (c.length - 1);
      let y = TOP + (H - TOP - 12 - tot) / 2;
      for (const nd of c) {
        const h = Math.max(2, (val[nd.id] ?? 0) * k);
        pos[nd.id] = { x: colX[ci], y, h, col: ci };
        y += h + PAD;
      }
    });
    const so: Record<string, number> = {}, to: Record<string, number> = {};
    const sorted = [...links].filter((l) => pos[l.from] && pos[l.to]).sort((a, b) => pos[a.to].y - pos[b.to].y || pos[a.from].y - pos[b.from].y);
    const bands = sorted.map((l) => {
      const s = pos[l.from], t = pos[l.to];
      const h = l.value * k;
      const sy = s.y + (so[l.from] ?? 0);
      so[l.from] = (so[l.from] ?? 0) + h;
      const ty = t.y + (to[l.to] ?? 0);
      to[l.to] = (to[l.to] ?? 0) + h;
      const x0 = s.x + NW, x1 = t.x, mx = (x0 + x1) / 2;
      return { l, x0, x1, d: `M${x0} ${sy} C ${mx} ${sy}, ${mx} ${ty}, ${x1} ${ty} L ${x1} ${ty + h} C ${mx} ${ty + h}, ${mx} ${sy + h}, ${x0} ${sy + h} Z` };
    });
    return { pos, bands, H, val };
  }, [columns, links]);
  const nodes = columns.flat();
  const inkOf: Record<string, Ink> = {};
  for (const nd of nodes) inkOf[nd.id] = nd.ink;
  // Hovering a node lights its whole path, upstream and downstream, not just its own links.
  const lit = useMemo(() => {
    if (!hot) return null;
    const on = new Set([hot]);
    const walk = (dir: 'from' | 'to') => {
      let frontier = [hot];
      while (frontier.length) {
        const next: string[] = [];
        for (const l of links) {
          const a = dir === 'to' ? l.from : l.to, b = dir === 'to' ? l.to : l.from;
          if (frontier.includes(a) && !on.has(b)) { on.add(b); next.push(b); }
        }
        frontier = next;
      }
    };
    walk('to');
    walk('from');
    return on;
  }, [hot, links]);
  const isLit = (l: FlowLink) => !lit || (lit.has(l.from) && lit.has(l.to) && (l.from === hot || l.to === hot || layout.pos[l.from].col !== layout.pos[hot!].col));
  return (
    <div class="chart hscroll">
      <svg viewBox={`0 0 ${W} ${layout.H}`} style={{ minWidth: 600 }} onPointerLeave={() => setHot(null)}>
        <defs>
          {layout.bands.map(({ l, x0, x1 }, i) => (
            <linearGradient key={i} id={`${uid}-${i}`} gradientUnits="userSpaceOnUse" x1={x0} x2={x1} y1="0" y2="0">
              <stop offset="0" stop-color={inkOf[l.from]?.color ?? '#888'} />
              <stop offset="1" stop-color={inkOf[l.to]?.color ?? '#888'} />
            </linearGradient>
          ))}
          <clipPath id={`${uid}-reveal`}><rect class="flow-reveal" x="0" y="0" width={W} height={layout.H} /></clipPath>
        </defs>
        {heads?.map((h, i) => (
          <text key={h} class="flow-head" x={i === 0 ? colX[i] + NW : i === n - 1 ? colX[i] : colX[i] + NW / 2} y={12} text-anchor={i === 0 ? 'end' : i === n - 1 ? 'start' : 'middle'}>{h}</text>
        ))}
        <g clip-path={`url(#${uid}-reveal)`}>
          {layout.bands.map(({ l, d }, i) => (
            <path key={i} class="flow-link" d={d} fill={`url(#${uid}-${i})`} opacity={lit ? (isLit(l) ? 0.78 : 0.05) : 0.36}>
              <title>{`${nodes.find((x) => x.id === l.from)?.label} → ${nodes.find((x) => x.id === l.to)?.label}: ${format(l.value)}`}</title>
            </path>
          ))}
        </g>
        {nodes.map((nd, ni) => {
          const p = layout.pos[nd.id];
          if (!p) return null;
          const left = p.col === 0;
          const tx = left ? p.x - 8 : p.x + NW + 8;
          const dim = lit && !lit.has(nd.id);
          const max = p.col === n - 1 ? 17 : 13;
          return (
            <g key={nd.id} class={cls('flow-node', dim && 'dim')} style={{ animationDelay: `${0.2 + ni * 0.02}s` }} onPointerEnter={() => setHot(nd.id)} onClick={() => onPick?.(nd.id)}>
              <rect x={p.x - 2} y={p.y - 2} width={NW + 4} height={p.h + 4} rx={5} fill="transparent" />
              <rect x={p.x} y={p.y} width={NW} height={p.h} rx={4} fill={inkFill(nd.ink)} />
              <text class="flow-label" x={tx} y={p.y + p.h / 2 - (p.h > 24 ? 3 : -4)} text-anchor={left ? 'end' : 'start'}>{nd.label.length > max ? nd.label.slice(0, max - 1) + '…' : nd.label}</text>
              {p.h > 24 && <text class="flow-sub" x={tx} y={p.y + p.h / 2 + 11} text-anchor={left ? 'end' : 'start'}>{format(layout.val[nd.id] ?? 0)}</text>}
            </g>
          );
        })}
      </svg>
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
  const W = 100, H = tall ? 100 : 56;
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
                <span style={solid ? undefined : { background: 'var(--ink-850)', padding: '1px 5px', borderRadius: 5, alignSelf: 'flex-start' }}>{format(it.value)}</span>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---- Heatmap: weekday × hour, one hue from faint to full ----------------------------------------

const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function Heatmap({ grid, format }: { grid: number[][]; format: (v: number) => string }) {
  const max = Math.max(1, ...grid.flat());
  return (
    <div class="hscroll">
      <div class="heat" style={{ minWidth: 520 }}>
        <span />
        {Array.from({ length: 24 }, (_, h) => <span key={h} class="heat-label" style={{ textAlign: 'center' }}>{h % 6 === 0 ? (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`) : ''}</span>)}
        {grid.map((row, d) => (
          <Fragment key={d}>
            <span class="heat-label">{WD[d]}</span>
            {row.map((v, h) => (
              <span
                key={`${d}-${h}`}
                class="heat-cell"
                title={`${WD[d]} ${h}:00 · ${format(v)} on average`}
                style={{ background: v > 0 ? `rgba(96, 165, 250, ${0.12 + 0.88 * Math.pow(v / max, 0.8)})` : undefined, animationDelay: `${(d * 24 + h) * 0.003}s` }}
              />
            ))}
          </Fragment>
        ))}
      </div>
      <div class="row gap mt-s muted small"><span>Less</span>{[0.12, 0.3, 0.55, 0.8, 1].map((a) => <span key={a} style={{ width: 14, height: 14, borderRadius: 3, background: `rgba(96,165,250,${a})` }} />)}<span>More</span></div>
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
