import { useEffect, useState } from 'preact/hooks';
import { act, api, say, serverNow, state } from '../api';
import { haptic } from '../bridge';
import { go } from '../nav';
import { Button, Chips, Count, Icon, Medal, PageHead, Panel, Ring, Seg, TIERS, useNow } from '../components/ui';
import { Stat } from '../components/charts';
import type { Achievement } from '../types';
import { Tree } from '../components/Tree';
import { ago, clock, cls, plural } from '../lib';
import { ACCENTS, applyAccent, currentAccent } from './accent';
import { QuestRow } from './Grove';

type Entry = { ts: number; coins: number; xp: number; breaks: number; reason: string; ref: string };

function describe(e: Entry) {
  let ref: any = {};
  try { ref = JSON.parse(e.ref); } catch {}
  if (typeof ref !== 'object' || ref === null) ref = {};
  const x = ref.mult > 1 ? ` ×${ref.mult}` : '';
  switch (e.reason) {
    case 'focus': return `Planted a tree: ${ref.minutes} min`;
    case 'focus-goal': return 'Hit the daily focus goal';
    case 'task': return `${ref.onTime ? 'Finished' : 'Finished late'}: ${ref.title}`;
    case 'task-undo': return `Un-finished: ${ref.title}`;
    case 'overdue': return `Overdue: ${ref.title} (−${ref.reels} reels${x})`;
    case 'gave-up': return `Gave up a session (−${ref.reels} reels${x})`;
    case 'missed-goal': return `Missed the focus goal: ${ref.focus}/${ref.goal} min (−${ref.reels} reels${x})`;
    case 'snooze': return `Moved a deadline: ${ref.title}`;
    case 'clean-day': return 'A clean day';
    case 'streak': return `${ref.days}-day streak bonus`;
    case 'welcome': return 'Welcome to Keel';
    case 'break': return `Took a ${ref.minutes}-minute break`;
    case 'coach-ok': return `Checkpoint met (${e.ref.split('@')[1] ?? ''})`;
    case 'coach-miss': return `Checkpoint missed (${e.ref.split('@')[1] ?? ''})`;
    default:
      if (e.reason.startsWith('ach:')) return `Achievement: ${e.ref}`;
      if (e.reason.startsWith('quest:')) return `Quest: ${state.value?.quests.find((q) => q.id === e.reason.slice(6))?.title ?? e.reason.slice(6)}`;
      if (e.reason.startsWith('shop:seed:')) return `Bought ${e.reason.slice(10)} seeds`;
      return e.reason.startsWith('shop:') ? `Bought ${e.reason.slice(5)}` : e.reason;
  }
}

