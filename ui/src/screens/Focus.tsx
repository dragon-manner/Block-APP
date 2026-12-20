import { useEffect, useRef, useState } from 'preact/hooks';
import { act, api, deviceNames, refresh, say, serverNow, state } from '../api';
import { haptic } from '../bridge';
import { go } from '../nav';
import { Button, Chips, HoldButton, Icon, PageHead, Panel, Seg, Stepper, Toggle, useNow } from '../components/ui';
import { Tree, TreeShape, speciesName } from '../components/Tree';
import { live } from '../components/weather';
import { arrangeFor } from './Grove';
import { Scene, skyFor } from '../components/Scene';
import { Pip, PipSays } from '../components/Pip';
import { celebrate } from '../fx';
import { categoryName, clock, cls, currentPhase, distractingCategories, plural } from '../lib';
import type { Focus } from '../types';

export function FocusScreen() {
  const s = state.value!;
  const f = s.enforce.focus;
  const [done, setDone] = useState<{ f: Focus; species: string } | null>(null);
  const last = useRef<{ f: Focus; species: string } | null>(null);

  // A session that disappears after its end time finished (the server pays it out); one that
  // disappears early was given up or cancelled, and the give-up path shows its own message.
  useEffect(() => {
    if (last.current && !f && serverNow() >= last.current.f.ends - 1500) setDone(last.current);
    last.current = f ? { f, species: s.focusSpecies } : null;
  }, [f?.id, s.focusSpecies]);

  return (
    <div class="page">
      <PageHead title="Focus" sub="Start here and every device joins in. Distractions lock everywhere until the tree is grown." />
      {f ? <Active f={f} /> : done ? <Planted f={done.f} species={done.species} onAgain={() => setDone(null)} /> : <Setup />}
    </div>
  );
}

function Planted({ f, species, onAgain }: { f: Focus; species: string; onAgain: () => void }) {
  const mins = f.workMin * f.cycles;
  const set = f.mode === 'pomodoro' && f.cycles >= 4;
  const brk = Math.floor(mins / 5) + (set ? 5 : 0);
  useEffect(() => celebrate({ big: true }), []);
  return (
    <Panel class="planted">
      <div class="planted-tree"><Tree seed={f.seed} species={species} minutes={mins} size={240} /></div>
      <h2>{speciesName(species || 'oak')} planted</h2>
      <PipSays mood="cheer" size={72} lines={[`We did it! ${mins} minutes, one new ${speciesName(species || 'oak').toLowerCase()}.`, 'Look at it! I might cry. Happy tears.', 'Another round? I am so ready.']} />
      <div class="payout">
        <span class="tag good"><Icon name="coin" size={12} /> +{mins + (set ? 15 : 0)} coins</span>
        <span class="tag good"><Icon name="coffee" size={12} /> +{brk} min free time</span>
        <span class="tag outline">+{mins * 2} XP</span>
      </div>
      <p class="muted">{mins} focused minutes{mins >= 25 ? '. If anything was locked down, one debt is cleared.' : '.'}</p>
      <div class="row gap">
        <Button onClick={onAgain}>Another round</Button>
        <Button kind="ghost" icon="grove" onClick={() => { arrangeFor.value = f.id; go('grove'); }}>Choose its spot</Button>
      </div>
    </Panel>
  );
}

