import { useEffect, useState } from 'preact/hooks';
import { act, api, say, serverNow, state } from '../api';
import { haptic } from '../bridge';
import { go } from '../nav';
import { Button, Chips, Count, Icon, PageHead, Panel, Ring, useNow } from '../components/ui';
import { Tree } from '../components/Tree';
import { ago, clock, cls, plural } from '../lib';
import { ACCENTS, applyAccent, currentAccent } from './accent';
import { QuestRow } from './Grove';

type Entry = { ts: number; coins: number; xp: number; breaks: number; reason: string; ref: string };

function describe(e: Entry) {
  let ref: any = {};
  try { ref = JSON.parse(e.ref); } catch {}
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
    default:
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
    <Panel class="panel-invert" title="Free time">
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

export function Rewards() {
  const s = state.value!;
  const w = s.wallet;
  const [ledger, setLedger] = useState<Entry[]>([]);
  const [accent, setAccent] = useState(currentAccent());
  const [questTab, setQuestTab] = useState<'daily' | 'weekly'>('daily');
  const [shopTab, setShopTab] = useState<'seeds' | 'protect' | 'themes'>('seeds');
  const [moreHistory, setMoreHistory] = useState(false);
  useEffect(() => {
    api('GET', '/ledger').then((d) => setLedger(d.entries)).catch(() => {});
  }, [w.coins, w.xp, w.breaks]);

  const st = s.stats;
  const owned = s.species.filter((x) => x.owned).length;
  const badges = [
    { name: 'First tree', got: st.sessions >= 1, hint: 'Finish a session' },
    { name: 'Copse', got: st.sessions >= 10, hint: '10 trees' },
    { name: 'Woodland', got: st.sessions >= 50, hint: '50 trees' },
    { name: 'Old growth', got: st.sessions >= 200, hint: '200 trees' },
    { name: 'Ten hours', got: st.focusMinutes >= 600, hint: '600 focused min' },
    { name: 'Hundred hours', got: st.focusMinutes >= 6000, hint: '6,000 focused min' },
    { name: 'Closer', got: st.tasksDone >= 10, hint: '10 tasks done' },
    { name: 'Finisher', got: st.tasksDone >= 100, hint: '100 tasks done' },
    { name: 'Steady week', got: w.bestStreak >= 7, hint: '7-day streak' },
    { name: 'Steady month', got: w.bestStreak >= 30, hint: '30-day streak' },
    { name: 'Botanist', got: owned >= 10, hint: '10 species' },
    { name: 'No regrets', got: st.sessions >= 20 && st.withered === 0, hint: '20 trees, none withered' },
  ];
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

  return (
    <div class="page">
      <PageHead title="Rewards" sub="Do the work, earn the time. Trees and finished tasks fill your free-time bank; misses drain it." />

      <div class="reward-hero">
        <BreakCard />
        <div class="wallet" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div class="w-coins"><Icon name="coin" size={22} /><strong><Count value={w.coins} /></strong><span class="muted small">coins</span></div>
          <div class="w-streak"><Icon name="flame" size={22} /><strong><Count value={w.streak} /></strong><span class="muted small">day streak · best {w.bestStreak}{w.freezes ? ` · ${w.freezes} freeze${w.freezes > 1 ? 's' : ''}` : ''}</span></div>
          <div class="w-level" style={{ gridColumn: '1 / -1' }}>
            <div class="row between"><b>Level {w.level}</b><span class="muted small">{w.xp} / {w.levelNext} XP</span></div>
            <div class="meter"><div class="meter-fill" style={{ width: `${progress * 100}%`, background: 'var(--gold)' }} /></div>
            <span class="muted small">{nextUnlock ? `Level ${nextUnlock.level} unlocks the ${nextUnlock.name}.` : 'Every level-locked species is yours.'}</span>
          </div>
        </div>
      </div>

      <Panel title="Quests" action={
        <Chips options={[{ value: 'daily', label: <>Today{ready('daily') ? <em class="dot-count">{ready('daily')}</em> : null}</> }, { value: 'weekly', label: <>This week{ready('weekly') ? <em class="dot-count">{ready('weekly')}</em> : null}</> }]} value={questTab} onChange={setQuestTab} />
      }>
        <div class="quest-list" key={questTab}>{quests.map((q) => <QuestRow key={q.id} q={q} />)}</div>
      </Panel>

      <Panel title="Earn & lose" action={<button class="link small" onClick={() => go('limits')}>Change consequences</button>}>
        <div class="earn-lose">
          <div class="earn-col">
            <div class="earn-row"><Icon name="focus" size={17} />25 focused minutes<span class="reward"><span>+25</span><span class="good">+5 min</span></span></div>
            <div class="earn-row"><Icon name="tasks" size={17} />A task on time<span class="reward"><span>+20</span><span class="good">+5 min/pomo</span></span></div>
            <div class="earn-row"><Icon name="target" size={17} />Daily focus goal<span class="reward"><span>+25</span><span class="good">+10 min</span></span></div>
            <div class="earn-row"><Icon name="star" size={17} />A clean day<span class="reward"><span>+20</span><span class="good">+10 min</span></span></div>
          </div>
          <div class="earn-col lose">
            <div class="earn-row"><Icon name="clock" size={17} />Overdue task<span class="reward"><span class="bad">−{p.overdueCoins * m}</span><span>−{p.overdueReels * m} reels</span></span></div>
            <div class="earn-row"><Icon name="close" size={17} />Giving up<span class="reward"><span class="bad">−{p.giveUpCoins * m}</span><span>−{p.giveUpReels * m} reels</span></span></div>
            {s.rules.dailyFocusGoal > 0 && <div class="earn-row"><Icon name="target" size={17} />Missed focus goal<span class="reward"><span class="bad">−{p.missedGoalCoins * m}</span><span>−{p.missedGoalReels * m} reels</span></span></div>}
            {p.breaksLost > 0 && <div class="earn-row"><Icon name="coffee" size={17} />Every miss<span class="reward"><span class="bad">−{p.breaksLost} min</span></span></div>}
          </div>
        </div>
        {m > 1 && <p class="small bad mt-s"><b>Repeat offences this week: the next penalty is ×{m}.</b></p>}
      </Panel>

      <Panel title="Shop" action={<Chips options={[{ value: 'seeds', label: 'Seeds' }, { value: 'protect', label: 'Protection' }, { value: 'themes', label: 'Themes' }]} value={shopTab} onChange={setShopTab} />}>
        <div key={shopTab} class="fade-in">
          {shopTab === 'seeds' && (
            <div class="seeds">
              {seeds.map((it, i) => {
                const id = it.id.slice(5);
                const own = !!it.disabled;
                return (
                  <div class={cls('seed', own && 'owned')} key={it.id} style={{ animationDelay: `${i * 0.04}s` }}>
                    <Tree class="sway-solo" seed={(i + 3) * 104729} species={id} minutes={70} size={84} />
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
                  <Icon name={it.kind === 'protect' ? 'shield' : 'reel'} size={22} />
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
                    <i style={{ background: locked ? 'var(--ink-700)' : a.main }} />
                    <span>{a.name}</span>
                    {locked && <span class="muted small">Lv {a.level}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </Panel>

      <div class="grid-2">
        <Panel title="Milestones" action={<span class="muted small">{badges.filter((b) => b.got).length} of {badges.length}</span>}>
          <div class="badges">
            {badges.map((b, i) => (
              <div class={cls('badge-card', b.got && 'got')} key={b.name} title={b.hint} style={{ animationDelay: `${i * 0.03}s` }}>
                <Icon name={b.got ? 'rewards' : 'lock'} size={20} />
                <strong>{b.name}</strong>
                <span class="muted small">{b.hint}</span>
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="History">
          <div class="ledger">
            {ledger.slice(0, moreHistory ? 100 : 8).map((e, i) => (
              <div class="ledger-row" key={i}>
                <span class="grow">{describe(e)}<span class="muted small block">{ago(e.ts)}</span></span>
                <span class="ledger-brk">{e.breaks ? `${e.breaks > 0 ? '+' : ''}${e.breaks} min` : ''}</span>
                <span class={cls('ledger-amt', e.coins > 0 && 'good', e.coins < 0 && 'bad', e.coins === 0 && 'muted')}>{e.coins > 0 ? '+' : ''}{e.coins}</span>
              </div>
            ))}
          </div>
          {ledger.length > 8 && <button class="link small mt-s" onClick={() => setMoreHistory(!moreHistory)}>{moreHistory ? 'Show less' : `Show all ${ledger.length}`}</button>}
        </Panel>
      </div>
    </div>
  );
}