/** The free-time bank: earned by focus and finished work, spent on breaks from app limits. */
export function BreakCard({ compact }: { compact?: boolean }) {
  const s = state.value!;
  const w = s.wallet;
  const now = useNow(1000);
  const sn = serverNow();
  const on = s.enforce.passUntil > sn;
  const leftToday = Math.max(0, w.breakDaily - w.breakToday);
  const why = !s.rules.appLimits.length ? 'Breaks pause app and site time limits. Set one in Limits first.'
    : s.enforce.focus ? "Breaks don't apply during a focus session."
    : s.enforce.lockdown.active ? "A break can't lift a lockdown."
    : '';
  const take = async (m: number) => {
    if (await act(() => api('POST', '/break', { minutes: m }))) {
      haptic('success');
      say(`Break: app limits paused for ${m} minutes`, 'good');
    }
  };
  void now;
  return (
    <Panel title="Free time" action={<span class="muted small">Pauses app limits</span>}>
      <div class="bank">
        <Ring value={w.breaks} max={w.breakCap} size={compact ? 108 : 132} stroke={compact ? 10 : 12} color="var(--good)">
          <strong class="figure"><Count value={w.breaks} /></strong>
          <span class="muted small">of {w.breakCap} min</span>
        </Ring>
        <div class="bank-actions">
          {on ? (
            <p><b>On a break · {clock(s.enforce.passUntil - sn)} left.</b> App and site limits are paused. Focus, lockdown, quiet hours and reels still apply.</p>
          ) : (
            <p>{w.breaks > 0 ? <>You've earned <b>{plural(w.breaks, 'minute')}</b> off your app limits.</> : <>Plant a tree to earn free time: every 25 focused minutes is a 5-minute break.</>}</p>
          )}
          <div class="row gap wrap">
            {[5, 10, 15, 30].map((m) => (
              <Button key={m} small kind="primary" disabled={!!why || w.breaks < m || m > leftToday} onClick={() => take(m)}>{on ? `+${m}` : m} min</Button>
            ))}
          </div>
          <span class="muted small">{why || `${leftToday} of ${w.breakDaily} break minutes left today.`}</span>
        </div>
      </div>
    </Panel>
  );
}

const GROUPS = [
  { value: 'all', label: 'All' }, { value: 'trees', label: 'Trees' }, { value: 'focus', label: 'Focus' }, { value: 'tasks', label: 'Tasks' },
  { value: 'streak', label: 'Streaks' }, { value: 'discipline', label: 'Discipline' }, { value: 'collection', label: 'Collection' },
];

function AchCard({ a }: { a: Achievement }) {
  const got = a.unlocked > 0;
  return (
    <div class={cls('ach', got ? 'got' : 'locked')} style={{ '--tier': TIERS[a.tier].color } as any}>
      <Medal tier={a.tier} group={a.group} locked={!got} />
      <div style={{ minWidth: 0 }}>
        <b>{a.title}</b>
        <p>{a.desc}</p>
        {!got && a.goal > 1 && <div class="meter"><div class="meter-fill" style={{ width: `${(a.progress / a.goal) * 100}%`, background: TIERS[a.tier].color }} /></div>}
        <div class="ach-meta">
          <span class="tierword">{TIERS[a.tier].name}</span>
          <span>{got ? `Unlocked ${ago(a.unlocked)}` : a.goal > 1 ? `${a.progress} / ${a.goal}` : 'Locked'}</span>
        </div>
        <div class="ach-meta" style={{ marginTop: 2 }}><span>+{a.coins} coins · +{a.breaks} min</span></div>
      </div>
    </div>
  );
}

export function Rewards() {
  const s = state.value!;
  const w = s.wallet;
  const [ledger, setLedger] = useState<Entry[]>([]);
  const [accent, setAccent] = useState(currentAccent());
  const [questTab, setQuestTab] = useState<'daily' | 'weekly'>('daily');
  const [shopTab, setShopTab] = useState<'seeds' | 'protect' | 'themes'>('seeds');
  const [group, setGroup] = useState('all');
  const [showAll, setShowAll] = useState(false);
  const [moreHistory, setMoreHistory] = useState(false);
  useEffect(() => {
    api('GET', '/ledger').then((d) => setLedger(d.entries)).catch(() => {});
  }, [w.coins, w.xp, w.breaks]);

  const progress = (w.xp - w.levelFloor) / Math.max(1, w.levelNext - w.levelFloor);
  const seeds = s.shop.filter((x) => x.kind === 'seed');
  const others = s.shop.filter((x) => x.kind !== 'seed');
  const nextUnlock = s.species.filter((x) => !x.owned && x.level > 0).sort((a, b) => a.level - b.level)[0];
  const p = s.rules.penalties;
  const m = w.offences;
  const buy = async (id: string, name: string) => {
    if (await act(() => api('POST', '/shop', { item: id }), `${name}: done`)) haptic('success');
  };
  const quests = s.quests.filter((q) => q.kind === questTab);
  const ready = (k: string) => s.quests.filter((q) => q.kind === k && q.progress >= q.goal && !q.claimed).length;
  const ach = s.achievements ?? [];
  const got = ach.filter((a) => a.unlocked > 0);
  const recent = [...got].sort((a, b) => b.unlocked - a.unlocked).slice(0, 4);
  const next = ach.filter((a) => !a.unlocked && a.progress > 0).sort((a, b) => b.progress / b.goal - a.progress / a.goal || a.tier - b.tier).slice(0, 4);
  const shown = ach.filter((a) => group === 'all' || a.group === group).sort((a, b) => (b.unlocked ? 1 : 0) - (a.unlocked ? 1 : 0) || a.tier - b.tier || a.goal - b.goal);
  const earned = got.reduce((t, a) => t + a.coins, 0);

  return (
    <div class="page">
      <PageHead title="Rewards" sub="It runs on its own: milestones unlock as you go, checkpoints and quests pay out, misses cost. You only have to do the work." />

      <div class="grid-2">
        <Panel>
          <div class="level-card">
            <span class="level-num">{w.level}</span>
            <div>
              <div class="row between"><b>Level {w.level}</b><span class="muted small num">{w.xp} / {w.levelNext} XP</span></div>
              <div class="meter mt-s"><div class="meter-fill" style={{ width: `${progress * 100}%`, background: 'var(--lime)' }} /></div>
              <span class="muted small block mt-s">{nextUnlock ? `Level ${nextUnlock.level} unlocks the ${nextUnlock.name}.` : 'Every level-locked species is yours.'} Focus earns 2 XP a minute.</span>
            </div>
          </div>
        </Panel>
        <div class="kpis wallet-strip">
          <Stat label="Coins"><Count value={w.coins} /></Stat>
          <Stat label="Free time" sub={`of ${w.breakCap} min`}><Count value={w.breaks} /><small> min</small></Stat>
          <Stat label="Streak" sub={`best ${w.bestStreak}${w.freezes ? ` · ${w.freezes} freeze${w.freezes > 1 ? 's' : ''}` : ''}`}><Count value={w.streak} /><small> days</small></Stat>
          <Stat label="Achievements" sub={`${earned} coins earned`}>{got.length}<small> / {ach.length}</small></Stat>
        </div>
      </div>

      <Panel title="Achievements" action={<span class="ach-tiers">{TIERS.slice(1).map((t, i) => <span key={t.name}><i style={{ background: t.color }} />{ach.filter((a) => a.tier === i + 1 && a.unlocked).length}/{ach.filter((a) => a.tier === i + 1).length}</span>)}</span>}>
        {recent.length > 0 && (
          <>
            <div class="sub-head" style={{ marginTop: 0 }}>Recently unlocked</div>
            <div class="ach-grid">{recent.map((a) => <AchCard key={a.id} a={a} />)}</div>
          </>
        )}
        {next.length > 0 && (
          <>
            <div class="sub-head">Closest next</div>
            <div class="ach-grid">{next.map((a) => <AchCard key={a.id} a={a} />)}</div>
          </>
        )}
        <div class="row between wrap mt" style={{ gap: 8 }}>
          <Chips options={GROUPS} value={group} onChange={(v: string) => { setGroup(v); setShowAll(true); }} />
          <button class="link small" onClick={() => setShowAll(!showAll)}>{showAll ? 'Hide the full list' : `See all ${ach.length}`}</button>
        </div>
        {showAll && <div class="ach-grid mt fade-in" key={group}>{shown.map((a) => <AchCard key={a.id} a={a} />)}</div>}
        <p class="muted small mt">Common pays 25 coins, uncommon 60, rare 150, epic 400 and legendary 1,000, each with XP and free time. They unlock by themselves, on whichever device you're using.</p>
      </Panel>

      <div class="grid-2">
        <BreakCard />
        <Panel title="Quests" action={
          <Seg options={[{ value: 'daily', label: <>Today{ready('daily') ? <em class="dot-count">{ready('daily')}</em> : null}</> }, { value: 'weekly', label: <>Week{ready('weekly') ? <em class="dot-count">{ready('weekly')}</em> : null}</> }]} value={questTab} onChange={setQuestTab} />
        }>
          <div class="quest-list" key={questTab}>{quests.map((q) => <QuestRow key={q.id} q={q} />)}</div>
        </Panel>
      </div>

      <Panel title="What pays, what costs" action={<button class="link small" onClick={() => go('limits')}>Change consequences</button>}>
        <div class="earn-lose">
          <div class="earn-col">
            <h4>Earn</h4>
            <div class="earn-row"><Icon name="focus" size={16} />25 focused minutes<span class="reward"><span>+25</span><span class="good">+5 min</span></span></div>
            <div class="earn-row"><Icon name="tasks" size={16} />A task on time<span class="reward"><span>+20</span><span class="good">+5 min/pomo</span></span></div>
            <div class="earn-row"><Icon name="target" size={16} />A coach checkpoint met<span class="reward"><span>+10</span><span class="good">+5 min</span></span></div>
            <div class="earn-row"><Icon name="target" size={16} />Daily focus goal<span class="reward"><span>+25</span><span class="good">+10 min</span></span></div>
            <div class="earn-row"><Icon name="star" size={16} />A clean day<span class="reward"><span>+20</span><span class="good">+10 min</span></span></div>
            <div class="earn-row"><Icon name="rewards" size={16} />An achievement<span class="reward"><span>+25 to 1,000</span><span class="good">+5 to 60 min</span></span></div>
          </div>
          <div class="earn-col lose">
            <h4>Lose</h4>
            <div class="earn-row"><Icon name="clock" size={16} />Overdue task<span class="reward"><span class="bad">−{p.overdueCoins * m}</span><span>−{p.overdueReels * m} reels</span></span></div>
            <div class="earn-row"><Icon name="close" size={16} />Giving up<span class="reward"><span class="bad">−{p.giveUpCoins * m}</span><span>−{p.giveUpReels * m} reels</span></span></div>
            {s.rules.dailyFocusGoal > 0 && <div class="earn-row"><Icon name="target" size={16} />Missed focus goal<span class="reward"><span class="bad">−{p.missedGoalCoins * m}</span><span>−{p.missedGoalReels * m} reels</span></span></div>}
            {p.coachLockdown && <div class="earn-row"><Icon name="lock" size={16} />Missed checkpoint<span class="reward"><span class="bad">lockdown</span></span></div>}
            {p.breaksLost > 0 && <div class="earn-row"><Icon name="coffee" size={16} />Every miss<span class="reward"><span class="bad">−{p.breaksLost} min</span></span></div>}
          </div>
        </div>
        {m > 1 && <p class="small bad mt-s"><b>Repeat offences this week: the next penalty is ×{m}.</b></p>}
      </Panel>

      <Panel title="Shop" action={<Seg options={[{ value: 'seeds', label: 'Seeds' }, { value: 'protect', label: 'Protection' }, { value: 'themes', label: 'Themes' }]} value={shopTab} onChange={setShopTab} />}>
        <div key={shopTab} class="fade-in">
          {shopTab === 'seeds' && (
            <div class="seeds">
              {seeds.map((it, i) => {
                const id = it.id.slice(5);
                const own = !!it.disabled;
                return (
                  <div class={cls('seed', own && 'owned')} key={it.id} style={{ animationDelay: `${i * 0.03}s` }}>
                    <Tree seed={(i + 3) * 104729} species={id} minutes={70} size={80} />
                    <strong>{it.name}</strong>
                    {own ? <span class="tag good"><Icon name="check" size={12} /> Yours</span> : (
                      <Button small kind="ghost" icon="coin" disabled={w.coins < it.price} onClick={() => buy(it.id, it.name)}>{it.price}</Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {shopTab === 'protect' && (
            <div class="shop">
              {others.map((it) => (
                <div class={cls('shop-item', !!it.disabled && 'off')} key={it.id}>
                  <Icon name={it.kind === 'protect' ? 'shield' : 'reel'} size={20} />
                  <div class="grow">
                    <strong>{it.name}</strong>
                    <p class="muted small">{it.desc} {it.disabled ? `(${it.disabled})` : `${it.left} left today.`}</p>
                  </div>
                  <Button small kind="ghost" icon="coin" disabled={!!it.disabled || w.coins < it.price} onClick={() => buy(it.id, it.name)}>{it.price}</Button>
                </div>
              ))}
              <p class="muted small mt-s">Nothing here can switch a limit off or buy you out of a focus session or lockdown.</p>
            </div>
          )}
          {shopTab === 'themes' && (
            <div class="accents">
              {ACCENTS.map((a) => {
                const locked = w.level < a.level;
                return (
                  <button key={a.id} class={cls('accent', accent === a.id && 'on')} disabled={locked} onClick={() => { applyAccent(a.id); setAccent(a.id); haptic('tick'); }}>
                    <i style={{ background: locked ? 'var(--surface-3)' : a.main }} />
                    <span>{a.name}</span>
                    {locked && <span class="muted small">Level {a.level}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </Panel>

      <Panel title="History">
        <div class="ledger">
          {ledger.slice(0, moreHistory ? 100 : 10).map((e, i) => (
            <div class="ledger-row" key={i}>
              <span class="grow">{describe(e)}<span class="muted small block">{ago(e.ts)}</span></span>
              <span class="ledger-brk">{e.breaks ? `${e.breaks > 0 ? '+' : ''}${e.breaks} min` : ''}</span>
              <span class={cls('ledger-amt', e.coins > 0 && 'good', e.coins < 0 && 'bad', e.coins === 0 && 'muted')}>{e.coins > 0 ? '+' : ''}{e.coins}</span>
            </div>
          ))}
        </div>
        {ledger.length > 10 && <button class="link small mt-s" onClick={() => setMoreHistory(!moreHistory)}>{moreHistory ? 'Show less' : `Show all ${ledger.length}`}</button>}
      </Panel>
    </div>
  );
}