function Active({ f }: { f: Focus }) {
  const s = state.value!;
  useNow(500);
  const now = serverNow();
  const phase = currentPhase(s.enforce, now) ?? f.phases[f.phases.length - 1];
  const growth = (now - f.started) / (f.ends - f.started);
  const inGrace = now - f.started < 10_000;
  const p = s.rules.penalties;
  const works = f.phases.filter((x) => x.kind === 'work');
  const round = works.findIndex((x) => now < x.end) + 1 || works.length;
  const remaining = phase.end - now;

  useEffect(() => {
    if (remaining <= 0) {
      const t = setTimeout(() => void refresh(), 1200);
      return () => clearTimeout(t);
    }
  }, [remaining <= 0, phase.end]);

  const giveUp = async () => {
    const r = await act(() => api('POST', `/focus/${f.id}/giveup`));
    if (r?.status === 'abandoned') say(`Tree withered. ${r.coins} coins, −${r.reels} reels${r.breaks ? `, ${r.breaks} min free time` : ''}${r.mult > 1 ? ` (×${r.mult}, repeat offence)` : ''}.`, 'bad');
    else if (r?.status === 'cancelled') say('Cancelled. No harm done.');
  };

  return (
    <Panel class={cls('focus-active', phase.kind === 'break' && 'is-break')}>
      <div class="living">
        <Scene
          sky={phase.kind === 'break' ? 'dusk' : skyFor()} weather={live.value?.weather ?? 'clear'} width={420} height={300} birds={2}
          wind={live.value?.wind}
          label={`Your ${speciesName(s.focusSpecies || 'oak')} is ${Math.round(Math.min(1, growth) * 100)}% grown`}
        >
          <ellipse cx="210" cy="246" rx="150" ry="26" fill="#000" opacity=".2" />
          <ellipse cx="210" cy="238" rx="140" ry="24" fill="#3F8A55" />
          <ellipse cx="200" cy="234" rx="110" ry="15" fill="#4FA866" />
          {/* Drawn at its 60-minute size whatever the session length: on its own stage a 25-minute
              tree read as a twig. The grove still plants it at its real size. */}
          <g transform="translate(57 -38) scale(3.1)">
            <TreeShape live seed={f.seed} species={s.focusSpecies} minutes={Math.max(60, f.workMin * f.cycles)} growth={growth} />
          </g>
        </Scene>
        <div class="living-pip" aria-hidden="true"><Pip mood={phase.kind === 'break' ? 'happy' : 'focus'} size={76} /></div>
        <div class="living-pct">{Math.round(Math.min(1, growth) * 100)}% grown</div>
      </div>
      <span class="eyebrow">{phase.kind === 'break' ? 'Break: apps are open' : f.mode === 'pomodoro' ? `Round ${round} of ${f.cycles}` : 'Deep focus'}</span>
      <div class="focus-clock">{clock(remaining)}</div>
      {f.label && <p class="focus-label">{f.label}</p>}
      {f.mode === 'pomodoro' && (
        <div class="phase-strip">
          {f.phases.map((x, i) => (
            <span key={i} class={cls('phase', x.kind, now >= x.end && 'past', now >= x.start && now < x.end && 'now')} style={{ flex: x.end - x.start }} />
          ))}
        </div>
      )}
      <p class="muted small">
        {f.strict ? `Blocking ${f.categories.map(categoryName).join(', ').toLowerCase()} and reels on every device.` : 'Soft mode: open a distraction and the tree withers.'}
        {' '}{f.deviceId === 0 ? 'Started by the coach.' : `Started on ${deviceNames.value[String(f.deviceId)] ?? 'a device'}.`}
      </p>
      <div class="focus-actions">
        {inGrace ? (
          <Button kind="ghost" onClick={giveUp}>Cancel (free for {Math.ceil((10_000 - (now - f.started)) / 1000)}s)</Button>
        ) : (
          <HoldButton onDone={giveUp}>Hold to give up · −{p.giveUpCoins * s.wallet.offences} coins, −{p.giveUpReels * s.wallet.offences} reels{p.breaksLost ? `, −${p.breaksLost} min` : ''}</HoldButton>
        )}
      </div>
    </Panel>
  );
}

