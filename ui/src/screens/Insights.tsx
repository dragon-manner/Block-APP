import { createContext } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import { api, catalog, deviceNames, state } from '../api';
import { go } from '../nav';
import { Bars, Button, Chips, Count, Empty, Icon, Legend, PageHead, Panel, Sheet, Split } from '../components/ui';
import { Flow, Heatmap, Stat, Treemap, Trend, Wheel, type FlowLink, type FlowNode, type WheelGroup } from '../components/charts';
import { Forest } from '../components/Forest';
import { Tree } from '../components/Tree';
import { addDays, catInk, categoryName, cls, dateLabel, deviceFill, deviceInk, distractingCategories, dur, plural, swatch, swatchText, targetInfo } from '../lib';
import type { DaySummary, SessionRow, UsageRow } from '../types';

type Range = 'day' | 'week' | 'month';

export function Insights() {
  const [range, setRange] = useState<Range>('week');
  const [date, setDate] = useState(state.value!.enforce.date);
  return (
    <div class="page">
      <PageHead title="Insights" sub="Every device in one picture: where the time goes, how it connects, and what's growing." right={<Chips options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} value={range} onChange={setRange} />} />
      {range === 'day' ? <DayView date={date} setDate={setDate} /> : <PeriodView key={range} days={range === 'week' ? 7 : 30} onPickDay={(d) => { setDate(d); setRange('day'); }} />}
    </div>
  );
}

// ---- Shaping the data ----------------------------------------------------------------------------

