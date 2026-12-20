import { useEffect, useMemo, useState } from 'preact/hooks';
import { act, api, apiCached, say, state } from '../api';
import { haptic } from '../bridge';
import { celebrate } from '../fx';
import { go } from '../nav';
import { Button, Count, Icon, PageHead, Panel, Sheet } from '../components/ui';
import { Forest, TIERS, WEATHER_WORDS, forestWeather, layout, posOf, tierOf, type Arrange } from '../components/Forest';
import { skyFor } from '../components/Scene';
import { Tree, speciesFor, speciesName } from '../components/Tree';
import { cls, dur } from '../lib';
import type { Quest, SessionRow } from '../types';
import { signal } from '@preact/signals';
import { Field } from '../components/ui';
import { WEATHER_LABEL, live, livePlace, savedPlace, searchPlaces, setPlace, type Place } from '../components/weather';

/** A tree to pick up as soon as the Grove opens (set by Focus's "Choose its spot"). */
export const arrangeFor = signal<number | null>(null);

/** Where the live weather comes from: here (the device), a city, or nowhere. */
function PlaceSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<Place[]>([]);
  const saved = savedPlace();
  useEffect(() => {
    const t = setTimeout(() => void searchPlaces(q).then(setRes), 300);
    return () => clearTimeout(t);
  }, [q]);
  const pick = (p: Place | 'off' | null) => { setPlace(p); haptic('tick'); onClose(); };
  return (
    <Sheet open={open} onClose={onClose} title="Live weather">
      <p class="muted small">The grove shows the sky, rain, wind and ground where you are. {saved === 'off' ? 'It is off: the grove shows how your week went instead.' : livePlace.value ? `Now: ${livePlace.value}.` : ''}</p>
      <div class="stack mt">
        <Button kind="ghost" icon="globe" onClick={() => pick(null)}>Use my location</Button>
        <Field label="Or pick a city">
          <input value={q} placeholder="Mumbai" onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        </Field>
        <div class="picker-list">
          {res.map((p) => (
            <button key={`${p.lat},${p.lon}`} class="picker-row" onClick={() => pick(p)}><Icon name="globe" size={16} /><span class="grow">{p.name}</span></button>
          ))}
        </div>
        <button class="link small" onClick={() => pick('off')}>Turn live weather off</button>
        <p class="muted small">Only a rounded location goes to Open-Meteo for the forecast. Nothing about your usage does.</p>
      </div>
    </Sheet>
  );
}

