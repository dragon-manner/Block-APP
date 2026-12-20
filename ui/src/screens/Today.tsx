import { useEffect, useState } from 'preact/hooks';
import { act, api, apiCached, serverNow, state } from '../api';
import { haptic } from '../bridge';
import { go } from '../nav';
import { Button, Count, Empty, Icon, Meter, Panel, useNow } from '../components/ui';
import { Gloop, PipSays, gloopLevel, pipFor } from '../components/Pip';
import { Tree } from '../components/Tree';
import { Forest, tierOf } from '../components/Forest';
import { skyFor, type Weather } from '../components/Scene';
import { NextStep } from '../components/Coach';
import { festivalOn } from '../components/season';
import { WEATHER_LABEL, live } from '../components/weather';
import { clock, cls, currentPhase, dur, quietActive, reelTotal, swatch, targetInfo } from '../lib';
import type { SessionRow } from '../types';
import { TaskRow } from './Tasks';
import { BreakCard } from './Rewards';
import { QuestRow, weekOf, weekSeed } from './Grove';

function greeting(h = new Date().getHours()) {
  return h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Today's weather over your week's forest: how the day is going, at a glance. */
function todaysWeather(lockdown: boolean, reelsOut: boolean, focusMin: number, goal: number): { w: Weather; mood: string; rainbow: boolean } {
  if (lockdown) return { w: 'storm', mood: 'Storm: a lockdown is on until a 25-minute session clears it.', rainbow: false };
  if (reelsOut) return { w: 'rain', mood: 'Rain: the reel limit is used up until midnight.', rainbow: false };
  if (goal > 0 && focusMin >= goal) return { w: 'clear', mood: 'Focus goal done. Enjoy the rainbow.', rainbow: true };
  if (focusMin > 0) return { w: 'clear', mood: `${focusMin} focused minutes so far today.`, rainbow: false };
  return { w: 'cloudy', mood: 'Overcast. Plant a tree to clear the sky.', rainbow: false };
}

export function Today() {
  const s = state.value!;
  const e = s.enforce;
  const now = useNow(1000);
  const sn = serverNow();
  const [week, setWeek] = useState<SessionRow[]>([]);
  useEffect(() => {
    return apiCached<any>('/grove?days=7', (d) => setWeek(d.sessions));
  }, [s.stats.sessions, s.stats.withered]);
  const wk = weekOf(Date.now());
  const mine = week.filter((x) => weekOf(x.started) === wk);
  const grown = mine.filter((x) => x.status === 'completed').length;
  const total = reelTotal(e);
  const limit = e.reels.limit;
  const left = limit === null ? null : Math.max(0, limit - total);
  const focusMin = s.coach?.focus ?? s.today.focusMin;
  const wx = todaysWeather(e.lockdown.active, left === 0, focusMin, s.rules.dailyFocusGoal);
  const wide = innerWidth >= 760;
  const lw = live.value;
  // Pip's lines change with the hour, not with every second's tick: keyed on the hour so a
  // tapped-through line isn't reset under the thumb once a second.
  const hour = new Date(now).getHours();
  const pip = pipFor(s, new Date(now));
  const lines = e.focus ? pip.lines : [...pip.lines, wx.mood];

  return (
    <div class="page today">
      <header class="today-head">
        <div>
          <span class="eyebrow">{new Date(now).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</span>
          <h1>{festivalOn()?.greeting ?? greeting(hour)}</h1>
        </div>
        <div class="stat-strip">
          <button class={cls('stat-chip', s.wallet.streak >= 3 && 'hot')} onClick={() => go('rewards')} aria-label={`${s.wallet.streak} day streak`}><Icon name="flame" size={17} /><b>{s.wallet.streak}</b><small>day streak</small></button>
          <button class="stat-chip" onClick={() => go('rewards')} aria-label={`${s.wallet.coins} coins`}><Icon name="coin" size={17} /><b><Count value={s.wallet.coins} /></b><small>coins</small></button>
          <button class="stat-chip" onClick={() => go('rewards')} aria-label={`${s.wallet.breaks} minutes of free time`}><Icon name="coffee" size={17} /><b><Count value={s.wallet.breaks} /></b><small>min free</small></button>
          <button class="stat-chip" onClick={() => go('insights')} aria-label={`${dur(s.today.seconds)} of screen time today`}><Icon name="clock" size={17} /><b>{dur(s.today.seconds)}</b><small>today</small></button>
        </div>
      </header>

      <section class="stage">
        <Forest
          sessions={mine} seed={weekSeed(wk)} sky={skyFor(new Date(now))} weather={lw ? lw.weather : wx.w} rainbow={wx.rainbow && (!lw || lw.weather === 'clear')}
          ground={lw ? { dryness: lw.dryness, wet: lw.wet, wind: lw.wind, snow: lw.weather === 'snow' } : null}
          width={wide ? 760 : 420} height={wide ? 270 : 320} onPick={() => go('grove')}
          label={`This week's forest: ${grown} trees. ${wx.mood}`}
        />
        <div class="stage-wx">
          {lw && <span>{lw.temp}° {WEATHER_LABEL[lw.weather].toLowerCase()}{lw.place ? ` in ${lw.place}` : ''}</span>}
          <span><Icon name="grove" size={13} /> {grown} {grown === 1 ? 'tree' : 'trees'} · {tierOf(grown).name.toLowerCase()}</span>
        </div>
        <div class="stage-pip">
          <PipSays key={pip.mood + hour} mood={pip.mood} lines={lines} size={wide ? 104 : 88} />
        </div>
      </section>

      {e.focus ? <FocusCard now={sn} /> : <NextStep />}

      <div class="today-grid">
        <ReelsCard total={total} limit={limit} left={left} now={now} />
        <BreakCard compact />
        <UpNext />
        <QuestsCard />
        <LimitsCard now={now} />
      </div>

      {s.pending && (
        <p class="muted small center">A looser rule you saved applies as soon as the current focus round or lockdown ends.</p>
      )}
    </div>
  );
}

function FocusCard({ now }: { now: number }) {
  const s = state.value!;
  const f = s.enforce.focus;
  const goal = s.rules.dailyFocusGoal;
  const done = s.today.focusMin;
  const [busy, setBusy] = useState(false);
  if (f) {
    const phase = currentPhase(s.enforce, now);
    return (
      <Panel class="focus-card live" title={phase?.kind === 'break' ? 'On a break' : 'Growing'} action={<button class="link small" onClick={() => go('focus')}>Open</button>}>
        <button class="focus-mini-btn" onClick={() => go('focus')}>
          <Tree live seed={f.seed} species={s.focusSpecies} minutes={Math.max(60, f.workMin * f.cycles)} growth={(now - f.started) / (f.ends - f.started)} size={104} />
          <div>
            <strong class="figure">{clock((phase?.end ?? f.ends) - now)}</strong>
            <span class="muted small">{f.label || (f.mode === 'pomodoro' ? 'Pomodoro' : 'Deep focus')} · distractions blocked everywhere</span>
          </div>
        </button>
      </Panel>
    );
  }
  const start = async (minutes: number) => {
    setBusy(true);
    if (await act(() => api('POST', '/focus', { mode: 'focus', minutes, strict: true }))) haptic('success');
    setBusy(false);
    go('focus');
  };
  return (
    <Panel class="focus-card" title="Plant a tree" action={<button class="link small" onClick={() => go('focus')}>More options</button>}>
      <div class="row gap">
        <Tree class="pop" seed={777 + done} minutes={60} growth={Math.max(0.6, Math.min(1, goal ? done / goal : 1))} size={86} />
        <div class="grow">
          <strong class="figure"><Count value={done} /><small> / {goal || '–'} min</small></strong>
          <span class="muted small">{goal ? (done >= goal ? 'Goal done today' : `${goal - done} min to today's goal`) : 'focused today'}</span>
          {goal > 0 && <div class="meter mt-s"><div class="meter-fill" style={{ width: `${Math.min(100, (done / goal) * 100)}%`, background: 'var(--good)' }} /></div>}
        </div>
      </div>
      <div class="row gap mt">
        {[25, 45, 60].map((m) => <Button key={m} small kind={m === 25 ? 'primary' : 'ghost'} icon={m === 25 ? 'play' : undefined} disabled={busy} onClick={() => start(m)}>{m} min</Button>)}
      </div>
    </Panel>
  );
}

function ReelsCard({ total, limit, left, now }: { total: number; limit: number | null; left: number | null; now: number }) {
  const s = state.value!;
  const e = s.enforce;
  const quiet = quietActive(e, new Date(now));
  const reels5 = s.shop.find((x) => x.id === 'reels5');
  return (
    <Panel title="Reels" tone={left === 0 ? 'ember' : undefined}>
      <div class="reels-card">
        <Gloop level={gloopLevel(total, limit)} size={112} />
        <div class="reels-side">
          <span class="reels-count"><Count value={total} /><small>{limit === null ? ' reels' : ` / ${limit}`}</small></span>
          {limit !== null && limit > 0 && <div class="wide"><Meter value={total} max={limit} color="var(--ember)" /></div>}
          {quiet && e.quiet.blockReels ? <p class="small"><b>Reel-free hours</b> until {e.quiet.to}. Gloop is on a diet.</p>
            : left === 0 ? <p class="small"><b>Gloop's full.</b> Reels are closed everywhere until midnight.</p>
            : left !== null ? <p class="small"><b>{left} left</b> today, on every device.</p>
            : <p class="small">No limit, so Gloop eats freely. <button class="link" onClick={() => go('limits')}>Set one</button></p>}
          {e.reels.penalty > 0 && <span class="small bad">−{e.reels.penalty} from penalties</span>}
          {reels5 && limit !== null && (
            <Button small kind="ghost" icon="coin" disabled={!!reels5.disabled || s.wallet.coins < reels5.price} onClick={() => act(() => api('POST', '/shop', { item: 'reels5' }), '+5 reels today')}>
              +5 for {reels5.price}
            </Button>
          )}
        </div>
      </div>
    </Panel>
  );
}

function UpNext() {
  const s = state.value!;
  const open = s.tasks.filter((t) => t.status === 'open' && t.kind !== 'exam');
  return (
    <Panel title="Up next" action={<button class="link small" onClick={() => go('tasks')}>All tasks</button>}>
      {open.length === 0 ? (
        <Empty icon="tasks" title="Nothing due">Add a task with a deadline. On time pays coins and free time.</Empty>
      ) : (
        <div class="task-list">{open.slice(0, 3).map((t) => <TaskRow key={t.id} t={t} compact />)}</div>
      )}
    </Panel>
  );
}

function QuestsCard() {
  const s = state.value!;
  const ready = s.quests.filter((q) => q.progress >= q.goal && !q.claimed);
  const next = s.quests.filter((q) => q.kind === 'daily' && !q.claimed && q.progress < q.goal);
  const show = [...ready, ...next].slice(0, 2);
  return (
    <Panel title="Quests" action={<button class="link small" onClick={() => go('rewards')}>All</button>}>
      {show.length ? <div class="quest-list">{show.map((q) => <QuestRow key={q.id} q={q} />)}</div> : <Empty icon="gift" title="All claimed">New quests at midnight.</Empty>}
    </Panel>
  );
}

function LimitsCard({ now }: { now: number }) {
  const e = state.value!.enforce;
  if (!e.limits.length) {
    return (
      <Panel title="App limits">
        <Empty icon="limits" title="No app limits">One budget per app, shared by every device.</Empty>
        <Button small kind="ghost" icon="plus" onClick={() => go('limits')}>Add one</Button>
      </Panel>
    );
  }
  return (
    <Panel title="App limits" action={e.passUntil > now ? <span class="tag good">Break · {clock(e.passUntil - now)}</span> : <button class="link small" onClick={() => go('limits')}>Edit</button>}>
      <div class="limit-list">
        {e.limits.slice(0, 4).map((l) => {
          const used = l.others + l.mine;
          const t = targetInfo(l.target);
          return (
            <div class="limit-row" key={l.target}>
              <div class="row between">
                <span><i class="dot" style={{ background: swatch(l.target) }} />{t.name}</span>
                <span class={cls('small', used >= l.minutes * 60 ? 'bad' : 'muted')}>{dur(used)} / {dur(l.minutes * 60)}</span>
              </div>
              <Meter value={used} max={l.minutes * 60} color={swatch(l.target)} />
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