function wheelGroups(apps: UsageRow[]): WheelGroup[] {
  const by = new Map<string, WheelGroup>();
  for (const a of apps) {
    const t = targetInfo(a.target, a.name);
    const g = by.get(t.category) ?? { id: t.category, label: categoryName(t.category), value: 0, ink: catInk(t.category), items: [] };
    g.value += a.seconds;
    g.items.push({ id: a.target, label: t.name, value: a.seconds });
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

const BUCKETS = [
  { id: 'night', label: 'Night', from: 0, to: 6, color: '#818CF8' },
  { id: 'morning', label: 'Morning', from: 6, to: 12, color: '#FBBF24' },
  { id: 'afternoon', label: 'Afternoon', from: 12, to: 18, color: '#2DD4BF' },
  { id: 'evening', label: 'Evening', from: 18, to: 24, color: '#F472B6' },
];

/** When → device → category → app. Hour buckets only exist per device, so the time column is
 *  scaled to each device's app total: the hours say when, the apps say how much. */
function flowData(apps: UsageRow[], hours: Record<string, number[]>): { columns: FlowNode[][]; links: FlowLink[] } {
  const devs = new Map<string, number>();
  const cats = new Map<string, number>();
  for (const a of apps) {
    const c = targetInfo(a.target, a.name).category;
    cats.set(c, (cats.get(c) ?? 0) + a.seconds);
    for (const [d, v] of Object.entries(a.byDevice)) devs.set(d, (devs.get(d) ?? 0) + v);
  }
  const top = [...apps].sort((a, b) => b.seconds - a.seconds).slice(0, 9);
  const topIds = new Set(top.map((a) => a.target));
  const links = new Map<string, FlowLink>();
  const add = (from: string, to: string, v: number) => {
    if (v <= 0) return;
    const k = from + '>' + to;
    const l = links.get(k) ?? { from, to, value: 0 };
    l.value += v;
    links.set(k, l);
  };
  const usedBuckets = new Set<string>();
  for (const [d, total] of devs) {
    const hrs = hours[d];
    const sum = hrs?.reduce((s, v) => s + (v || 0), 0) ?? 0;
    if (!sum) continue;
    for (const b of BUCKETS) {
      const v = hrs.slice(b.from, b.to).reduce((s, x) => s + (x || 0), 0) * (total / sum);
      if (v > 0) { add('t:' + b.id, 'd:' + d, v); usedBuckets.add(b.id); }
    }
  }
  let rest = 0;
  for (const a of apps) {
    const c = targetInfo(a.target, a.name).category;
    for (const [d, v] of Object.entries(a.byDevice)) add('d:' + d, 'c:' + c, v);
    if (topIds.has(a.target)) add('c:' + c, 'a:' + a.target, a.seconds);
    else {
      add('c:' + c, 'a:rest', a.seconds);
      rest += a.seconds;
    }
  }
  const catOrder = [...cats.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  const appNodes: FlowNode[] = top
    .sort((a, b) => catOrder.indexOf(targetInfo(a.target, a.name).category) - catOrder.indexOf(targetInfo(b.target, b.name).category) || b.seconds - a.seconds)
    .map((a) => ({ id: 'a:' + a.target, label: targetInfo(a.target, a.name).name, ink: catInk(targetInfo(a.target, a.name).category) }));
  if (rest > 0) appNodes.push({ id: 'a:rest', label: 'Everything else', ink: catInk('other') });
  const time: FlowNode[] = BUCKETS.filter((b) => usedBuckets.has(b.id)).map((b) => ({ id: 't:' + b.id, label: b.label, ink: { color: b.color, hatch: false, slot: 0, text: '#000' } }));
  const columns: FlowNode[][] = [
    [...devs.entries()].sort((a, b) => b[1] - a[1]).map(([d]) => ({ id: 'd:' + d, label: deviceNames.value[d] ?? 'Removed device', ink: deviceInk(d) })),
    catOrder.map((c) => ({ id: 'c:' + c, label: categoryName(c), ink: catInk(c) })),
    appNodes,
  ];
  if (time.length) columns.unshift(time);
  return { columns, links: [...links.values()] };
}

function treemapItems(apps: UsageRow[]) {
  return [...apps].sort((a, b) => b.seconds - a.seconds).slice(0, 18).map((a) => {
    const t = targetInfo(a.target, a.name);
    return { id: a.target, label: t.name, sub: categoryName(t.category), value: a.seconds, ink: catInk(t.category) };
  });
}

const hourName = (h: number) => (h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h - 12} PM`);

function notes(apps: UsageRow[], total: number, hours: number[], byDevice: Record<string, number>): { big: string; text: string }[] {
  const out: { big: string; text: string }[] = [];
  if (!total) return out;
  const top = [...apps].sort((a, b) => b.seconds - a.seconds)[0];
  if (top) out.push({ big: `${Math.round((top.seconds / total) * 100)}%`, text: `went to ${targetInfo(top.target, top.name).name}, your most-used app or site.` });
  const dis = new Set(distractingCategories());
  const d = apps.filter((a) => dis.has(targetInfo(a.target, a.name).category)).reduce((s, a) => s + a.seconds, 0);
  out.push({ big: `${Math.round((d / total) * 100)}%`, text: `was spent on distracting categories (${dur(d)}).` });
  const peak = hours.indexOf(Math.max(...hours));
  if (hours[peak] > 0) out.push({ big: hourName(peak), text: `is your heaviest hour, ${dur(hours[peak])} in total.` });
  const devs = Object.entries(byDevice).sort((a, b) => b[1] - a[1]);
  if (devs.length > 1) out.push({ big: `${Math.round((devs[0][1] / total) * 100)}%`, text: `of it was on ${deviceNames.value[devs[0][0]] ?? 'one device'}.` });
  return out;
}

function sumHours(hours: Record<string, number[]>) {
  const out = Array(24).fill(0);
  for (const hrs of Object.values(hours)) hrs.forEach((v, i) => (out[i] += v || 0));
  return out;
}

// ---- Pieces ----------------------------------------------------------------------------------

// Any node, slice, tile or row opens the drill-down; the period view sets how far back it looks.
const PickCtx = createContext<(id: string) => void>(() => {});

function AppTable({ apps, total }: { apps: UsageRow[]; total: number }) {
  const pick = useContext(PickCtx);
  if (apps.length === 0) return <Empty icon="insights" title="Nothing recorded" />;
  return (
    <div class="app-table">
      {apps.map((a) => {
        const t = targetInfo(a.target, a.name);
        return (
          <button class="app-row clickable" key={a.target} onClick={() => pick('a:' + a.target)}>
            <span class="app-badge" style={{ background: swatch(a.target), color: swatchText(a.target) }}>{t.name.charAt(0)}</span>
            <div class="grow">
              <div class="row between">
                <span>{t.name} <span class="muted small">{categoryName(t.category)}</span></span>
                <span class="num">{dur(a.seconds)} <span class="muted small">{total ? Math.round((a.seconds / total) * 100) : 0}%</span></span>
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

function Notes({ items }: { items: { big: string; text: string }[] }) {
  if (!items.length) return null;
  return (
    <Panel title="What stands out">
      {items.map((n, i) => (
        <div class="insight-note" key={i}>
          <span class="figure">{n.big}</span>
          <span class="muted">{n.text}</span>
        </div>
      ))}
    </Panel>
  );
}

function Connections({ apps, hours }: { apps: UsageRow[]; hours: Record<string, number[]> }) {
  const pick = useContext(PickCtx);
  if (!apps.length) return null;
  const f = flowData(apps, hours);
  const heads = f.columns.length === 4 ? ['When', 'Device', 'Category', 'App or site'] : ['Device', 'Category', 'App or site'];
  return (
    <>
      <Panel title="How it connects" action={<span class="muted small">Hover to trace a path · tap anything for detail</span>}>
        <Flow columns={f.columns} links={f.links} format={(v) => dur(v)} onPick={pick} heads={heads} />
      </Panel>
      <div class="grid-2">
        <Panel title="Where the time goes" action={<span class="muted small">Tap a slice</span>}>
          <Wheel groups={wheelGroups(apps)} format={(v) => dur(v)} onPick={pick} />
        </Panel>
        <Panel title="Everything at once" action={<span class="muted small">Area is time</span>}>
          <Treemap items={treemapItems(apps)} format={(v) => dur(v)} tall onPick={pick} />
        </Panel>
      </div>
    </>
  );
}

function sumDeviceHours(days: DaySummary[]) {
  const out: Record<string, number[]> = {};
  for (const d of days) for (const [dev, hrs] of Object.entries(d.hours)) {
    const o = (out[dev] ??= Array(24).fill(0));
    hrs.forEach((v, i) => (o[i] += v || 0));
  }
  return out;
}

// ---- Drill-down ----------------------------------------------------------------------------------

type TargetData = { target: string; name: string; days: { date: string; seconds: number; opens: number; reels: number; byDevice: Record<string, number> }[]; byDevice: Record<string, number>; seconds: number; opens: number; reels: number; limit: number | null };

const BROWSERS = ['brave', 'chrome', 'chromium', 'firefox', 'edge', 'msedge', 'opera', 'vivaldi', 'zen', 'librewolf', 'floorp', 'thorium', 'sbrowser', 'browser'];
const isBrowser = (target: string, name: string) => {
  const s = (target + ' ' + name).toLowerCase();
  return BROWSERS.some((b) => s.includes(b));
};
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
        <button key={r.id} class="drill-row" style={{ animationDelay: `${i * 0.03}s` }} onClick={() => open(r.id)}>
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
    body = <><div class="drill-hero" style={{ '--c': catInk(key).color } as any}><span class="big-figure">{dur(sum)}</span><span class="muted">{Math.round((sum / total) * 100)}% of all screen time · {plural(xs.length, 'app')}</span></div>{list(xs.map((a) => appRow(a)))}</>;
  } else if (kind === 'd') {
    title = deviceNames.value[key] ?? 'Device';
    const xs = apps.filter((a) => a.byDevice[key]).sort((a, b) => (b.byDevice[key] ?? 0) - (a.byDevice[key] ?? 0));
    const sum = xs.reduce((s, a) => s + (a.byDevice[key] ?? 0), 0);
    body = <><div class="drill-hero" style={{ '--c': deviceInk(key).color } as any}><span class="big-figure">{dur(sum)}</span><span class="muted">on this device</span></div>{list(xs.slice(0, 15).map((a) => appRow(a, a.byDevice[key] ?? 0)))}</>;
  } else if (kind === 't') {
    const b = BUCKETS.find((x) => x.id === key)!;
    title = b.label;
    const bars = Array.from({ length: b.to - b.from }, (_, i) => Object.entries(hours).map(([dev, hrs]) => [dev, hrs[b.from + i] || 0, deviceFill(dev)] as [string, number, string]));
    const sum = bars.flat().reduce((s, x) => s + x[1], 0);
    body = <><div class="drill-hero" style={{ '--c': b.color } as any}><span class="big-figure">{dur(sum)}</span><span class="muted">between {b.from}:00 and {b.to}:00</span></div>
      <Bars bars={bars} labels={bars.map((_, i) => `${(b.from + i) % 12 || 12}${b.from + i < 12 ? 'a' : 'p'}`)} height={120} format={(v) => dur(v)} />
      <Legend items={Object.keys(hours).map((d) => ({ color: deviceFill(d), label: deviceNames.value[d] ?? 'Device' }))} /></>;
  } else if (cur === 'a:rest') {
    title = 'Everything else';
    const shown = new Set([...apps].sort((a, b) => b.seconds - a.seconds).slice(0, 9).map((a) => a.target));
    body = list(apps.filter((a) => !shown.has(a.target)).sort((a, b) => b.seconds - a.seconds).map((a) => appRow(a)));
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
  const sites = isBrowser(target, t.name)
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
      <Bars bars={d.days.map((x) => [['s', x.seconds, color]] as [string, number, string][])} labels={d.days.map((x, i) => (span <= 7 ? dateLabel(x.date).split(' ')[0] : i % 5 === 0 ? String(Number(x.date.slice(8))) : ''))} height={110} format={(v) => dur(v)} goal={d.limit ? d.limit * 60 : undefined} />
      {devs.length > 0 && (
        <>
          <Split parts={devs.map(([id, v]) => ({ key: id, value: v, color: deviceFill(id), label: deviceNames.value[id] ?? '' }))} />
          <Legend items={devs.map(([id, v]) => ({ color: deviceFill(id), label: <>{deviceNames.value[id] ?? 'Removed device'} <b>{dur(v)}</b></> }))} />
        </>
      )}
      {sites.length > 0 && (
        <>
          <div class="sub-head">Sites in your browsers</div>
          <div class="drill-list">
            {sites.map(({ a, v }, i) => (
              <button key={a.target} class="drill-row" style={{ animationDelay: `${i * 0.03}s` }} onClick={() => onOpen('a:' + a.target)}>
                <i style={{ background: swatch(a.target) }} />
                <span class="grow"><b>{targetInfo(a.target, a.name).name}</b><span class="muted small block">{categoryName(targetInfo(a.target, a.name).category)}</span></span>
                <span class="num">{dur(v)}</span>
                <Icon name="chevR" size={16} />
              </button>
            ))}
          </div>
          <p class="muted small mt-s">Time on this browser itself is the tabs Keel couldn't name (new tab, settings) or time with the extension off.</p>
        </>
      )}
      <p class="muted small mt">Keel records time, opens and reels per app and site. It never records which videos, posts or pages you looked at.</p>
      {d.limit === null && (
        <Button small kind="ghost" icon="limits" class="mt-s" onClick={() => { location.hash = 'limits'; }}>Set a limit</Button>
      )}
    </>
  );
}

// ---- Day ---------------------------------------------------------------------------------------

function DayView({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const [data, setData] = useState<{ day: DaySummary; sessions: SessionRow[] } | null>(null);
  const today = state.value!.enforce.date;
  useEffect(() => {
    let live = true;
    setData(null);
    api('GET', `/day?date=${date}`).then((d) => live && setData(d)).catch(() => {});
    return () => { live = false; };
  }, [date, date === today ? state.value : null]);

  const d = data?.day;
  const hourBars = d ? Array.from({ length: 24 }, (_, h) => Object.entries(d.hours).map(([dev, hrs]) => [dev, hrs[h] || 0, deviceFill(dev)] as [string, number, string])) : [];
  const devices = d ? Object.entries(d.byDevice).sort((a, b) => b[1] - a[1]) : [];
  const [pick, setPick] = useState<string | null>(null);

  return (
    <>
      {pick && d && <Drill id={pick} apps={d.apps} hours={d.hours} days={7} onClose={() => setPick(null)} />}
      <div class="date-nav">
        <button class="icon-btn" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day"><Icon name="chevL" /></button>
        <strong>{date === today ? 'Today' : dateLabel(date, 'long')}</strong>
        <button class="icon-btn" disabled={date >= today} onClick={() => setDate(addDays(date, 1))} aria-label="Next day"><Icon name="chevR" /></button>
      </div>
      {!d ? <div class="loading" /> : (
        <>
          <div class="kpis">
            <Stat label="Screen time" invert><Count value={d.seconds} format={(v) => dur(v)} /></Stat>
            <Stat label="Reels" sub={d.reelLimit !== null ? `limit ${d.reelLimit}` : undefined}><Count value={d.reels} /></Stat>
            <Stat label="Focus"><Count value={d.focusMin * 60} format={(v) => dur(v)} /></Stat>
            <Stat label="Pickups"><Count value={d.pickups} /></Stat>
          </div>
          {devices.length > 0 && (
            <Panel title="By device">
              <Split parts={devices.map(([id, v]) => ({ key: id, value: v, color: deviceFill(id), label: deviceNames.value[id] ?? 'Device' }))} />
              <Legend items={devices.map(([id, v]) => ({ color: deviceFill(id), label: <>{deviceNames.value[id] ?? 'Removed device'} <b>{dur(v)}</b></> }))} />
            </Panel>
          )}
          <Panel title="Hour by hour">
            <Bars bars={hourBars} labels={hourBars.map((_, h) => (h % 3 === 0 ? (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`) : ''))} height={120} format={(v) => dur(v)} />
          </Panel>
          <Notes items={notes(d.apps, d.seconds, sumHours(d.hours), d.byDevice)} />
          <PickCtx.Provider value={setPick}>
            <Connections apps={d.apps} hours={d.hours} />
          </PickCtx.Provider>
          <div class="grid-2">
            <Panel title="Apps & sites"><PickCtx.Provider value={setPick}><AppTable apps={d.apps} total={d.seconds} /></PickCtx.Provider></Panel>
            <Panel title="Trees planted">
              {data!.sessions.length === 0 ? <p class="muted">None this day. <button class="link" onClick={() => go('focus')}>Plant one</button></p> : (
                <div class="session-list">
                  {data!.sessions.map((x) => (
                    <div class="session" key={x.id}>
                      <Tree seed={x.seed} species={x.species} minutes={x.minutes} withered={x.status === 'abandoned'} size={48} />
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
    </>
  );
}

// ---- Week / month ------------------------------------------------------------------------------

function PeriodView({ days, onPickDay }: { days: number; onPickDay: (d: string) => void }) {
  const [data, setData] = useState<{ days: DaySummary[]; apps: UsageRow[] } | null>(null);
  const [prev, setPrev] = useState<DaySummary[] | null>(null);
  const [trees, setTrees] = useState<SessionRow[]>([]);
  const [pick, setPick] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    api('GET', `/history?days=${days}`).then((d) => live && setData(d)).catch(() => {});
    api('GET', `/history?days=${days * 2}`).then((d) => live && setPrev((d.days as DaySummary[]).slice(0, days))).catch(() => {});
    api('GET', `/grove?days=${days}`).then((d) => live && setTrees(d.sessions)).catch(() => {});
    return () => { live = false; };
  }, [days]);
  if (!data) return <div class="loading" />;
  const list = data.days;
  const total = list.reduce((s, d) => s + d.seconds, 0);
  const tracked = list.filter((d) => d.seconds > 0).length || 1;
  const reels = list.reduce((s, d) => s + d.reels, 0);
  const focus = list.reduce((s, d) => s + d.focusMin, 0);
  const prevTotal = prev?.reduce((s, x) => s + x.seconds, 0) ?? 0;
  const change = prevTotal ? Math.round(((total - prevTotal) / prevTotal) * 100) : null;
  const label = (d: DaySummary, i: number) => (days === 7 ? dateLabel(d.date).split(' ')[0] : i % 5 === 0 || i === list.length - 1 ? String(Number(d.date.slice(8))) : '');
  const reelBars = list.map((d) => [['r', d.reels, d.reelLimit !== null && d.reels > d.reelLimit ? 'var(--bad)' : 'var(--ember)']] as [string, number, string][]);
  const focusBars = list.map((d) => [['f', d.focusMin, 'var(--good)']] as [string, number, string][]);
  const resultClass: Record<string, string> = { clean: 'clean', frozen: 'frozen', broken: 'broken', free: 'free', nodata: '' };
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
  const seen = Array(7).fill(0);
  const hourTotals = Array(24).fill(0);
  const byDevice: Record<string, number> = {};
  for (const d of list) {
    const [y, m, dd] = d.date.split('-').map(Number);
    const wd = (new Date(y, m - 1, dd).getDay() + 6) % 7;
    const hrs = sumHours(d.hours);
    if (hrs.some((v) => v > 0)) seen[wd]++;
    hrs.forEach((v, h) => { grid[wd][h] += v; hourTotals[h] += v; });
    for (const [k, v] of Object.entries(d.byDevice)) byDevice[k] = (byDevice[k] ?? 0) + v;
  }
  grid.forEach((row, wd) => row.forEach((_, h) => (row[h] = seen[wd] ? row[h] / seen[wd] : 0)));
  const bestFocus = [...list].sort((a, b) => b.focusMin - a.focusMin)[0];
  const extra = notes(data.apps, total, hourTotals, byDevice);
  if (change !== null) extra.unshift({ big: `${change > 0 ? '+' : ''}${change}%`, text: `screen time compared with the ${days === 7 ? 'week' : 'month'} before.` });
  if (bestFocus?.focusMin) extra.push({ big: dur(bestFocus.focusMin * 60), text: `of focus on ${dateLabel(bestFocus.date, 'long')}, your best day.` });
  const grown = trees.filter((t) => t.status === 'completed');
  const devHours = sumDeviceHours(list);

  return (
    <PickCtx.Provider value={setPick}>
      {pick && <Drill id={pick} apps={data.apps} hours={devHours} days={days} onClose={() => setPick(null)} />}
      <div class="kpis">
        <Stat label="Daily average" invert sub={change !== null ? <span class={cls(change > 0 && 'bad')}>{change > 0 ? '▲' : '▼'} {Math.abs(change)}% vs before</span> : undefined}><Count value={total / tracked} format={(v) => dur(v)} /></Stat>
        <Stat label="Total"><Count value={total} format={(v) => dur(v)} /></Stat>
        <Stat label="Reels" sub={`${Math.round(reels / tracked)} a day`}><Count value={reels} /></Stat>
        <Stat label="Focused" sub={plural(grown.length, 'tree')}><Count value={focus * 60} format={(v) => dur(v)} /></Stat>
      </div>
      <Panel title="Screen time" action={<span class="muted small">Dashed: the {days === 7 ? 'week' : 'month'} before</span>}>
        <Trend points={list.map((d) => d.seconds)} prev={prev?.map((d) => d.seconds)} labels={list.map(label)} format={(v) => dur(v, true)} onPick={(i) => onPickDay(list[i].date)} />
      </Panel>
      <Notes items={extra} />
      <Connections apps={data.apps} hours={devHours} />
      <Panel title="Your rhythm" action={<span class="muted small">Average screen time by weekday and hour</span>}>
        <Heatmap grid={grid} format={(v) => dur(v)} />
      </Panel>
      <div class="grid-2">
        <Panel title="Focus growth" action={<button class="link small" onClick={() => go('grove')}>Grove</button>}>
          <div class="forest" style={{ border: 0 }}>
            <Forest compact sessions={trees} seed={days * 7919} />
          </div>
          <div class="mt-s"><Bars bars={focusBars} labels={list.map(label)} height={80} onPick={(i) => onPickDay(list[i].date)} format={(v) => `${v} min`} goal={state.value!.rules.dailyFocusGoal || undefined} /></div>
        </Panel>
        <Panel title="Reels per day"><Bars bars={reelBars} labels={list.map(label)} height={150} onPick={(i) => onPickDay(list[i].date)} format={(v) => `${v} reels`} goal={state.value!.enforce.reels.base ?? undefined} /></Panel>
      </div>
      <div class="grid-2">
        <Panel title="Top apps & sites"><AppTable apps={data.apps.slice(0, 12)} total={total} /></Panel>
        <Panel title="Streak days">
          <div class="cal">
            {list.map((d, i) => (
              <button key={d.date} class={cls('cal-day', resultClass[d.result])} style={{ animationDelay: `${i * 0.015}s` }} onClick={() => onPickDay(d.date)} title={`${d.date}: ${d.result || 'today'}`}>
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
