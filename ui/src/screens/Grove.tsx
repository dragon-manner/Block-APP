import { useEffect, useMemo, useState } from 'preact/hooks';
import { act, api, say, state } from '../api';
import { haptic } from '../bridge';
import { go } from '../nav';
import { Button, Count, Icon, PageHead, Panel, Sheet } from '../components/ui';
import { Stat } from '../components/charts';
import { Forest, TIERS, WEATHER_WORDS, forestWeather, tierOf } from '../components/Forest';
import { skyFor } from '../components/Scene';
import { Tree, speciesFor, speciesName } from '../components/Tree';
import { cls, dur } from '../lib';
import type { Quest, SessionRow } from '../types';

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
    haptic('success');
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

export function Grove() {
  const s = state.value!;
  const [list, setList] = useState<SessionRow[] | null>(null);
  const thisWeek = weekOf(Date.now());
  const [week, setWeek] = useState(thisWeek);
  const [pick, setPick] = useState<SessionRow | null>(null);
  useEffect(() => {
    let live = true;
    api('GET', '/grove?days=371').then((d) => live && setList(d.sessions)).catch(() => {});
    return () => { live = false; };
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
  const forestQuests = s.quests.filter((q) => q.kind === 'weekly' && q.id.startsWith('forest'));

  return (
    <div class="page">
      <PageHead title="Grove" sub="Every finished session plants a tree; every week grows a forest. Bigger forests pay out free time." />
      <div class="kpis">
        <Stat label={week === thisWeek ? "This week" : "That week"} invert>{<Count value={grown.length} />}<small> trees</small></Stat>
        <Stat label="All time">{<Count value={s.stats.sessions} />}</Stat>
        <Stat label="Species grown" sub={`${s.species.filter((x) => x.owned).length} unlocked`}>{grownSpecies.size}<small>/{s.species.length}</small></Stat>
        <Stat label="Focused this week">{dur(grown.reduce((t, x) => t + x.minutes, 0) * 60)}</Stat>
      </div>

      <div class="forest">
        <Forest
          key={week} sessions={cur} seed={weekSeed(week)} onPick={setPick} sky={week === thisWeek ? skyFor() : 'day'}
          width={innerWidth >= 760 ? 640 : 420} height={innerWidth >= 760 ? 300 : 320}
          label={`${grown.length} trees, week of ${weekLabel(week)}. ${WEATHER_WORDS[forestWeather(grown.length, cur.length - grown.length, new Date().getMonth(), weekSeed(week), week === thisWeek && skyFor() === 'night')]}.`}
        />
        <div class="forest-head">
          <div>
            <span class="eyebrow">{week === thisWeek ? 'This week' : weekLabel(week)}</span>
            <div class="forest-tier">{tier.name}</div>
            <span class="forest-sub">{grown.length} {grown.length === 1 ? 'tree' : 'trees'}{cur.length > grown.length ? `, ${cur.length - grown.length} withered` : ''}{nextTier ? ` · ${nextTier.min - grown.length} more to ${nextTier.name.toLowerCase()}` : ''}</span>
            <span class="forest-sub">{WEATHER_WORDS[forestWeather(grown.length, cur.length - grown.length, new Date().getMonth(), weekSeed(week), week === thisWeek && skyFor() === 'night')]}</span>
          </div>
          <div class="week-nav">
            <button class="icon-btn subtle" onClick={() => setWeek(shiftWeek(week, -1))} aria-label="Previous week"><Icon name="chevL" size={18} /></button>
            <button class="icon-btn subtle" disabled={week >= thisWeek} onClick={() => setWeek(shiftWeek(week, 1))} aria-label="Next week"><Icon name="chevR" size={18} /></button>
          </div>
        </div>
      </div>

      {cur.length > grown.length && (
        <div class="withered-strip">
          <span><b>{cur.length - grown.length} withered</b> this week, shown as stumps: they don't count toward the forest.</span>
          {Object.entries(cur.filter((x) => x.status !== 'completed').reduce((m, x) => ({ ...m, [x.reason || 'gave up']: (m[x.reason || 'gave up'] ?? 0) + 1 }), {} as Record<string, number>)).map(([r, n]) => (
            <span key={r}>{n} × {r}</span>
          ))}
        </div>
      )}

      <div class="grid-2">
        <Panel title="This week's forest rewards" action={<button class="link small" onClick={() => go('rewards')}>All rewards</button>}>
          <div class="quest-list">{forestQuests.map((q) => <QuestRow key={q.id} q={q} />)}</div>
          {list && list.length === 0 && <Button class="mt" icon="focus" onClick={() => go('focus')}>Plant your first tree</Button>}
        </Panel>
        <Panel title="How trees grow">
          <ul class="rules-list">
            <li><b>Longer sessions grow bigger trees.</b> Some species only grow from long ones: Italian cypress and Japanese cherry at 45 minutes, Baobab at an hour, Coast redwood at 90, the Banyan at two hours.</li>
            <li><b>Levelling up unlocks species.</b> Others are seeds you buy with coins.</li>
            <li><b>Pick a species</b> when you start a session, or let the grove choose.</li>
            <li><b>Give up and it withers.</b> A stump stays in that week's forest, and it brings the weather in.</li>
          </ul>
        </Panel>
      </div>

      <Panel title="Past forests">
        <div class="week-grid">
          {weeks.slice(0, 16).map((w) => {
            const xs = byWeek.get(w) ?? [];
            const n = xs.filter((x) => x.status === 'completed').length;
            return (
              <button key={w} class={cls('week-card', w === week && 'on')} onClick={() => { setWeek(w); haptic('tick'); document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                <Forest compact sessions={xs} seed={weekSeed(w)} />
                <div>
                  <b>{n} {n === 1 ? 'tree' : 'trees'}</b>
                  <span class="muted small block">{w === thisWeek ? 'This week' : weekLabel(w)} · {tierOf(n).name}</span>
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
                <Tree seed={(i + 1) * 7919} species={sp.id} minutes={Math.max(60, sp.minMin)} size={76} />
                <strong>{sp.name}</strong>
                <span class="muted small">
                  {!sp.owned ? (sp.level ? `Level ${sp.level}` : `${sp.price} coins`) : got ? 'Grown' : 'Not grown yet'}
                  {sp.minMin ? ` · ${sp.minMin}+ min` : ''}
                </span>
              </div>
            );
          })}
        </div>
      </Panel>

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
