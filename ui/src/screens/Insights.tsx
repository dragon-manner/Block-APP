import { Fragment, createContext } from 'preact';
import { bridge, haptic } from '../bridge';
import { useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api, apiCached, catalog, deviceNames, state } from '../api';
import { go } from '../nav';
import { Bars, Button, Count, Empty, Icon, Legend, PageHead, Panel, Seg, Sheet, Split } from '../components/ui';
import { Flow, Stat, Treemap, Trend, Wheel, through, type ColSeg, type FlowNode, type FlowPath, type WheelGroup } from '../components/charts';
import { GroveScene, weekOf } from './Grove';
import { tierOf } from '../components/Forest';
import { Tree } from '../components/Tree';
import { BUCKETS, addDays, bucketOf, catInk, categoryName, cls, dateLabel, deviceFill, deviceInk, dur, plural, swatch, swatchText, targetInfo, type Bucket } from '../lib';
import type { DaySummary, SessionRow, UsageRow } from '../types';

type Range = 'day' | 'week' | 'month';

export function Insights() {
  const [range, setRange] = useState<Range>('week');
  const [date, setDate] = useState(state.value!.enforce.date);
  return (
    <div class="page">
      <PageHead title="Insights" sub="Every device in one picture: where the time goes, how it connects, and how it compares." right={<Seg options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} value={range} onChange={setRange} />} />
      {range === 'day' ? <DayView date={date} setDate={setDate} /> : <PeriodView key={range} days={range === 'week' ? 7 : 30} onPickDay={(d) => { setDate(d); setRange('day'); }} />}
    </div>
  );
}

// ---- Shaping the data ----------------------------------------------------------------------------

function nameOf(target: string, name: string | undefined, _all?: UsageRow[]) {
  return targetInfo(target, name).name;
}

/** One row per thing: an old raw id ("android:com.spotify.music") and the catalog target it
 *  now matches ("music") are the same app, and listing both read as "Spotify, Spotify". The
 *  catalog id wins as the row's id, so a tap opens the target that keeps growing. */
function mergeRows(apps: UsageRow[]): UsageRow[] {
  const by = new Map<string, UsageRow>();
  for (const a of apps) {
    const t = targetInfo(a.target, a.name);
    const k = t.name + '|' + t.category;
    const m = by.get(k);
    if (!m) { by.set(k, { ...a, byDevice: { ...a.byDevice } }); continue; }
    m.seconds += a.seconds; m.opens += a.opens; m.reels += a.reels;
    for (const [d, v] of Object.entries(a.byDevice)) m.byDevice[d] = (m.byDevice[d] ?? 0) + v;
    if (m.target.includes(':') && !a.target.includes(':')) m.target = a.target;
  }
  return [...by.values()].sort((a, b) => b.seconds - a.seconds);
}

