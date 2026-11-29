import { useEffect, useState } from 'preact/hooks';
import { act, api, serverNow, state } from '../api';
import { haptic } from '../bridge';
import { go } from '../nav';
import { Button, Count, Empty, Icon, Meter, Panel, Ring, useNow } from '../components/ui';
import { Tree } from '../components/Tree';
import { Forest, tierOf } from '../components/Forest';
import { skyFor, type Weather } from '../components/Scene';
import { clock, cls, currentPhase, dur, plural, quietActive, reelTotal, swatch, targetInfo, when } from '../lib';
import type { SessionRow } from '../types';
import { TaskRow } from './Tasks';
import { BreakCard } from './Rewards';
import { QuestRow, weekOf, weekSeed } from './Grove';

function greeting(h = new Date().getHours()) {
  return h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Today's weather over your week's forest: it tells you at a glance how the day is going. */
function todaysWeather(lockdown: boolean, reelsOut: boolean, focusMin: number, goal: number): { w: Weather; mood: string; rainbow: boolean } {
  if (lockdown) return { w: 'storm', mood: 'Storm: lockdown until a 25-minute session clears it.', rainbow: false };
  if (reelsOut) return { w: 'rain', mood: 'Rain: the reel limit is used up until midnight.', rainbow: false };
  if (goal > 0 && focusMin >= goal) return { w: 'clear', mood: 'Focus goal done. Enjoy the rainbow.', rainbow: true };
  if (focusMin > 0) return { w: 'clear', mood: goal > 0 ? `${focusMin} focused minutes so far, ${goal - focusMin} to the goal.` : `${focusMin} focused minutes so far.`, rainbow: false };
  return { w: 'cloudy', mood: 'Overcast. Plant a tree to clear the sky.', rainbow: false };
}

export function Today() {
  const s = state.value!;
  const e = s.enforce;
  const now = useNow(1000);
  const sn = serverNow();
  const [week, setWeek] = useState<SessionRow[]>([]);
  useEffect(() => {
    let live = true;
    api('GET', '/grove?days=7').then((d) => live && setWeek(d.sessions)).catch(() => {});
    return () => { live = false; };
  }, [s.stats.sessions, s.stats.withered]);
  const wk = weekOf(Date.now());
  const mine = week.filter((x) => weekOf(x.started) === wk);
  const grown = mine.filter((x) => x.status === 'completed').length;
  const total = reelTotal(e);
  const limit = e.reels.limit;
  const left = limit === null ? null : Math.max(0, limit - total);
  const goal = s.rules.dailyFocusGoal;
  const wx = todaysWeather(e.lockdown.active, left === 0, s.today.focusMin, goal);
  const wide = innerWidth >= 760;

  return (
    <div class="page today">
      <section class="hero">
        <Forest
          sessions={mine} seed={weekSeed(wk)} sky={skyFor(new Date(now))} weather={wx.w} rainbow={wx.rainbow}
          width={wide ? 760 : 420} height={wide ? 250 : 290} onPick={() => go('grove')}
          label={`This week's forest: ${grown} trees. ${wx.mood}`}
        />
        <div class="hero-text">
          <span class="eyebrow">{new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</span>
          <h1>{greeting()}</h1>
          <p class="hero-mood">{wx.mood}</p>
        </div>
        <div class="hero-stats">
          <button onClick={() => go('rewards')}><Icon name="coffee" size={15} /><b><Count value={s.wallet.breaks} /></b> min free</button>
          <button onClick={() => go('rewards')}><Icon name="coin" size={15} /><b><Count value={s.wallet.coins} /></b></button>
          <button onClick={() => go('rewards')}><Icon name="flame" size={15} /><b>{s.wallet.streak}</b> day streak</button>
          <button onClick={() => go('insights')}><Icon name="clock" size={15} /><b>{dur(s.today.seconds)}</b> today</button>
          <button onClick={() => go('grove')}><Icon name="grove" size={15} /><b>{grown}</b> {tierOf(grown).name.toLowerCase()}</button>
        </div>
      </section>

      {e.lockdown.active && (
        <Panel tone="ember" class="consequence">
          <div class="consequence-row">
            <Icon name="lock" size={26} />
            <div>
              <h3>Lockdown: {plural(e.lockdown.tasks.length, 'debt')}</h3>
              <p>Distracting apps and sites are locked on every device until you clear <b>{e.lockdown.tasks[0]}</b>{e.lockdown.tasks.length > 1 ? ' and the rest' : ''}. Each 25-minute focus session works one off.</p>
            </div>
          </div>
          <div class="row gap">
            <Button kind="ember" icon="focus" onClick={() => go('focus')}>Work it off</Button>
            <Button kind="ghost" onClick={() => go('tasks')}>See tasks</Button>
          </div>
        </Panel>
      )}

      <div class="today-grid">
        <FocusCard now={sn} />
        <ReelsCard total={total} limit={limit} left={left} now={now} />
        <BreakCard compact />
        <UpNext />
        <QuestsCard />
        <LimitsCard now={now} />
      </div>

      {s.pending && (
        <p class="muted small center">Looser limits you asked for start {when(new Date(s.pendingFrom + 'T00:00').getTime()).replace(' 12:00 AM', '')}.</p>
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
        <Tree class="pop" seed={777 + done} minutes={60} growth={Math.max(0.35, Math.min(1, goal ? done / goal : 1))} size={86} />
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
        <Ring value={total} max={limit} size={112} stroke={11} color={left === 0 ? 'var(--bad)' : 'var(--ember)'}>
          <strong class="figure"><Count value={total} /></strong>
          <span class="muted small">{limit === null ? 'no limit' : `of ${limit}`}</span>
        </Ring>
        <div class="reels-side">
          {quiet && e.quiet.blockReels ? <p><b>Reel-free hours</b> until {e.quiet.to}.</p>
            : left === 0 ? <p><b>Limit reached.</b> Closed everywhere until midnight.</p>
            : left !== null ? <p><b>{left} left</b> today, on every device.</p>
            : <p>No reel limit. <button class="link" onClick={() => go('limits')}>Set one</button></p>}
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
  const open = s.tasks.filter((t) => t.status === 'open');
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