function Setup() {
  const s = state.value!;
  const [mode, setMode] = useState<'focus' | 'pomodoro'>('focus');
  const ca = s.coach?.action;
  const coachMin = ca && (ca.kind === 'focus' || ca.kind === 'task') ? ca.minutes : null;
  const [minutes, setMinutes] = useState(25);
  const [work, setWork] = useState(25);
  const [brk, setBrk] = useState(5);
  const [cycles, setCycles] = useState(4);
  const [strict, setStrict] = useState(true);
  const [taskId, setTaskId] = useState(0);
  const [cats, setCats] = useState<string[]>(s.rules.focusCategories.length ? s.rules.focusCategories : distractingCategories());
  const [species, setSpecies] = useState('');
  const [busy, setBusy] = useState(false);
  const open = s.tasks.filter((t) => t.status === 'open');
  const total = mode === 'focus' ? minutes : work * cycles + brk * (cycles - 1);
  const workMin = mode === 'focus' ? minutes : work * cycles;
  const p = s.rules.penalties;
  const focusToday = s.today.focusMin;
  const goal = s.rules.dailyFocusGoal;

  const start = async () => {
    setBusy(true);
    await act(() => api('POST', '/focus', { mode, minutes, work, break: brk, cycles, strict, taskId, categories: cats, species }));
    haptic('success');
    setBusy(false);
  };

  return (
    <div class="grid-2 focus-setup">
      <Panel>
        <PipSays class="setup-pip" mood="wave" size={64} lines={["Pick a length. I'll keep the distractions out.", '25 minutes is a great start.', 'Ready when you are!']} />
        <div class="setup-preview">
          <Tree key={species} class="pop" seed={(minutes * 7919 + cycles * 104729 + work) % 2147483647} species={species || undefined} minutes={workMin} growth={1} size={innerWidth < 520 ? 92 : 120} />
          <div>
            <span class="eyebrow">{mode === 'focus' ? 'One deep session' : `${cycles} rounds of ${work}`}</span>
            <div class="big-figure">{total >= 60 ? `${Math.floor(total / 60)}h${total % 60 ? ` ${total % 60}m` : ''}` : `${total}m`}</div>
            <span class="muted small">Worth {workMin} coins and {Math.floor(workMin / 5)} min of free time</span>
            {coachMin && coachMin !== minutes && mode === 'focus' && (
              <button class="link small block mt-s" onClick={() => { haptic('tick'); setMinutes(coachMin); }}>Coach suggests {coachMin >= 60 ? `${coachMin / 60}h` : `${coachMin} min`}</button>
            )}
          </div>
        </div>
        <Seg full options={[{ value: 'focus', label: 'Deep focus' }, { value: 'pomodoro', label: 'Pomodoro' }]} value={mode} onChange={setMode} />
        {mode === 'focus' ? (
          <div class="mt">
            {/* A fixed grid, 6 across or 3 by 2: as wrapping chips the 2h option fell onto a
                line of its own on phones. */}
            <div class="choice-grid" role="radiogroup" aria-label="Length">
              {[15, 25, 45, 60, 90, 120].map((m) => (
                <button key={m} role="radio" aria-checked={minutes === m} class={cls(minutes === m && 'on')} onClick={() => { haptic('tick'); setMinutes(m); }}>
                  {coachMin === m && <span class="suggest">Coach</span>}
                  {m >= 60 ? `${m / 60}h` : `${m}m`}
                </button>
              ))}
            </div>
            <div class="row between mt"><span class="muted">Custom</span><Stepper value={minutes} onChange={setMinutes} min={5} max={240} step={5} suffix="min" /></div>
          </div>
        ) : (
          <div class="pomo-grid mt">
            <div><span class="muted small">Work</span><Stepper value={work} onChange={setWork} min={10} max={90} step={5} suffix="m" /></div>
            <div><span class="muted small">Break</span><Stepper value={brk} onChange={setBrk} min={1} max={30} suffix="m" /></div>
            <div><span class="muted small">Rounds</span><Stepper value={cycles} onChange={setCycles} min={1} max={8} /></div>
          </div>
        )}
        <Button class="mt wide" icon="play" disabled={busy} onClick={start}>Start{taskId ? ' on task' : ''}</Button>
        <p class="muted small center mt-s">Free to cancel for 10 seconds. After that, giving up costs {p.giveUpCoins * s.wallet.offences} coins and {plural(p.giveUpReels * s.wallet.offences, 'reel')}{s.wallet.offences > 1 ? ` (×${s.wallet.offences} for repeat offences this week)` : ''}, and the tree withers in your grove.</p>
      </Panel>

      <div class="stack">
        <Panel title="What to grow" action={<button class="link small" onClick={() => go('grove')}>Collection</button>}>
          <div class="species-pick">
            <button class={cls('species-opt', species === '' && 'on')} onClick={() => setSpecies('')}>
              <span style={{ height: 52, display: 'grid', placeItems: 'center', fontSize: 26 }}>?</span>Surprise
            </button>
            {s.species.filter((x) => x.owned).map((x, i) => (
              <button key={x.id} class={cls('species-opt', species === x.id && 'on')} disabled={x.minMin > workMin} title={x.minMin > workMin ? `Needs a ${x.minMin}-minute session` : x.name} onClick={() => { setSpecies(x.id); haptic('tick'); }}>
                <Tree seed={(i + 1) * 7919} species={x.id} minutes={60} size={52} />
                {x.name}
              </button>
            ))}
          </div>
          <p class="muted small mt-s">{s.species.filter((x) => !x.owned).length} more to unlock with levels and coins. Greyed ones need a longer session.</p>
        </Panel>
        <Panel title="What gets blocked">
          <Toggle on={strict} onChange={setStrict} label="Lock distractions on every device" sub={strict ? 'Phone, laptop and browsers close these the moment they open.' : 'Soft mode: nothing is blocked, but opening one withers your tree.'} />
          <div class="mt">
            <Chips multi options={distractingCategories().map((c) => ({ value: c, label: categoryName(c) }))} value={cats} onChange={setCats} />
          </div>
          <p class="muted small mt-s">Reels are always closed during a work round.</p>
        </Panel>
        {open.length > 0 && (
          <Panel title="Work on a task">
            <div class="task-pick">
              <button class={cls('pick', taskId === 0 && 'on')} onClick={() => setTaskId(0)}>No task</button>
              {open.slice(0, 8).map((t) => (
                <button key={t.id} class={cls('pick', taskId === t.id && 'on', t.penalized && !t.debtCleared && 'overdue')} onClick={() => setTaskId(t.id)}>
                  {t.penalized && !t.debtCleared && <Icon name="lock" size={14} />} {t.title}
                </button>
              ))}
            </div>
            <p class="muted small mt-s">25+ minutes clears the oldest overdue lockdown, task or not.</p>
          </Panel>
        )}
        {goal > 0 && (
          <Panel title="Today's focus goal">
            <div class="row between"><span class="figure">{focusToday}<small> / {goal} min</small></span>{focusToday >= goal ? <span class="tag good">Done · +25 coins, +10 min</span> : <span class="muted small">{goal - focusToday} to go</span>}</div>
            <div class="meter mt-s"><div class="meter-fill" style={{ width: `${Math.min(100, (focusToday / goal) * 100)}%`, background: 'var(--lime)' }} /></div>
            {focusToday < goal && (p.missedGoalCoins > 0 || p.missedGoalReels > 0 || p.goalLockdown) && (
              <p class="muted small mt-s">
                Miss it and tomorrow costs <span class="bad">{p.missedGoalCoins * s.wallet.offences} coins and {plural(p.missedGoalReels * s.wallet.offences, 'reel')}</span>
                {p.breaksLost ? `, plus ${p.breaksLost} min of free time` : ''}{p.goalLockdown ? ', and distractions lock until you make it up' : ''}. It also breaks a clean day.
              </p>
            )}
          </Panel>
        )}
      </div>
    </div>
  );
}