const hourName = (h: number) => (h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h - 12} PM`);
const hourShort = (h: number) => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

const PARTS = [
  { id: 'night', label: 'Night', from: 0, to: 6, color: '#7C83D6' },
  { id: 'morning', label: 'Morning', from: 6, to: 12, color: '#D9A13A' },
  { id: 'afternoon', label: 'Afternoon', from: 12, to: 18, color: '#2FB5A0' },
  { id: 'evening', label: 'Evening', from: 18, to: 24, color: '#D46A9A' },
];

function sumHours(hours: Record<string, number[]>) {
  const out = Array(24).fill(0);
  for (const hrs of Object.values(hours)) hrs.forEach((v, i) => (out[i] += v || 0));
  return out;
}

function sumDeviceHours(days: DaySummary[]) {
  const out: Record<string, number[]> = {};
  for (const d of days) for (const [dev, hrs] of Object.entries(d.hours)) {
    const o = (out[dev] ??= Array(24).fill(0));
    hrs.forEach((v, i) => (o[i] += v || 0));
  }
  return out;
}

function byCategory(targets: Record<string, number> | undefined) {
  const m: Record<string, number> = {};
  for (const [t, v] of Object.entries(targets ?? {})) {
    const c = targetInfo(t).category;
    m[c] = (m[c] ?? 0) + v;
  }
  return m;
}

function byBucket(cats: Record<string, number>) {
  const m: Record<Bucket, number> = { productive: 0, neutral: 0, distracting: 0 };
  for (const [c, v] of Object.entries(cats)) m[bucketOf(c)] += v;
  return m;
}

function appCats(apps: UsageRow[]) {
  const m: Record<string, number> = {};
  for (const a of apps) {
    const c = targetInfo(a.target, a.name).category;
    m[c] = (m[c] ?? 0) + a.seconds;
  }
  return m;
}

const catOrder = () => catalog.value.categories.map((c) => c.id);

function wheelGroups(apps: UsageRow[]): WheelGroup[] {
  const by = new Map<string, WheelGroup>();
  for (const a of apps) {
    const t = targetInfo(a.target, a.name);
    const g = by.get(t.category) ?? { id: t.category, label: categoryName(t.category), value: 0, ink: catInk(t.category), items: [] };
    g.value += a.seconds;
    // Same name, same category (an old raw id and its catalog target): one row, not two.
    const label = nameOf(a.target, a.name, apps);
    const twin = g.items.find((x) => x.label === label);
    if (twin) twin.value += a.seconds;
    else g.items.push({ id: a.target, label, value: a.seconds });
    by.set(t.category, g);
  }
  return [...by.values()]
    .filter((g) => g.value > 0)
    .sort((a, b) => b.value - a.value)
    .map((g) => {
      const items = g.items.sort((a, b) => b.value - a.value);
      if (items.length <= 8) return { ...g, items };
      const rest = items.slice(7).reduce((s, x) => s + x.value, 0);
      return { ...g, items: [...items.slice(0, 7), { id: g.id + ':rest', label: `${items.length - 7} more`, value: rest }] };
    });
}

function treemapItems(apps: UsageRow[]) {
  return [...apps].sort((a, b) => b.seconds - a.seconds).slice(0, 20).map((a) => {
    const t = targetInfo(a.target, a.name);
    return { id: a.target, label: nameOf(a.target, a.name, apps), sub: categoryName(t.category), value: a.seconds, ink: catInk(t.category) };
  });
}

/** Paths for the Sankey: one per app per device (per part of the day, when there are hours).
 *  The top apps get their own node; the rest fold into one node per category, named for what's
 *  in it, so nothing lands in an anonymous "everything else". */
function flowModel(apps: UsageRow[], hours: Record<string, number[]>, withTime: boolean, topN: number) {
  const sorted = [...apps].filter((a) => a.seconds > 0).sort((a, b) => b.seconds - a.seconds);
  const top = new Set(sorted.slice(0, topN).map((a) => a.target));
  const share: Record<string, number[]> = {};
  for (const [d, hrs] of Object.entries(hours)) {
    const tot = hrs.reduce((s, v) => s + (v || 0), 0);
    if (tot > 0) share[d] = PARTS.map((p) => hrs.slice(p.from, p.to).reduce((s, v) => s + (v || 0), 0) / tot);
  }
  const paths: FlowPath[] = [];
  const restCount: Record<string, string[]> = {};
  const devs = new Map<string, number>(), cats = new Map<string, number>(), appVal = new Map<string, number>(), parts = new Set<string>();
  for (const a of sorted) {
    const t = targetInfo(a.target, a.name);
    const node = top.has(a.target) ? 'a:' + a.target : 'r:' + t.category;
    if (!top.has(a.target)) (restCount[t.category] ??= []).push(a.target);
    cats.set(t.category, (cats.get(t.category) ?? 0) + a.seconds);
    appVal.set(node, (appVal.get(node) ?? 0) + a.seconds);
    for (const [d, v] of Object.entries(a.byDevice)) {
      if (v <= 0) continue;
      devs.set(d, (devs.get(d) ?? 0) + v);
      const sh = withTime ? share[d] : undefined;
      if (sh) {
        PARTS.forEach((p, i) => {
          if (sh[i] > 0.001) {
            paths.push({ keys: ['t:' + p.id, 'd:' + d, 'c:' + t.category, node], value: v * sh[i] });
            parts.add(p.id);
          }
        });
      } else paths.push({ keys: ['d:' + d, 'c:' + t.category, node], value: v });
    }
  }
  const order = catOrder();
  const catList = [...cats.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  const appNodes: FlowNode[] = [...appVal.keys()]
    .sort((a, b) => {
      const ca = a.startsWith('r:') ? a.slice(2) : targetInfo(a.slice(2)).category;
      const cb = b.startsWith('r:') ? b.slice(2) : targetInfo(b.slice(2)).category;
      return catList.indexOf(ca) - catList.indexOf(cb) || (a.startsWith('r:') ? 1 : 0) - (b.startsWith('r:') ? 1 : 0) || appVal.get(b)! - appVal.get(a)!;
    })
    .map((id) => id.startsWith('r:')
      ? { id, label: `+${restCount[id.slice(2)].length} ${categoryName(id.slice(2)).split(' ')[0].toLowerCase()}`, ink: catInk(id.slice(2)) }
      : { id, label: nameOf(id.slice(2), apps.find((x) => x.target === id.slice(2))?.name, apps), ink: catInk(targetInfo(id.slice(2)).category) });
  void order;
  const columns: FlowNode[][] = [
    [...devs.entries()].sort((a, b) => b[1] - a[1]).map(([d]) => ({ id: 'd:' + d, label: deviceNames.value[d] ?? 'Removed device', ink: deviceInk(d) })),
    catList.map((c) => ({ id: 'c:' + c, label: categoryName(c), ink: catInk(c) })),
    appNodes,
  ];
  if (withTime && parts.size) columns.unshift(PARTS.filter((p) => parts.has(p.id)).map((p) => ({ id: 't:' + p.id, label: p.label, ink: { color: p.color, hatch: false, slot: 0, text: '#000' } })));
  return { columns, paths, restCount };
}

type Note = { big: string; text: string; tone?: 'good' | 'bad' | 'muted' };

function dayNotes(apps: UsageRow[], total: number, hours: number[], byDevice: Record<string, number>): Note[] {
  const out: Note[] = [];
  if (!total) return out;
  const top = [...apps].sort((a, b) => b.seconds - a.seconds)[0];
  if (top) out.push({ big: `${pct(top.seconds, total)}%`, text: `went to ${targetInfo(top.target, top.name).name}, the most-used app or site.` });
  const b = byBucket(appCats(apps));
  out.push({ big: `${pct(b.distracting, total)}%`, text: `was distracting (${dur(b.distracting)}); ${pct(b.productive, total)}% was work and study (${dur(b.productive)}).`, tone: b.distracting > b.productive ? 'bad' : 'good' });
  const peak = hours.indexOf(Math.max(...hours));
  if (hours[peak] > 0) out.push({ big: hourName(peak), text: `was the heaviest hour, ${dur(hours[peak])} in total.` });
  const devs = Object.entries(byDevice).sort((a, b) => b[1] - a[1]);
  if (devs.length > 1) out.push({ big: `${pct(devs[0][1], total)}%`, text: `of it was on ${deviceNames.value[devs[0][0]] ?? 'one device'}.` });
  return out;
}

// ---- Pieces ----------------------------------------------------------------------------------

/** More work is good news and more distraction bad; neutral apps get no verdict. */
const trendTone = (category: string, delta: number) => {
  const b = bucketOf(category);
  return b === 'neutral' ? 'muted' : (b === 'productive') === delta > 0 ? 'good' : 'bad';
};

// Any node, slice, tile or row opens the drill-down; the period view sets how far back it looks.
const PickCtx = createContext<(id: string) => void>(() => {});

function AppTable({ apps, total, before }: { apps: UsageRow[]; total: number; before?: Record<string, number> }) {
  const pick = useContext(PickCtx);
  if (apps.length === 0) return <Empty icon="insights" title="Nothing recorded" />;
  return (
    <div class="app-table">
      {apps.map((a) => {
        const t = targetInfo(a.target, a.name);
        const prev = before?.[a.target];
        const delta = prev !== undefined && prev > 300 ? Math.round(((a.seconds - prev) / prev) * 100) : null;
        return (
          <button class="app-row clickable" key={a.target} onClick={() => pick('a:' + a.target)}>
            <span class="app-badge" style={{ background: swatch(a.target), color: swatchText(a.target) }}>{t.name.charAt(0)}</span>
            <div class="grow">
              <div class="row between">
                <span class="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.name} <span class="muted small">{categoryName(t.category)}</span></span>
                <span class="num">{dur(a.seconds)} <span class="muted small">{pct(a.seconds, total)}%</span>{delta !== null && Math.abs(delta) >= 10 && <span class={cls('small', trendTone(t.category, delta))}> {delta > 0 ? '▲' : '▼'}{Math.abs(delta)}%</span>}</span>
              </div>
              <Split parts={Object.entries(a.byDevice).map(([d, v]) => ({ key: d, value: v, color: deviceFill(d), label: deviceNames.value[d] ?? '' }))} />
              {(a.opens > 0 || a.reels > 0) && (
                <div class="muted small">{a.opens > 0 && `${a.opens} opens`}{a.opens > 0 && a.reels > 0 && ' · '}{a.reels > 0 && `${a.reels} reels`}</div>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function Notes({ items }: { items: Note[] }) {
  if (!items.length) return null;
  return (
    <Panel title="What stands out">
      {items.map((n, i) => (
        <div class="insight-note" key={i}>
          <span class={cls('figure', n.tone)}>{n.big}</span>
          <span class="muted">{n.text}</span>
        </div>
      ))}
    </Panel>
  );
}

/** Productive, neutral, distracting: the share of the time, in one bar and three figures. */
function Balance({ cats, total }: { cats: Record<string, number>; total: number }) {
  const b = byBucket(cats);
  return (
    <div>
      <div class="balance" role="img" aria-label={BUCKETS.map((x) => `${x.label} ${pct(b[x.id], total)}%`).join(', ')}>
        {BUCKETS.filter((x) => b[x.id] > 0).map((x) => (
          <div key={x.id} style={{ flex: b[x.id], background: x.color }}>{pct(b[x.id], total) >= 12 ? `${pct(b[x.id], total)}%` : ''}</div>
        ))}
      </div>
      <div class="balance-legend">
        {BUCKETS.map((x) => (
          <div key={x.id}>
            <b>{dur(b[x.id])}</b>
            <span><i style={{ background: x.color }} />{x.label} · {pct(b[x.id], total)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function MiniRows({ rows, total, format = dur }: { rows: { id: string; label: string; value: number; color: string }[]; total: number; format?: (v: number) => string }) {
  return (
    <div class="mini-rows">
      {rows.map((r) => (
        <div class="mini-row" key={r.id}>
          <i style={{ background: r.color }} />
          <span>{r.label}</span>
          <b>{format(r.value)} <span class="muted small">{pct(r.value, total)}%</span></b>
          <div class="bar"><div style={{ width: `${pct(r.value, total)}%`, background: r.color }} /></div>
        </div>
      ))}
    </div>
  );
}

/** Device × category, every crossing a tile you can open: on a phone this replaces the flow,
 *  whose labels and bands don't fit a narrow screen, and on a desktop it's the exact numbers. */
function ConnectGrid({ apps }: { apps: UsageRow[] }) {
  const pick = useContext(PickCtx);
  const [sel, setSel] = useState<{ c?: string; d?: string } | null>(null);
  const devTot: Record<string, number> = {}, catTot: Record<string, number> = {}, cell: Record<string, number> = {};
  for (const a of apps) {
    const c = targetInfo(a.target, a.name).category;
    for (const [d, v] of Object.entries(a.byDevice)) {
      if (v <= 0) continue;
      devTot[d] = (devTot[d] ?? 0) + v;
      catTot[c] = (catTot[c] ?? 0) + v;
      cell[c + '|' + d] = (cell[c + '|' + d] ?? 0) + v;
    }
  }
  const devs = Object.keys(devTot).sort((a, b) => devTot[b] - devTot[a]);
  const cats = Object.keys(catTot).sort((a, b) => catTot[b] - catTot[a]);
  const max = Math.max(1, ...Object.values(cell));
  const total = Object.values(devTot).reduce((s, v) => s + v, 0) || 1;
  // A phone column is ~60px: cut to 11 characters, "Google Pixel 8a" and "Samsung SM-X710" both
  // read as "Googl…"/"Sams…". The maker adds nothing the dot doesn't, so it goes, and the rest
  // wraps onto two lines (CSS) instead of being cut.
  const short = (n: string) => {
    const s = n.replace(/^(google|samsung|galaxy|oneplus|xiaomi|redmi|motorola|nothing|realme|oppo|vivo)\s+/i, '');
    return s.length > 20 ? s.slice(0, 19) + '…' : s;
  };
  const detail = useRef<HTMLDivElement>(null);
  // The apps for a tapped square open under the whole grid, which on a phone is a screen away
  // from a square in the top rows: the tap looked like it did nothing. Bring them into view.
  useEffect(() => {
    const el = detail.current;
    if (!sel || !el) return;
    const r = el.getBoundingClientRect();
    // Its top lands a little under mid-screen: the tapped square stays in sight above it, and the
    // floating tab bar can't cover it (block: 'nearest' parked it right behind the bar).
    if (r.top > innerHeight * 0.6 || r.bottom < 0) scrollBy({ top: r.top - innerHeight * 0.42, behavior: 'smooth' });
  }, [sel]);
  const rows = sel ? apps
    .filter((a) => (!sel.c || targetInfo(a.target, a.name).category === sel.c))
    .map((a) => ({ a, v: sel.d ? a.byDevice[sel.d] ?? 0 : Object.values(a.byDevice).reduce((s, x) => s + x, 0) }))
    .filter((x) => x.v > 0).sort((x, y) => y.v - x.v) : [];
  const selTotal = rows.reduce((s, x) => s + x.v, 0);
  const tap = (next: { c?: string; d?: string }) => {
    haptic('tick');
    setSel(sel && sel.c === next.c && sel.d === next.d ? null : next);
  };
  return (
    <div>
      <div class={cls('cgrid', devs.length >= 5 && 'dense')} style={{ '--cols': devs.length } as any}>
        <span />
        {devs.map((d) => (
          <button key={d} class={cls('cg-head', sel?.d === d && !sel.c && 'on')} title={deviceNames.value[d] ?? 'Device'} onClick={() => tap({ d })}>
            <i style={{ background: deviceFill(d) }} />
            <span>{short(deviceNames.value[d] ?? 'Device')}</span>
            <b>{dur(devTot[d])}</b>
          </button>
        ))}
        {cats.map((c) => (
          <Fragment key={c}>
            <button class={cls('cg-row', sel?.c === c && !sel.d && 'on')} style={{ '--c': catInk(c).color } as any} title={categoryName(c)} onClick={() => tap({ c })}>
              <span>{categoryName(c)}</span>
              <b>{dur(catTot[c])}</b>
            </button>
            {devs.map((d) => {
              const v = cell[c + '|' + d] ?? 0;
              const on = sel && (!sel.c || sel.c === c) && (!sel.d || sel.d === d);
              return (
                <button key={d} class={cls('cg-cell', v === 0 && 'zero', sel && !on && 'dim', sel?.c === c && sel?.d === d && 'on')}
                  style={{ '--c': catInk(c).color, '--k': v ? (0.14 + 0.72 * Math.sqrt(v / max)).toFixed(2) : 0 } as any}
                  disabled={v === 0} onClick={() => tap({ c, d })} aria-label={`${categoryName(c)} on ${deviceNames.value[d] ?? 'device'}: ${dur(v)}`}>
                  {v ? dur(v, true) : '–'}
                </button>
              );
            })}
          </Fragment>
        ))}
      </div>
      {sel && (
        <div class="flow-detail cg-detail" ref={detail} key={(sel.c ?? '') + (sel.d ?? '')}>
          <div>
            <h4>{sel.c && sel.d ? 'Category on this device' : sel.c ? 'Category' : 'Device'}</h4>
            <b style={{ fontSize: 17 }}>{[sel.c && categoryName(sel.c), sel.d && (deviceNames.value[sel.d] ?? 'Device')].filter(Boolean).join(' on ')}</b>
            <p class="muted small mt-s">{dur(selTotal)} · {pct(selTotal, total)}% of all screen time{sel.c && sel.d ? ` · ${pct(selTotal, catTot[sel.c])}% of this category` : ''}</p>
            <div class="row gap wrap mt-s">
              {sel.c && <Button small kind="ghost" onClick={() => pick('c:' + sel.c)}>Open category</Button>}
              {sel.d && <Button small kind="ghost" onClick={() => pick('d:' + sel.d)}>Open device</Button>}
            </div>
          </div>
          <div>
            <h4>Apps and sites</h4>
            <MiniRows total={selTotal} rows={rows.slice(0, 10).map(({ a, v }) => ({ id: a.target, label: targetInfo(a.target, a.name).name, value: v, color: swatch(a.target) }))} />
            {rows.length > 10 && <p class="muted small mt-s">and {rows.length - 10} more</p>}
          </div>
        </div>
      )}
    </div>
  );
}

function Connections({ apps, hours }: { apps: UsageRow[]; hours: Record<string, number[]> }) {
  const pick = useContext(PickCtx);
  const [sel, setSel] = useState<string | null>(null);
  // The flow is for computers: on a phone (the Android app, or any narrow screen) its labels
  // and bands don't fit, so phones get the grid alone.
  const wide = innerWidth >= 640 && bridge.kind !== 'android';
  const [view, setView] = useState<'flow' | 'grid'>(wide ? 'flow' : 'grid');
  // Device, category, app: the time-of-day column read as noise, and the day charts say when.
  const model = useMemo(() => flowModel(apps, hours, false, wide ? 16 : 11), [apps, hours, wide]);
  if (!apps.length) return null;
  const heads = model.columns.length === 4 ? ['When', 'Device', 'Category', 'App or site'] : ['Device', 'Category', 'App or site'];
  const nodes = model.columns.flat();
  const node = sel ? nodes.find((n) => n.id === sel) : null;
  const lit = through(model.paths, sel);
  const selTotal = sel ? lit[sel] ?? 0 : 0;
  const colOf = (id: string) => model.columns.findIndex((c) => c.some((n) => n.id === id));
  const kindName: Record<string, string> = { t: 'Part of the day', d: 'Device', c: 'Category', a: 'App or site', r: 'Apps & sites' };
  return (
    <Panel title="How it connects" action={wide ? <Seg options={[{ value: 'flow', label: 'Flow' }, { value: 'grid', label: 'Grid' }]} value={view} onChange={(v) => { setView(v); setSel(null); }} /> : <span class="muted small">Tap a square for its apps</span>}>
      {view === 'grid' || !wide ? <ConnectGrid apps={apps} /> : <>
      <p class="muted small" style={{ marginTop: -6, marginBottom: 8 }}>{sel ? <button class="link small" onClick={() => setSel(null)}>Clear the selection</button> : 'Click a device, category or app to trace it.'}</p>
      <Flow columns={model.columns} paths={model.paths} format={(v) => dur(v)} heads={heads} selected={sel} onSelect={setSel} />
      {node && sel && (
        <div class="flow-detail" key={sel}>
          <div>
            <h4>{kindName[sel[0]]}</h4>
            <div class="row gap" style={{ alignItems: 'baseline' }}>
              <i class="dot" style={{ background: node.ink.color }} />
              <b style={{ fontSize: 17 }}>{node.label}</b>
              <span class="muted">{dur(selTotal)}</span>
            </div>
            {sel.startsWith('r:') ? (
              <>
                <p class="muted small mt-s">Smaller {categoryName(sel.slice(2)).toLowerCase()} apps and sites, folded together so the chart stays readable.</p>
                <MiniRows total={selTotal} rows={model.restCount[sel.slice(2)].map((t) => apps.find((a) => a.target === t)!).sort((a, b) => b.seconds - a.seconds).slice(0, 10).map((a) => ({ id: a.target, label: targetInfo(a.target, a.name).name, value: a.seconds, color: swatch(a.target) }))} />
              </>
            ) : (
              <>
                {sel.startsWith('t:') && <p class="muted small mt-s">Time of day comes from each device's hourly totals, shared across its apps.</p>}
                <Button small kind="ghost" class="mt-s" icon="chevR" onClick={() => pick(sel)}>Open details</Button>
              </>
            )}
          </div>
          <div class="stack" style={{ gap: 12 }}>
            {model.columns.map((col, ci) => {
              if (ci === colOf(sel)) return null;
              const rows = col.filter((n) => (lit[n.id] ?? 0) > 0).map((n) => ({ id: n.id, label: n.label, value: lit[n.id], color: n.ink.color })).sort((a, b) => b.value - a.value).slice(0, 6);
              if (!rows.length) return null;
              return (
                <div key={ci}>
                  <h4>{heads[ci]}</h4>
                  <MiniRows rows={rows} total={selTotal} />
                </div>
              );
            })}
          </div>
        </div>
      )}
      </>}
    </Panel>
  );
}

function WhereTimeGoes({ apps }: { apps: UsageRow[] }) {
  const pick = useContext(PickCtx);
  if (!apps.length) return null;
  const cats = appCats(apps);
  const total = apps.reduce((s, a) => s + a.seconds, 0);
  return (
    <>
      <Panel title="Where the time goes" action={<span class="muted small">Tap a slice or a row</span>}>
        <Balance cats={cats} total={total} />
        <div class="hr" />
        <Wheel groups={wheelGroups(apps)} format={(v) => dur(v)} onPick={pick} />
      </Panel>
      <Panel title="Everything at once" action={<span class="muted small">Area is time</span>}>
        <Treemap items={treemapItems(apps)} format={(v) => dur(v)} onPick={pick} />
      </Panel>
    </>
  );
}

// ---- Drill-down ----------------------------------------------------------------------------------

type TargetData = { target: string; name: string; days: { date: string; seconds: number; opens: number; reels: number; byDevice: Record<string, number> }[]; byDevice: Record<string, number>; seconds: number; opens: number; reels: number; limit: number | null };

const isSite = (target: string) => target.startsWith('web:') || !!catalog.value.targets.find((t) => t.id === target)?.domains.length;

function Drill({ id, apps, hours, days, onClose }: { id: string; apps: UsageRow[]; hours: Record<string, number[]>; days: number; onClose: () => void }) {
  const [stack, setStack] = useState<string[]>([id]);
  useEffect(() => setStack([id]), [id]);
  const cur = stack[stack.length - 1];
  const open = (x: string) => setStack([...stack, x]);
  const [kind, key] = [cur.slice(0, 1), cur.slice(2)];
  const total = apps.reduce((s, a) => s + a.seconds, 0) || 1;
  const list = (rows: { id: string; label: string; sub: string; value: number; color: string }[]) => (
    <div class="drill-list">
      {rows.map((r, i) => (
        <button key={r.id} class="drill-row" style={{ animationDelay: `${i * 0.02}s` }} onClick={() => open(r.id)}>
          <i style={{ background: r.color }} />
          <span class="grow"><b>{r.label}</b><span class="muted small block">{r.sub}</span></span>
          <span class="num">{dur(r.value)}</span>
          <Icon name="chevR" size={16} />
        </button>
      ))}
    </div>
  );
  const appRow = (a: UsageRow, value = a.seconds) => {
    const t = targetInfo(a.target, a.name);
    return { id: 'a:' + a.target, label: t.name, sub: categoryName(t.category), value, color: swatch(a.target) };
  };
  let title = '';
  let body: any = null;
  if (kind === 'c') {
    title = categoryName(key);
    const xs = apps.filter((a) => targetInfo(a.target, a.name).category === key).sort((a, b) => b.seconds - a.seconds);
    const sum = xs.reduce((s, a) => s + a.seconds, 0);
    body = <><div class="drill-hero" style={{ '--c': catInk(key).color } as any}><span class="big-figure">{dur(sum)}</span><span class="muted">{pct(sum, total)}% of all screen time · {plural(xs.length, 'app')}</span></div>{list(xs.map((a) => appRow(a)))}</>;
  } else if (kind === 'd') {
    title = deviceNames.value[key] ?? 'Device';
    const xs = apps.filter((a) => a.byDevice[key]).sort((a, b) => (b.byDevice[key] ?? 0) - (a.byDevice[key] ?? 0));
    const sum = xs.reduce((s, a) => s + (a.byDevice[key] ?? 0), 0);
    const cats = appCats(xs.map((a) => ({ ...a, seconds: a.byDevice[key] ?? 0 })));
    body = <><div class="drill-hero" style={{ '--c': deviceInk(key).color } as any}><span class="big-figure">{dur(sum)}</span><span class="muted">on this device · {pct(sum, total)}% of the total</span></div><Balance cats={cats} total={sum} />{list(xs.slice(0, 20).map((a) => appRow(a, a.byDevice[key] ?? 0)))}</>;
  } else if (kind === 't') {
    const b = PARTS.find((x) => x.id === key)!;
    title = b.label;
    const bars = Array.from({ length: b.to - b.from }, (_, i) => Object.entries(hours).map(([dev, hrs]) => [dev, hrs[b.from + i] || 0, deviceFill(dev)] as [string, number, string]));
    const sum = bars.flat().reduce((s, x) => s + x[1], 0);
    body = <><div class="drill-hero" style={{ '--c': b.color } as any}><span class="big-figure">{dur(sum)}</span><span class="muted">between {hourName(b.from)} and {hourName(b.to % 24)}</span></div>
      <Bars bars={bars} labels={bars.map((_, i) => hourShort(b.from + i))} height={120} format={(v) => dur(v)} />
      <Legend items={Object.keys(hours).map((d) => ({ color: deviceFill(d), label: deviceNames.value[d] ?? 'Device' }))} /></>;
  } else if (kind === 'r') {
    title = `Smaller ${categoryName(key).toLowerCase()}`;
    const shown = new Set([...apps].sort((a, b) => b.seconds - a.seconds).slice(0, innerWidth >= 640 ? 16 : 11).map((a) => a.target));
    body = list(apps.filter((a) => !shown.has(a.target) && targetInfo(a.target, a.name).category === key).sort((a, b) => b.seconds - a.seconds).map((a) => appRow(a)));
  } else {
    const row = apps.find((a) => a.target === key);
    title = targetInfo(key, row?.name).name;
    body = <AppDetail target={key} name={row?.name ?? ''} days={days} apps={apps} onOpen={open} />;
  }
  return (
    <Sheet open onClose={onClose} title={title}>
      {stack.length > 1 && <button class="link small drill-back" onClick={() => setStack(stack.slice(0, -1))}>← Back</button>}
      <div class="drill" key={cur}>{body}</div>
    </Sheet>
  );
}

function AppDetail({ target, name, days, apps, onOpen }: { target: string; name: string; days: number; apps: UsageRow[]; onOpen: (id: string) => void }) {
  const [d, setD] = useState<TargetData | null>(null);
  const span = Math.max(7, days);
  useEffect(() => {
    let live = true;
    setD(null);
    api('GET', `/target?target=${encodeURIComponent(target)}&days=${span}`).then((x) => live && setD(x)).catch(() => {});
    return () => { live = false; };
  }, [target, span]);
  const t = targetInfo(target, name);
  const color = catInk(t.category).color;
  if (!d) return <div class="loading" style={{ height: 180 }} />;
  const active = d.days.filter((x) => x.seconds > 0).length || 1;
  const best = [...d.days].sort((a, b) => b.seconds - a.seconds)[0];
  const devs = Object.entries(d.byDevice).sort((a, b) => b[1] - a[1]);
  const computers = new Set((state.value?.devices ?? []).filter((x) => x.platform !== 'android').map((x) => String(x.id)));
  const browser = t.category === 'browsing' || catalog.value.browsers.some((b) => target.toLowerCase().includes(b));
  const sites = browser
    ? apps.filter((a) => a.target !== target && isSite(a.target)).map((a) => ({ a, v: Object.entries(a.byDevice).reduce((s, [dev, v]) => s + (computers.has(dev) ? v : 0), 0) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 12)
    : [];
  return (
    <>
      <div class="drill-hero" style={{ '--c': color } as any}>
        <span class="app-badge big" style={{ background: color, color: catInk(t.category).text }}>{t.name.charAt(0)}</span>
        <div>
          <span class="big-figure">{dur(d.seconds)}</span>
          <span class="muted block">last {span} days · {categoryName(t.category)}{d.limit !== null ? ` · limit ${d.limit} min a day` : ''}</span>
        </div>
      </div>
      <div class="drill-kpis">
        <div><b>{dur(d.seconds / active)}</b><span>a day, on days used</span></div>
        <div><b>{d.opens}</b><span>opens</span></div>
        {d.reels > 0 && <div><b>{d.reels}</b><span>reels</span></div>}
        {best?.seconds > 0 && <div><b>{dateLabel(best.date)}</b><span>heaviest day, {dur(best.seconds)}</span></div>}
      </div>
      <Trend points={d.days.map((x) => x.seconds)} labels={d.days.map((x, i) => (span <= 7 ? dateLabel(x.date).split(' ')[0] : i % 5 === 0 ? String(Number(x.date.slice(8))) : ''))} titles={d.days.map((x) => dateLabel(x.date, 'long'))} breakdown={d.days.map((x) => Object.entries(x.byDevice).map(([dev, v]) => ({ key: dev, value: v, color: deviceFill(dev), name: deviceNames.value[dev] ?? 'Device' })))} height={150} format={(v) => dur(v, true)} goal={d.limit ? d.limit * 60 : undefined} color={color} />
      {devs.length > 0 && <Legend items={devs.map(([id, v]) => ({ color: deviceFill(id), label: <>{deviceNames.value[id] ?? 'Removed device'} <b>{dur(v)}</b></> }))} />}
      {browser && (
        <p class="muted small">This is browser time Canopy couldn't put a name on: new tabs, settings, a browser without the extension, or the extension switched off. Named sites are listed on their own.</p>
      )}
      {sites.length > 0 && (
        <>
          <div class="sub-head">Sites in your browsers</div>
          <div class="drill-list">
            {sites.map(({ a, v }, i) => (
              <button key={a.target} class="drill-row" style={{ animationDelay: `${i * 0.02}s` }} onClick={() => onOpen('a:' + a.target)}>
                <i style={{ background: swatch(a.target) }} />
                <span class="grow"><b>{targetInfo(a.target, a.name).name}</b><span class="muted small block">{categoryName(targetInfo(a.target, a.name).category)}</span></span>
                <span class="num">{dur(v)}</span>
                <Icon name="chevR" size={16} />
              </button>
            ))}
          </div>
        </>
      )}
      <p class="muted small">Canopy records time, opens and reels per app and site. It never records which videos, posts or pages you looked at.</p>
      {d.limit === null && (
        <Button small kind="ghost" icon="limits" onClick={() => { location.hash = 'limits'; }}>Set a limit</Button>
      )}
    </>
  );
}

// ---- Day ---------------------------------------------------------------------------------------

function DayView({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const [data, setData] = useState<{ day: DaySummary; sessions: SessionRow[] } | null>(null);
  const today = state.value!.enforce.date;
  useEffect(() => {
    setData(null);
    return apiCached<any>(`/day?date=${date}`, (d) => setData({ ...d, day: { ...d.day, apps: mergeRows(d.day.apps) } }));
  }, [date, date === today ? state.value : null]);

  const d = data?.day;
  const [pick, setPick] = useState<string | null>(null);
  const devices = d ? Object.entries(d.byDevice).sort((a, b) => b[1] - a[1]) : [];
  const hourSplit: ColSeg[][] = d ? Array.from({ length: 24 }, (_, h) => Object.entries(d.hours).map(([dev, hrs]) => ({ key: dev, value: hrs[h] || 0, color: deviceFill(dev), name: deviceNames.value[dev] ?? 'Device' }))) : [];
  const cats = d ? appCats(d.apps) : {};
  const buckets = byBucket(cats);
  const nowH = date === today ? new Date().getHours() : undefined;
  const sessions = data?.sessions ?? [];
  const hours = d ? sumHours(d.hours) : [];
  const first = hours.findIndex((v) => v > 0), last = 23 - [...hours].reverse().findIndex((v) => v > 0);

  return (
    <PickCtx.Provider value={setPick}>
      {pick && d && <Drill id={pick} apps={d.apps} hours={d.hours} days={7} onClose={() => setPick(null)} />}
      <div class="ins-toolbar">
        <div class="date-nav">
          <button class="icon-btn subtle" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day"><Icon name="chevL" size={18} /></button>
          <strong>{date === today ? 'Today' : dateLabel(date, 'long')}</strong>
          <button class="icon-btn subtle" disabled={date >= today} onClick={() => setDate(addDays(date, 1))} aria-label="Next day"><Icon name="chevR" size={18} /></button>
        </div>
        {date !== today && <button class="link small" onClick={() => setDate(today)}>Back to today</button>}
      </div>
      {!d ? <div class="loading" /> : (
        <>
          <div class="kpis" style={{ '--n': 5 } as any}>
            <Stat label="Screen time"><Count value={d.seconds} format={(v) => dur(v)} /></Stat>
            <Stat label="Distracting" sub={`${pct(buckets.distracting, d.seconds)}% of it`}><Count value={buckets.distracting} format={(v) => dur(v)} /></Stat>
            <Stat label="Focus" sub={state.value!.rules.dailyFocusGoal ? `goal ${state.value!.rules.dailyFocusGoal} min` : undefined}><Count value={d.focusMin * 60} format={(v) => dur(v)} /></Stat>
            <Stat label="Reels" sub={d.reelLimit !== null ? `limit ${d.reelLimit}` : undefined}><Count value={d.reels} /></Stat>
            <Stat label="Pickups"><Count value={d.pickups} /></Stat>
          </div>
          <Panel title="Hour by hour" action={<span class="muted small">{first >= 0 ? `First use ${hourName(first)} · last ${hourName(last)}` : 'No hourly data'}</span>}>
            <Trend points={hours} labels={hours.map((_, h) => (h % 3 === 0 ? hourShort(h) : ''))} titles={hours.map((_, h) => `${hourName(h)} – ${hourName((h + 1) % 24)}`)} breakdown={hourSplit} height={200} format={(v) => dur(v, true)} highlight={nowH} bands={PARTS.map((p) => ({ from: p.from, to: p.to, label: p.label }))} />
            {sessions.length > 0 && (
              <div class="chart" style={{ height: 16, marginTop: 6, position: 'relative' }} aria-label="Focus sessions">
                {sessions.map((x) => {
                  const st = new Date(x.started);
                  const from = (st.getHours() + st.getMinutes() / 60) / 24;
                  const len = (x.minutes / 60) / 24;
                  return <span key={x.id} title={`${x.label || 'Focus'} · ${x.minutes} min`} style={{ position: 'absolute', left: `${from * 100}%`, width: `${Math.max(0.8, len * 100)}%`, top: 4, height: 8, borderRadius: 99, background: x.status === 'completed' ? 'var(--good)' : 'var(--text-3)' }} />;
                })}
              </div>
            )}
            <div class="row between mt-s wrap" style={{ gap: 8 }}>
              <Legend items={devices.map(([id, v]) => ({ color: deviceFill(id), label: <>{deviceNames.value[id] ?? 'Removed device'} <b>{dur(v)}</b></> }))} />
              {sessions.length > 0 && <Legend items={[{ color: 'var(--good)', label: 'Focus sessions' }]} />}
            </div>
          </Panel>
          <Notes items={dayNotes(d.apps, d.seconds, hours, d.byDevice)} />
          <WhereTimeGoes apps={d.apps} />
          <Connections apps={d.apps} hours={d.hours} />
          <div class="grid-2">
            <Panel title="Apps & sites"><AppTable apps={d.apps} total={d.seconds} /></Panel>
            <Panel title="Trees planted">
              {sessions.length === 0 ? <p class="muted">None this day. <button class="link" onClick={() => go('focus')}>Plant one</button></p> : (
                <div class="session-list">
                  {sessions.map((x) => (
                    <div class="session" key={x.id}>
                      <Tree seed={x.seed} species={x.species} minutes={x.minutes} withered={x.status === 'abandoned'} size={44} />
                      <div class="grow">
                        <div>{x.label || (x.mode === 'pomodoro' ? 'Pomodoro' : 'Deep focus')}</div>
                        <div class="muted small">{new Date(x.started).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · {x.status === 'abandoned' ? `withered (${x.reason})` : `${x.minutes} min`}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>
        </>
      )}
    </PickCtx.Provider>
  );
}

// ---- Week / month ------------------------------------------------------------------------------

const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const weekday = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return (new Date(y, m - 1, d).getDay() + 6) % 7;
};

function PeriodView({ days, onPickDay }: { days: number; onPickDay: (d: string) => void }) {
  const [data, setData] = useState<{ days: DaySummary[]; apps: UsageRow[] } | null>(null);
  const [long, setLong] = useState<DaySummary[] | null>(null);
  const [trees, setTrees] = useState<SessionRow[]>([]);
  const [pick, setPick] = useState<string | null>(null);
  const [stackBy, setStackBy] = useState<'category' | 'device'>('category');
  const span = days === 7 ? 35 : 90;
  useEffect(() => {
    setData(null);
    const a = apiCached<any>(`/history?days=${days}`, (d) => setData({ ...d, apps: mergeRows(d.apps) }));
    const b = apiCached<any>(`/history?days=${span}`, (d) => setLong(d.days));
    const c = apiCached<any>(`/grove?days=${days}`, (d) => setTrees(d.sessions));
    return () => { a(); b(); c(); };
  }, [days]);
  const devHours = useMemo(() => (data ? sumDeviceHours(data.days) : {}), [data]);
  if (!data) return <div class="loading" />;
  const list = data.days;
  const total = list.reduce((s, d) => s + d.seconds, 0);
  const tracked = list.filter((d) => d.seconds > 0).length || 1;
  const reels = list.reduce((s, d) => s + d.reels, 0);
  const focus = list.reduce((s, d) => s + d.focusMin, 0);
  // Earlier periods, newest first: the same number of days, back to back.
  const periods: DaySummary[][] = [];
  if (long) for (let k = 0; (k + 1) * days <= long.length; k++) periods.push(long.slice(long.length - (k + 1) * days, long.length - k * days));
  const prev = periods[1];
  const prevTotal = prev?.reduce((s, x) => s + x.seconds, 0) ?? 0;
  const prevFull = !!prev && prev.filter((d) => d.seconds > 0).length >= days / 2;
  const change = prevFull && prevTotal ? Math.round(((total - prevTotal) / prevTotal) * 100) : null;
  const label = (d: DaySummary, i: number) => (days === 7 ? WD[weekday(d.date)] : i % 5 === 0 || i === list.length - 1 ? String(Number(d.date.slice(8))) : '');
  const cats: Record<string, number> = {};
  for (const d of list) for (const [c, v] of Object.entries(byCategory(d.targets))) cats[c] = (cats[c] ?? 0) + v;
  const catsShown = Object.entries(cats).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  const buckets = byBucket(cats);
  const prevCats: Record<string, number> = {};
  for (const d of prev ?? []) for (const [c, v] of Object.entries(byCategory(d.targets))) prevCats[c] = (prevCats[c] ?? 0) + v;
  const prevBuckets = byBucket(prevCats);
  const prevApps: Record<string, number> = {};
  for (const d of prev ?? []) for (const [t, v] of Object.entries(d.targets ?? {})) prevApps[t] = (prevApps[t] ?? 0) + v;

  const devIds = Object.keys(devHours);
  // Each day's tooltip breaks the total down by category or by device.
  const daySplit: ColSeg[][] = list.map((d) => stackBy === 'category'
    ? catsShown.map((c) => ({ key: c, value: byCategory(d.targets)[c] ?? 0, color: catInk(c).color, name: categoryName(c) }))
    : devIds.map((dev) => ({ key: dev, value: d.byDevice[dev] ?? 0, color: deviceFill(dev), name: deviceNames.value[dev] ?? 'Device' })));

  // Rhythm: an average day by hour, and an average by weekday.
  const hourAvg: Record<string, number[]> = {};
  for (const [dev, hrs] of Object.entries(devHours)) hourAvg[dev] = hrs.map((v) => v / tracked);
  const hourTot = sumHours(hourAvg);
  const typicalSplit: ColSeg[][] = Array.from({ length: 24 }, (_, h) => Object.entries(hourAvg).map(([dev, hrs]) => ({ key: dev, value: hrs[h], color: deviceFill(dev), name: deviceNames.value[dev] ?? 'Device' })));
  const wdSum = Array(7).fill(0), wdN = Array(7).fill(0);
  for (const d of list) if (d.seconds > 0) { wdSum[weekday(d.date)] += d.seconds; wdN[weekday(d.date)]++; }
  const wdAvg = wdSum.map((v, i) => (wdN[i] ? v / wdN[i] : 0));

  const peak = hourTot.indexOf(Math.max(...hourTot));
  const active = hourTot.map((v, h) => [v, h]).filter(([v]) => v > Math.max(120, hourTot[peak] * 0.2));
  const weekend = (wdAvg[5] + wdAvg[6]) / 2, weekdays = wdAvg.slice(0, 5).reduce((s, v) => s + v, 0) / 5;
  const night = hourTot.slice(23).concat(hourTot.slice(0, 5)).reduce((s, v) => s + v, 0);

  const notes: Note[] = [];
  if (change !== null) notes.push({ big: `${change > 0 ? '+' : ''}${change}%`, text: `screen time compared with the ${days === 7 ? 'week' : 'month'} before (${dur(prevTotal / days)} a day then, ${dur(total / days)} now).`, tone: change > 0 ? 'bad' : 'good' });
  if (prevFull && total) {
    const nowD = pct(buckets.distracting, total), thenD = pct(prevBuckets.distracting, prevTotal);
    notes.push({ big: `${nowD}%`, text: `of it was distracting, ${nowD > thenD ? 'up' : nowD < thenD ? 'down' : 'flat'} from ${thenD}% before.`, tone: nowD > thenD ? 'bad' : 'good' });
  }
  const curApps: Record<string, number> = {};
  for (const d of list) for (const [t, v] of Object.entries(d.targets ?? {})) curApps[t] = (curApps[t] ?? 0) + v;
  const deltas = Object.keys({ ...curApps, ...prevApps }).map((t) => ({ t, d: (curApps[t] ?? 0) - (prevApps[t] ?? 0) })).sort((a, b) => b.d - a.d);
  if (prevFull && deltas[0]?.d > 600) notes.push({ big: `+${dur(deltas[0].d)}`, text: `more on ${targetInfo(deltas[0].t).name} than the ${days === 7 ? 'week' : 'month'} before: the biggest rise.`, tone: trendTone(targetInfo(deltas[0].t).category, 1) as Note['tone'] });
  const drop = deltas[deltas.length - 1];
  if (prevFull && drop && drop.d < -600) notes.push({ big: `−${dur(-drop.d)}`, text: `less on ${targetInfo(drop.t).name}: the biggest drop.`, tone: trendTone(targetInfo(drop.t).category, -1) as Note['tone'] });
  const bestFocus = [...list].sort((a, b) => b.focusMin - a.focusMin)[0];
  if (bestFocus?.focusMin) notes.push({ big: dur(bestFocus.focusMin * 60), text: `of focus on ${dateLabel(bestFocus.date, 'long')}, the best day.` });
  if (hourTot[peak] > 0) notes.push({ big: hourName(peak), text: `is the heaviest hour on an average day.` });
  const grown = trees.filter((t) => t.status === 'completed');
  const wk = weekOf(Date.now());
  const week = trees.filter((t) => weekOf(t.started) === wk);
  const weekGrown = week.filter((t) => t.status === 'completed').length;
  const resultClass: Record<string, string> = { clean: 'clean', frozen: 'frozen', broken: 'broken', free: 'free', nodata: '' };
  // A period with under half its days recorded (before Canopy was installed) isn't a fair
  // comparison: it read as +213% against a week that was mostly missing.
  const weekRows = periods.slice(0, days === 7 ? 5 : 3)
    .map((p, k) => ({ k, total: p.reduce((s, d) => s + d.seconds, 0), from: p[0]?.date, to: p[p.length - 1]?.date, full: p.filter((d) => d.seconds > 0).length >= days / 2 }))
    .filter((r, i) => i === 0 || r.full);
  const weekMax = Math.max(1, ...weekRows.map((r) => r.total));

  return (
    <PickCtx.Provider value={setPick}>
      {pick && <Drill id={pick} apps={data.apps} hours={devHours} days={days} onClose={() => setPick(null)} />}
      <div class="kpis" style={{ '--n': 5 } as any}>
        <Stat label="Daily average" sub={change !== null ? <span class={cls(change > 0 ? 'bad' : 'good')}>{change > 0 ? '▲' : '▼'} {Math.abs(change)}% vs before</span> : undefined}><Count value={total / tracked} format={(v) => dur(v)} /></Stat>
        <Stat label="Total"><Count value={total} format={(v) => dur(v)} /></Stat>
        <Stat label="Distracting" sub={`${pct(buckets.distracting, total)}% of the time`}><Count value={buckets.distracting} format={(v) => dur(v)} /></Stat>
        <Stat label="Focused" sub={plural(grown.length, 'tree')}><Count value={focus * 60} format={(v) => dur(v)} /></Stat>
        <Stat label="Reels" sub={`${Math.round(reels / tracked)} a day`}><Count value={reels} /></Stat>
      </div>
      <Panel title="Screen time" action={<Seg options={[{ value: 'category', label: 'By category' }, { value: 'device', label: 'By device' }]} value={stackBy} onChange={setStackBy} />}>
        <Trend points={list.map((d) => d.seconds)} prev={prevFull ? prev!.map((d) => d.seconds) : undefined} labels={list.map(label)} titles={list.map((d) => dateLabel(d.date, 'long'))} breakdown={daySplit} format={(v) => dur(v, true)} onPick={(i) => onPickDay(list[i].date)} avg={total / tracked} highlight={list.length - 1} height={220} prevLabel={days === 7 ? 'last week' : 'before'} />
        <div class="row between mt-s wrap" style={{ gap: 8 }}>
          <Legend items={stackBy === 'category' ? catsShown.slice(0, 8).map((c) => ({ color: catInk(c).color, label: <>{categoryName(c)} <b>{dur(cats[c])}</b></> })) : devIds.map((dev) => ({ color: deviceFill(dev), label: deviceNames.value[dev] ?? 'Device' }))} />
          {prevFull && <span class="muted small">Dashed: {days === 7 ? 'the week before' : 'the 30 days before'} · hover or tap a day for its breakdown</span>}
        </div>
        {weekRows.length > 1 && (
          <>
            <div class="sub-head">{days === 7 ? 'This week against the four before' : 'These 30 days against the 60 before'}</div>
            <div class="week-compare">
              {weekRows.map((r) => {
                const next = weekRows[weekRows.indexOf(r) + 1];
                const d = next && next.total ? Math.round(((r.total - next.total) / next.total) * 100) : null;
                return (
                  <div class={cls('wc-row', r.k === 0 && 'now')} key={r.k}>
                    <span>{r.k === 0 ? (days === 7 ? 'This week' : 'Last 30 days') : r.from ? `${dateLabel(r.from).split(' ')[1]} ${new Date(r.from + 'T12:00').toLocaleDateString([], { month: 'short' })}` : ''}</span>
                    <div class="wc-bar"><div style={{ width: `${(r.total / weekMax) * 100}%`, animationDelay: `${r.k * 0.06}s` }} /></div>
                    <span>{dur(r.total / days)}<span class="muted">/d</span></span>
                    <span class={cls(d !== null && (d > 0 ? 'bad' : 'good'))}>{d === null ? '' : `${d > 0 ? '+' : ''}${d}%`}</span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </Panel>
      <Notes items={notes} />
      <WhereTimeGoes apps={data.apps} />
      <Connections apps={data.apps} hours={devHours} />
      <Panel title="Your rhythm" action={<span class="muted small">An average day over these {days} days</span>}>
        <div class="rhythm">
          <div>
            <div class="sub-head" style={{ marginTop: 0 }}>Hour by hour</div>
            <Trend points={hourTot} labels={hourTot.map((_, h) => (h % 3 === 0 ? hourShort(h) : ''))} titles={hourTot.map((_, h) => `${hourName(h)} – ${hourName((h + 1) % 24)}, on average`)} breakdown={typicalSplit} height={180} format={(v) => dur(v, true)} highlight={peak} bands={PARTS.map((p) => ({ from: p.from, to: p.to, label: p.label }))} />
          </div>
          <div>
            <div class="sub-head" style={{ marginTop: 0 }}>Day of the week</div>
            <Bars bars={wdAvg.map((v, i) => [['v', v, i >= 5 ? '#F4B183' : '#7FB2F0']] as [string, number, string][])} labels={WD} height={150} format={(v) => dur(v)} />
          </div>
        </div>
        <div class="rhythm-facts">
          {hourTot[peak] > 0 && <span>Busiest hour <b>{hourName(peak)}</b> ({dur(hourTot[peak])})</span>}
          {active.length > 0 && <span>Usually on from <b>{hourName(active[0][1])}</b> to <b>{hourName((active[active.length - 1][1] + 1) % 24)}</b></span>}
          <span>Weekends <b>{dur(weekend)}</b> a day, weekdays <b>{dur(weekdays)}</b></span>
          {night > 600 && <span class="bad">After 11 PM: <b>{dur(night)}</b> a night</span>}
        </div>
      </Panel>
      <div class="grid-2">
        <Panel title="Focus grove" action={<button class="link small" onClick={() => go('grove')}>Grove</button>}>
          {/* The Grove's own forest for this week, so both screens show the same trees in the
              same places. The bars below still cover the whole period. */}
          <div class="forest" style={{ border: 0 }}>
            <GroveScene sessions={week} week={wk} onPick={() => go('grove')} />
          </div>
          <p class="muted small mt-s">This week: {weekGrown} {weekGrown === 1 ? 'tree' : 'trees'}, {tierOf(weekGrown).name.toLowerCase()}.</p>
          <div class="mt-s">
            <Bars bars={list.map((d) => [['f', d.focusMin, 'var(--good)']] as [string, number, string][])} labels={list.map(label)} height={90} onPick={(i) => onPickDay(list[i].date)} format={(v) => `${v} min`} goal={state.value!.rules.dailyFocusGoal || undefined} />
          </div>
        </Panel>
        {/* An empty chart is a screen of scrolling on a phone for nothing: no reels and no limit
            this period, no panel. */}
        {(list.some((d) => d.reels > 0) || state.value!.enforce.reels.base != null) && <Panel title="Reels per day">
          <Bars bars={list.map((d) => [['r', d.reels, d.reelLimit !== null && d.reels > d.reelLimit ? 'var(--bad)' : 'var(--ember)']] as [string, number, string][])} labels={list.map(label)} height={160} onPick={(i) => onPickDay(list[i].date)} format={(v) => `${v} reels`} goal={state.value!.enforce.reels.base ?? undefined} />
        </Panel>}
      </div>
      <div class="grid-2">
        <Panel title="Top apps & sites" action={prevFull ? <span class="muted small">▲▼ vs the {days === 7 ? 'week' : 'month'} before</span> : undefined}><AppTable apps={data.apps.slice(0, 14)} total={total} before={prevFull ? prevApps : undefined} /></Panel>
        <Panel title="Streak days">
          <div class="cal">
            {list.map((d, i) => (
              <button key={d.date} class={cls('cal-day', resultClass[d.result])} style={{ animationDelay: `${i * 0.01}s` }} onClick={() => onPickDay(d.date)} title={`${d.date}: ${d.result || 'today'}`}>
                {Number(d.date.slice(8))}
              </button>
            ))}
          </div>
          <Legend items={[{ color: 'var(--good)', label: 'Clean' }, { color: 'var(--steel)', label: 'Freeze used' }, { color: 'var(--ember)', label: 'Over a limit or missed goal' }]} />
        </Panel>
      </div>
    </PickCtx.Provider>
  );
}