/** Monday of the local week containing ms, as YYYY-MM-DD. The server's weekStart agrees. */
export function weekOf(ms: number) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function weekSeed(week: string) {
  return Number(week.replace(/-/g, '')) * 2654435761;
}
function weekLabel(week: string) {
  const [y, m, d] = week.split('-').map(Number);
  const a = new Date(y, m - 1, d), b = new Date(y, m - 1, d + 6);
  const f = (x: Date) => x.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${f(a)} – ${f(b)}`;
}
function shiftWeek(week: string, n: number) {
  const [y, m, d] = week.split('-').map(Number);
  return weekOf(new Date(y, m - 1, d + 7 * n, 12).getTime());
}

export async function claim(q: Quest) {
  const r = await act(() => api('POST', `/quests/${q.id}/claim`));
  if (r) {
    celebrate();
    say(`${q.title}: +${r.coins} coins${r.breaks ? `, +${r.breaks} min free time` : ''}`, 'good');
  }
}

export function QuestRow({ q }: { q: Quest }) {
  const ready = q.progress >= q.goal && !q.claimed;
  return (
    <div class={cls('quest', q.claimed && 'claimed')}>
      <div class="grow">
        <b>{q.title}</b>
        <div class="reward mt-s">
          <span><Icon name="coin" size={13} />{q.coins}</span>
          {q.breaks > 0 && <span><Icon name="coffee" size={13} />{q.breaks} min</span>}
          <span class="muted">{q.progress}/{q.goal}</span>
        </div>
        <div class="meter"><div class="meter-fill" style={{ width: `${(q.progress / q.goal) * 100}%`, background: 'var(--lime)' }} /></div>
      </div>
      {q.claimed ? <span class="tag outline"><Icon name="check" size={12} /> Claimed</span> : <Button small kind={ready ? 'primary' : 'ghost'} disabled={!ready} icon="gift" onClick={() => claim(q)}>Claim</Button>}
    </div>
  );
}

/** A week's forest exactly as the Grove draws it: the same trees, spots, size, sky and live
 *  weather. Insights shows this too; drawing its own from the last N days with another seed
 *  and size made "the grove" look different on every screen. */
export function GroveScene({ sessions, week, onPick, arrange }: { sessions: SessionRow[]; week: string; onPick?: (s: SessionRow) => void; arrange?: Arrange }) {
  const thisWeek = week === weekOf(Date.now());
  const lw = live.value;
  const grown = sessions.filter((x) => x.status === 'completed').length;
  const words = WEATHER_WORDS[forestWeather(grown, sessions.length - grown, new Date().getMonth(), weekSeed(week), thisWeek && skyFor() === 'night')];
  return (
    <Forest
      key={week} sessions={sessions} seed={weekSeed(week)} onPick={onPick} sky={thisWeek ? skyFor() : 'day'}
      width={innerWidth >= 760 ? 900 : 420} height={innerWidth >= 760 ? 310 : 300}
      weather={thisWeek && lw ? lw.weather : undefined}
      ground={thisWeek && lw ? { dryness: lw.dryness, wet: lw.wet, wind: lw.wind, snow: lw.weather === 'snow' } : null}
      arrange={arrange}
      label={`${grown} trees, week of ${weekLabel(week)}. ${words}.`}
    />
  );
}

export function Grove() {
  const s = state.value!;
  const [list, setList] = useState<SessionRow[] | null>(null);
  const thisWeek = weekOf(Date.now());
  const [week, setWeek] = useState(thisWeek);
  const [pick, setPick] = useState<SessionRow | null>(null);
  const lw = live.value;
  const [placeOpen, setPlaceOpen] = useState(false);
  // Arranging: pick a tree up, put it down. Opened straight from a freshly planted tree too.
  const [arranging, setArranging] = useState(arrangeFor.value !== null);
  const [moving, setMoving] = useState<number | null>(arrangeFor.value);
  useEffect(() => { arrangeFor.value = null; }, []);
  const plant = async (x: number, y: number) => {
    if (moving === null) return;
    const id = moving;
    const pos = `${x.toFixed(3)},${y.toFixed(3)}`;
    // Pin every other tree of the week where it stands now. Their spots are worked out around
    // the hand-placed ones, so without this, moving one tree shuffled the rest of the week.
    const spots = layout(cur, weekSeed(week));
    const pin = cur.filter((t) => t.id !== id && !t.pos).map((t) => ({ id: t.id, p: spots.get(t.id)! }));
    const pinned = new Map(pin.map(({ id, p }) => [id, posOf(p)]));
    setList((l) => l?.map((t) => (t.id === id ? { ...t, pos } : pinned.has(t.id) ? { ...t, pos: pinned.get(t.id) } : t)) ?? l);
    haptic('success');
    setMoving(null);
    try {
      await Promise.all([
        ...pin.map(({ id, p }) => api('PUT', `/sessions/${id}/pos`, { x: (p.x + 1) / 2, y: (p.y + 1) / 2 })),
        api('PUT', `/sessions/${id}/pos`, { x, y }),
      ]);
    } catch { say("Couldn't save where it grows", 'bad'); }
  };
  useEffect(() => {
    return apiCached<any>('/grove?days=371', (d) => setList(d.sessions));
  }, [s.stats.sessions, s.stats.withered]);

  const byWeek = useMemo(() => {
    const m = new Map<string, SessionRow[]>();
    for (const x of list ?? []) {
      const k = weekOf(x.started);
      m.set(k, [...(m.get(k) ?? []), x]);
    }
    return m;
  }, [list]);
  const cur = byWeek.get(week) ?? [];
  const grown = cur.filter((x) => x.status === 'completed');
  const tier = tierOf(grown.length);
  const nextTier = TIERS.find((t) => t.min > grown.length);
  const grownSpecies = useMemo(() => new Set((list ?? []).filter((x) => x.status === 'completed').map((x) => speciesFor(x.species, x.seed))), [list]);
  const weeks = [...byWeek.keys()].sort().reverse();
  if (!weeks.includes(thisWeek)) weeks.unshift(thisWeek);
  const focused = grown.reduce((t, x) => t + x.minutes, 0);
  const withered = cur.length - grown.length;
  const toNext = nextTier ? nextTier.min - grown.length : 0;
  const prevTier = [...TIERS].reverse().find((t) => t.min <= grown.length) ?? TIERS[0];

  // The Grove, calmer (2.8): one card for the week (its name, the forest, how far to the next
  // size of forest), the collection, past weeks. The four stat tiles, the forest quests (Rewards
  // has them) and the rules text crowded the forest off the first screen on a phone.
  return (
    <div class="page grove">
      <PageHead title="Grove" sub="Every focus session you finish plants a tree. Each week grows its own forest." />

      <section class="grove-card">
        <div class="grove-bar">
          <div class="grow" style={{ minWidth: 0 }}>
            <span class="eyebrow">{week === thisWeek ? 'This week' : weekLabel(week)}</span>
            <div class="grove-tier">{tier.name}</div>
            <span class="muted small">
              {grown.length} {grown.length === 1 ? 'tree' : 'trees'}{withered ? `, ${withered} withered` : ''}{focused ? ` · ${dur(focused * 60)} focused` : ''}
              {' · '}{WEATHER_WORDS[forestWeather(grown.length, withered, new Date().getMonth(), weekSeed(week), week === thisWeek && skyFor() === 'night')].toLowerCase()}
            </span>
          </div>
          <div class="week-nav">
            <button class="icon-btn" onClick={() => { haptic('tick'); setWeek(shiftWeek(week, -1)); }} aria-label="Previous week"><Icon name="chevL" size={18} /></button>
            <button class="icon-btn" disabled={week >= thisWeek} onClick={() => { haptic('tick'); setWeek(shiftWeek(week, 1)); }} aria-label="Next week"><Icon name="chevR" size={18} /></button>
          </div>
        </div>
        <div class="forest">
          <GroveScene
            sessions={cur} week={week} onPick={setPick}
            arrange={arranging ? { selected: moving, onSelect: (id) => { haptic('tick'); setMoving(id); }, onPlace: plant } : undefined}
          />
          {arranging && (
            <div class="arrange-bar">
              <Icon name="grove" size={16} />
              <span class="grow">{moving === null ? 'Tap a tree to pick it up.' : 'Now tap the ground where it should grow.'}</span>
              <Button small onClick={() => { setArranging(false); setMoving(null); }}>Done</Button>
            </div>
          )}
        </div>
        <div class="grove-foot">
          {nextTier ? (
            <div class="tier-progress">
              <div class="row between small"><b>{toNext} more {toNext === 1 ? 'tree' : 'trees'} to {nextTier.name.toLowerCase()}</b><span class="muted">{grown.length}/{nextTier.min}</span></div>
              <div class="meter"><div class="meter-fill" style={{ width: `${Math.min(100, ((grown.length - prevTier.min) / Math.max(1, nextTier.min - prevTier.min)) * 100)}%`, background: 'var(--good)' }} /></div>
            </div>
          ) : <div class="tier-progress"><b class="small">The biggest forest there is. Keep it growing.</b></div>}
          <div class="row gap wrap">
            {week === thisWeek && (
              <button class="live-chip" onClick={() => setPlaceOpen(true)}>
                <Icon name="globe" size={13} />
                {lw ? `${lw.place || 'Here'} · ${lw.temp}° · ${WEATHER_LABEL[lw.weather]}` : 'Live weather'}
              </button>
            )}
            {cur.length > 0 && <button class="live-chip" onClick={() => { setArranging(!arranging); setMoving(null); }}><Icon name="grove" size={13} /> {arranging ? 'Done' : 'Arrange'}</button>}
          </div>
        </div>
      </section>
      <PlaceSheet open={placeOpen} onClose={() => setPlaceOpen(false)} />

      {withered > 0 && (
        <div class="withered-strip">
          <span><b>{withered} withered</b> this week, shown as stumps: they don't count toward the forest.</span>
          {Object.entries(cur.filter((x) => x.status !== 'completed').reduce((m, x) => ({ ...m, [x.reason || 'gave up']: (m[x.reason || 'gave up'] ?? 0) + 1 }), {} as Record<string, number>)).map(([r, n]) => (
            <span key={r}>{n} × {r}</span>
          ))}
        </div>
      )}
      {list && list.length === 0 && <Button icon="focus" onClick={() => go('focus')}>Plant your first tree</Button>}

      <div class="wallet-row grove-stats">
        <div><b><Count value={s.stats.sessions} /></b><span><Icon name="grove" size={13} /> trees in all</span></div>
        <div><b>{grownSpecies.size}<small>/{s.species.length}</small></b><span><Icon name="star" size={13} /> species grown</span></div>
        <div><b>{s.species.filter((x) => x.owned).length}</b><span><Icon name="check" size={13} /> unlocked</span></div>
      </div>

      <Panel title="Past forests">
        <div class="week-row">
          {weeks.slice(0, 16).map((w) => {
            const xs = byWeek.get(w) ?? [];
            const n = xs.filter((x) => x.status === 'completed').length;
            return (
              <button key={w} class={cls('week-card', w === week && 'on')} onClick={() => { setWeek(w); haptic('tick'); document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                <Forest compact sessions={xs} seed={weekSeed(w)} />
                <div>
                  <b>{n} {n === 1 ? 'tree' : 'trees'}</b>
                  <span class="muted small block">{w === thisWeek ? 'This week' : weekLabel(w)}</span>
                </div>
              </button>
            );
          })}
        </div>
      </Panel>

      <Panel title="Collection" action={<span class="muted small">{grownSpecies.size} of {s.species.length} grown</span>}>
        <div class="dex">
          {s.species.map((sp, i) => {
            const got = grownSpecies.has(sp.id);
            return (
              <div key={sp.id} class={cls('dex-card', got && 'grown', !sp.owned && 'locked')} style={{ animationDelay: `${i * 0.02}s` }}>
                <Tree seed={(i + 1) * 7919} species={sp.id} minutes={Math.max(60, sp.minMin)} size={innerWidth < 640 ? 58 : 72} />
                <strong>{sp.name}</strong>
                <span class="muted small">
                  {!sp.owned ? (sp.level ? `Level ${sp.level}` : `${sp.price} coins`) : got ? 'Grown' : 'Not yet'}
                  {sp.minMin ? ` · ${sp.minMin}+ min` : ''}
                </span>
              </div>
            );
          })}
        </div>
      </Panel>

      <details class="panel how">
        <summary><span class="grow">How trees grow</span><Icon name="down" size={18} /></summary>
        <ul class="rules-list mt">
          <li><b>Longer sessions grow bigger trees,</b> and a new tree keeps filling out over its first two days. Some species only grow from long sessions: Italian cypress, Japanese cherry and Wisteria at 45 minutes, Baobab and the Dragon blood tree at an hour, Coast redwood at 90, the Banyan at two hours.</li>
          <li><b>Levelling up unlocks species.</b> Others are seeds you buy with coins in Rewards.</li>
          <li><b>Pick a species</b> when you start a session, or let the grove choose.</li>
          <li><b>Give up and it withers.</b> A stump stays in that week's forest and brings the weather in.</li>
          <li><b>The forest grows wildlife:</b> rabbits from 3 trees, a deer at 12, a pond at 20.</li>
        </ul>
      </details>

      <Sheet open={!!pick} onClose={() => setPick(null)} title={pick ? (pick.status === 'abandoned' ? 'Withered' : speciesName(speciesFor(pick.species, pick.seed))) : ''}>
        {pick && (
          <div class="center stack" style={{ alignItems: 'center' }}>
            <Tree class="planted-tree" seed={pick.seed} species={pick.species} minutes={pick.minutes} withered={pick.status === 'abandoned'} size={200} />
            <strong>{pick.label || (pick.mode === 'pomodoro' ? 'Pomodoro set' : 'Deep focus')}</strong>
            <p class="muted">
              {new Date(pick.started).toLocaleString([], { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} ·{' '}
              {pick.status === 'abandoned' ? `gave up (${pick.reason})` : `${pick.minutes} focused minutes`}
            </p>
          </div>
        )}
      </Sheet>
    </div>
  );
}
