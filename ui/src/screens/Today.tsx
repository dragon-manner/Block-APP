import { useEffect, useState } from 'preact/hooks';
import { act, api, apiCached, serverNow, state } from '../api';
import { haptic } from '../bridge';
import { go } from '../nav';
import { Count, Icon, useNow } from '../components/ui';
import { Gloop, gloopLevel, pipFor } from '../components/Pip';
import { Tree } from '../components/Tree';
import { Forest, pipSpot, tierOf } from '../components/Forest';
import { skyFor, type Weather } from '../components/Scene';
import { NextStep } from '../components/Coach';
import { festivalOn } from '../components/season';
import { WEATHER_LABEL, live } from '../components/weather';
import { clock, cls, currentPhase, dur, reelTotal, when } from '../lib';
import type { SessionRow } from '../types';
import { weekOf, weekSeed } from './Grove';
import { celebrate } from '../fx';
import { useWidth } from '../components/charts';

// Today fits on one screen: the day's numbers, Pip in this week's forest, what to do next, and
// two small tiles. Free time, quests and app limits used to be cards here too, and the page read
// as a dashboard to scroll through; they live in Rewards and Limits, one tap away.

function greeting(h = new Date().getHours()) {
  return h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Today's weather over your week's forest: how the day is going, at a glance. */
function todaysWeather(lockdown: boolean, reelsOut: boolean, focusMin: number, goal: number): { w: Weather; mood: string; rainbow: boolean } {
  if (lockdown) return { w: 'storm', mood: 'A storm: one 25-minute session clears the lockdown.', rainbow: false };
  if (reelsOut) return { w: 'rain', mood: 'Rain: the reels are used up until midnight.', rainbow: false };
  if (goal > 0 && focusMin >= goal) return { w: 'clear', mood: 'Focus goal done. Enjoy the rainbow!', rainbow: true };
  if (focusMin > 0) return { w: 'clear', mood: `${focusMin} focused minutes so far. The sky is clearing.`, rainbow: false };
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
  const hour = new Date(now).getHours();
  const pip = pipFor(s, new Date(now));
  const lines = e.focus ? pip.lines : [...pip.lines, wx.mood];

  // Pip's line and hop. Keyed on mood and hour, not the clock, so a tapped-through line isn't
  // reset under the thumb once a second.
  const [li, setLi] = useState(0);
  const [bump, setBump] = useState(0);
  useEffect(() => setLi(0), [pip.mood, hour]);
  useEffect(() => {
    if (!bump) return;
    const t = setTimeout(() => setBump(0), 650);
    return () => clearTimeout(t);
  }, [bump]);
  const tapPip = () => {
    haptic('tap');
    setBump(Date.now());
    setLi((i) => i + 1);
  };

  // The stage takes the height the rest of the page leaves (about 440px of header, coach and
  // tiles), up to 520px. Its units stay 270 tall and the width follows the real box, so a tall
  // desktop window gets a bigger forest instead of the same strip over empty space, and a
  // 768px laptop still fits the whole page.
  const [stageRef, stageW] = useWidth(320);
  const pxH = Math.max(240, Math.min(520, innerHeight - 440));
  const H = wide ? 270 : 262;
  const W = wide ? Math.round(Math.max(560, Math.min(1100, (H * (stageW || 1000)) / pxH))) : 420;
  const sp = pipSpot(W, H);
  const line = lines[li % lines.length];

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

      <div class="stage" ref={stageRef}>
        <Forest
          sessions={mine} seed={weekSeed(wk)} sky={skyFor(new Date(now))} weather={lw ? lw.weather : wx.w} rainbow={wx.rainbow && (!lw || lw.weather === 'clear')}
          ground={lw ? { dryness: lw.dryness, wet: lw.wet, wind: lw.wind, snow: lw.weather === 'snow' } : null}
          width={W} height={H} onPick={() => go('grove')}
          label={`This week's forest: ${grown} trees. ${wx.mood}`}
          pip={{ mood: pip.mood, bump: bump > 0, onTap: tapPip }}
        />
        <div class="stage-wx">
          {lw && <span>{lw.temp}° {WEATHER_LABEL[lw.weather].toLowerCase()}{lw.place ? ` in ${lw.place}` : ''}</span>}
          <span><Icon name="grove" size={13} /> {grown} {grown === 1 ? 'tree' : 'trees'} · {tierOf(grown).name.toLowerCase()}</span>
        </div>
        <button
          key={li + pip.mood} type="button" class="bubble stage-bubble" aria-live="polite" onClick={tapPip}
          style={{ left: `${((sp.x + sp.size * 0.4) / W) * 100}%`, bottom: `${((H - (sp.y - sp.size * 0.78)) / H) * 100}%` }}
        >
          {line}
        </button>
      </div>

      <div class="today-main">
        {e.focus ? <FocusCard now={sn} /> : <NextStep />}
        <div class="today-tiles">
          <ReelsTile total={total} limit={limit} left={left} />
          <UpNextTile />
        </div>
      </div>

      {s.pending && (
        <p class="muted small center">A looser rule you saved applies as soon as the current focus round or lockdown ends.</p>
      )}
    </div>
  );
}

function FocusCard({ now }: { now: number }) {
  const s = state.value!;
  const f = s.enforce.focus!;
  const phase = currentPhase(s.enforce, now);
  return (
    <button class="panel focus-card live" onClick={() => go('focus')}>
      <Tree live seed={f.seed} species={s.focusSpecies} minutes={Math.max(60, f.workMin * f.cycles)} growth={(now - f.started) / (f.ends - f.started)} size={96} />
      <span class="grow">
        <span class="eyebrow">{phase?.kind === 'break' ? 'On a break' : 'Growing'}</span>
        <strong class="figure">{clock((phase?.end ?? f.ends) - now)}</strong>
        <span class="muted small block">{f.label || (f.mode === 'pomodoro' ? 'Pomodoro' : 'Deep focus')} · distractions blocked everywhere</span>
      </span>
      <Icon name="chevR" size={18} class="chev" />
    </button>
  );
}

function ReelsTile({ total, limit, left }: { total: number; limit: number | null; left: number | null }) {
  const s = state.value!;
  const reels5 = s.shop.find((x) => x.id === 'reels5');
  const out = left === 0;
  return (
    <div class={cls('panel tile', out && 'panel-ember')}>
      <button class="tile-main" onClick={() => go('limits')} aria-label={`${total} reels today${limit !== null ? ` of ${limit}` : ''}`}>
        <Gloop level={gloopLevel(total, limit)} size={64} />
        <span class="grow">
          <span class="eyebrow">Reels</span>
          <span class="tile-figure"><Count value={total} /><small>{limit === null ? '' : ` / ${limit}`}</small></span>
          <span class="muted small block">{out ? 'Closed till midnight' : left !== null ? `${left} left today` : 'No limit set'}</span>
        </span>
      </button>
      {out && reels5 && (
        <button class="link small" disabled={!!reels5.disabled || s.wallet.coins < reels5.price} onClick={() => act(() => api('POST', '/shop', { item: 'reels5' }), '+5 reels today')}>
          +5 for {reels5.price} coins
        </button>
      )}
    </div>
  );
}

function UpNextTile() {
  const s = state.value!;
  const open = s.tasks.filter((t) => t.status === 'open' && t.kind !== 'exam').sort((a, b) => (a.due || Infinity) - (b.due || Infinity));
  const t = open[0];
  const done = async () => {
    if (!t) return;
    celebrate();
    const r = await act(() => api('PATCH', `/tasks/${t.id}`, { status: 'done' }));
    if (r?.coins > 0) haptic('success');
  };
  return (
    <div class="panel tile">
      <div class="tile-main">
        <span class="tile-icon"><Icon name="tasks" size={22} /></span>
        <span class="grow">
          <span class="eyebrow">Up next{open.length > 1 ? ` · ${open.length}` : ''}</span>
          {t ? (
            <>
              <b class="tile-title">{t.title}</b>
              <span class={cls('small block', t.due && t.due < Date.now() ? 'bad' : 'muted')}>{t.due ? when(t.due) : 'No deadline'}</span>
            </>
          ) : (
            <>
              <b class="tile-title">Nothing due</b>
              <button class="link small" onClick={() => go('tasks')}>Add a task</button>
            </>
          )}
        </span>
        {t && t.kind === '' && <button class="check tile-check" onClick={done} aria-label={`Mark ${t.title} done`}><Icon name="check" size={16} /></button>}
      </div>
    </div>
  );
}
