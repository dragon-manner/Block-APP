import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { act, api, catalog, say, state } from '../api';
import { Button, Chips, Field, Icon, PageHead, Panel, Sheet, Stepper, Toggle } from '../components/ui';
import { haptic } from '../bridge';
import { categoryName, cls, distractingCategories, dur, plural, reelTotal, swatch, swatchText, targetInfo } from '../lib';
import { Gloop, gloopLevel } from '../components/Pip';
import type { Penalties, Rules } from '../types';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

// One tap for a whole set of consequences. Saved rules apply at once, except that during a focus
// round or a lockdown anything looser waits for it to end (server putRules), so picking Gentle
// mid-lockdown changes nothing until the lockdown is worked off.
const PRESETS: { id: string; name: string; sub: string; p: Penalties }[] = [
  { id: 'gentle', name: 'Gentle', sub: 'Small costs, no lockdowns', p: { overdueReels: 3, overdueCoins: 10, giveUpCoins: 5, giveUpReels: 2, missedGoalCoins: 10, missedGoalReels: 2, breaksLost: 5, escalate: false, lockdown: false, goalLockdown: false, coachLockdown: false, autoFocus: false } },
  { id: 'firm', name: 'Firm', sub: 'Overdue tasks lock down', p: { overdueReels: 5, overdueCoins: 15, giveUpCoins: 10, giveUpReels: 3, missedGoalCoins: 20, missedGoalReels: 5, breaksLost: 10, escalate: true, lockdown: true, goalLockdown: false, coachLockdown: false, autoFocus: false } },
  { id: 'harsh', name: 'Harsh', sub: 'Missed goals and checkpoints lock down', p: { overdueReels: 10, overdueCoins: 40, giveUpCoins: 25, giveUpReels: 5, missedGoalCoins: 40, missedGoalReels: 10, breaksLost: 20, escalate: true, lockdown: true, goalLockdown: true, coachLockdown: true, autoFocus: true } },
];
const samePenalties = (a: Penalties, b: Penalties) => (Object.keys(b) as (keyof Penalties)[]).every((k) => a[k] === b[k]);

export function Limits() {
  const s = state.value!;
  // Edit what will apply once the lock ends, so a queued loosening isn't silently overwritten.
  const base = s.pending ?? s.rules;
  const [r, setR] = useState<Rules>(clone(base));
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setR(clone(s.pending ?? s.rules)), [JSON.stringify(s.pending ?? s.rules)]);
  const dirty = JSON.stringify(r) !== JSON.stringify(base);
  const set = (fn: (x: Rules) => void) => setR((cur) => {
    const n = clone(cur);
    fn(n);
    return n;
  });

  const save = async () => {
    setBusy(true);
    const res = await act(() => api('PUT', '/rules', r));
    setBusy(false);
    if (res) {
      if (res.pending) alertPending(res.pendingFrom);
      else say('Saved. It applies now, on every device.', 'good');
    }
  };
  const [pendingNote, setPendingNote] = useState('');
  const alertPending = (from: string) => setPendingNote(from);

  const reelPresets = [0, 10, 20, 30, 50, 100];
  const [openId, setOpenId] = useState<string | null>(null);
  const [fine, setFine] = useState(false);
  const preset = PRESETS.find((pr) => samePenalties(r.penalties, pr.p));
  const toggleOpen = (id: string) => { haptic('tick'); setOpenId(openId === id ? null : id); };
  const used = (t: string) => {
    const l = s.enforce.limits.find((x) => x.target === t);
    return l ? l.others + l.mine : 0;
  };

  return (
    <div class="page">
      <PageHead title="Limits" sub="One rule set for every device. Changes apply the moment you save them." />
      {(pendingNote || s.pending) && (
        <Panel tone="lime">
          <p><b>Waiting for the {s.enforce.lockdown.active ? 'lockdown' : 'focus round'} to end.</b> Part of this loosens a rule, and nothing loosens while a {s.enforce.lockdown.active ? 'lockdown' : 'focus round'} is holding. It applies by itself the moment it ends.</p>
        </Panel>
      )}

      <div class="rules">
        <Rule id="reels" icon="reel" hue="#F07A45" title="Daily reels" open={openId === 'reels'} onToggle={toggleOpen}
          value={r.reelLimit === null ? 'Off' : r.reelLimit === 0 ? 'None at all' : `${r.reelLimit} a day`}
          sub={r.taper.enabled ? `Tapering ${r.taper.weeklyDrop}% a week to ${r.taper.goal}` : 'Phone and browsers share one count'}>
          <div class="gloop-preview">
            <Gloop level={gloopLevel(reelTotal(s.enforce), r.reelLimit)} size={84} />
            <p class="small muted">Gloop has eaten <b class="ember">{plural(reelTotal(s.enforce), 'reel')}</b> today. {r.reelLimit === null ? 'With no limit it never gets full.' : r.reelLimit === 0 ? 'At none, any reel at all fills it.' : `At ${r.reelLimit} it is full and reels close on every device.`}</p>
          </div>
          <Chips
            options={[...reelPresets.map((n) => ({ value: n, label: n === 0 ? 'None' : String(n) })), { value: -1, label: 'Off' }]}
            value={r.reelLimit === null ? -1 : reelPresets.includes(r.reelLimit) ? r.reelLimit : -2}
            onChange={(v: number) => set((x) => { x.reelLimit = v < 0 ? null : v; })}
          />
          {r.reelLimit !== null && <div class="row between mt"><span class="muted">Exact</span><Stepper value={r.reelLimit} onChange={(v) => set((x) => { x.reelLimit = v; })} min={0} max={500} step={5} suffix=" reels" /></div>}
          <Toggle on={r.taper.enabled} onChange={(v) => set((x) => { x.taper.enabled = v; if (!x.taper.weeklyDrop) x.taper.weeklyDrop = 20; if (!x.taper.goal) x.taper.goal = 10; })} label="Taper down each week" sub="Steps down on its own until it reaches your goal." />
          {r.taper.enabled && (
            <div class="pomo-grid">
              <div><span class="muted small">Weekly cut</span><Stepper value={r.taper.weeklyDrop} onChange={(v) => set((x) => { x.taper.weeklyDrop = v; })} min={5} max={60} step={5} suffix="%" /></div>
              <div><span class="muted small">Goal</span><Stepper value={r.taper.goal} onChange={(v) => set((x) => { x.taper.goal = v; })} min={0} max={200} step={5} /></div>
            </div>
          )}
        </Rule>

        <Rule id="apps" icon="clock" hue="#4C9AEF" title="App & site limits" open={openId === 'apps'} onToggle={toggleOpen}
          value={r.appLimits.length ? plural(r.appLimits.length, 'app') : 'None'}
          sub={r.appLimits.length ? r.appLimits.slice(0, 3).map((l) => `${targetInfo(l.target).name} ${l.minutes}m`).join(' · ') : 'One daily budget per app, across devices'}>
          <div class="limit-edit">
            {r.appLimits.map((l, i) => {
              const t = targetInfo(l.target);
              return (
                <div class="limit-edit-row" key={l.target}>
                  <span class="app-badge" style={{ background: swatch(l.target), color: swatchText(l.target) }}>{t.name.charAt(0)}</span>
                  <span class="grow">{t.name}<span class="muted small block">{dur(used(l.target))} used today</span></span>
                  <Stepper value={l.minutes} onChange={(v) => set((x) => { x.appLimits[i].minutes = v; })} min={0} max={720} step={5} suffix="m" />
                  <button class="icon-btn subtle" aria-label="Remove" onClick={() => set((x) => { x.appLimits.splice(i, 1); })}><Icon name="trash" size={16} /></button>
                </div>
              );
            })}
          </div>
          <Button small kind="ghost" icon="plus" onClick={() => setPicking(true)}>Add an app or site</Button>
          <span class="muted small">0 minutes blocks it all day. A YouTube limit covers the app, the site and any desktop client.</span>
        </Rule>

        <Rule id="quiet" icon="snow" hue="#A887F5" title="Quiet hours" open={openId === 'quiet'} onToggle={toggleOpen}
          value={r.quiet.enabled ? `${r.quiet.from} – ${r.quiet.to}` : 'Off'}
          sub={r.quiet.enabled ? [r.quiet.blockReels && 'reels', ...r.quiet.categories.map(categoryName)].filter(Boolean).join(', ').toLowerCase() + ' closed' : 'Close distractions every night'}>
          <Toggle on={r.quiet.enabled} onChange={(v) => set((x) => { x.quiet.enabled = v; if (!x.quiet.from) { x.quiet.from = '23:00'; x.quiet.to = '07:00'; } })} label="Every night" />
          {r.quiet.enabled && (
            <>
              <div class="row gap">
                <Field label="From"><input type="time" value={r.quiet.from} onInput={(e) => set((x) => { x.quiet.from = (e.target as HTMLInputElement).value; })} /></Field>
                <Field label="Until"><input type="time" value={r.quiet.to} onInput={(e) => set((x) => { x.quiet.to = (e.target as HTMLInputElement).value; })} /></Field>
              </div>
              <Toggle on={r.quiet.blockReels} onChange={(v) => set((x) => { x.quiet.blockReels = v; })} label="Close reels" />
              <Chips multi options={distractingCategories().map((c) => ({ value: c, label: categoryName(c) }))} value={r.quiet.categories} onChange={(v) => set((x) => { x.quiet.categories = v; })} />
            </>
          )}
        </Rule>

        <Rule id="focus" icon="focus" hue="#63BF7A" title="Focus & coach" open={openId === 'focus'} onToggle={toggleOpen}
          value={r.dailyFocusGoal ? `${r.dailyFocusGoal} min a day` : 'No goal'}
          sub={`Sessions block ${r.focusCategories.map(categoryName).join(', ').toLowerCase() || 'nothing'}`}>
          <div class="row between"><span>Daily goal<span class="muted small block">Hit it: +25 coins, +10 min. Miss it: see Consequences.</span></span><Stepper value={r.dailyFocusGoal} onChange={(v) => set((x) => { x.dailyFocusGoal = v; })} min={0} max={600} step={25} suffix="m" /></div>
          <Toggle on={r.penalties.coachLockdown} onChange={(v) => set((x) => { x.penalties.coachLockdown = v; })} label="Hold me to the coach's checkpoints" sub="30% of the goal by noon, 65% by 4 PM, 90% by 8 PM. Miss one and distractions lock on every device until a 25-minute session makes it up." />
          <Toggle on={r.penalties.autoFocus} onChange={(v) => set((x) => { x.penalties.autoFocus = v; })} label="Start focus for me if I ignore it" sub="Miss a checkpoint and every device reminds you. An hour later, if nothing has started, Canopy starts a strict session long enough to catch up." />
          <span class="muted small">A session blocks:</span>
          <Chips multi options={distractingCategories().map((c) => ({ value: c, label: categoryName(c) }))} value={r.focusCategories} onChange={(v) => set((x) => { x.focusCategories = v; })} />
        </Rule>

        <Rule id="cons" icon="lock" hue="#E5584F" title="Consequences" open={openId === 'cons'} onToggle={toggleOpen}
          value={preset?.name ?? 'Custom'}
          sub={`Overdue −${r.penalties.overdueCoins} · give up −${r.penalties.giveUpCoins} · missed goal −${r.penalties.missedGoalCoins}${r.penalties.lockdown ? ' · lockdowns on' : ''}`}>
          <div class="severity">
            {PRESETS.map((pr) => (
              <button key={pr.id} class={samePenalties(r.penalties, pr.p) ? 'on' : ''} onClick={() => { haptic('tick'); set((x) => { x.penalties = { ...pr.p }; }); }}>
                <b>{pr.name}</b>
                <span class="muted small">{pr.sub}</span>
              </button>
            ))}
          </div>
          <button class="link small" onClick={() => setFine(!fine)}>{fine ? 'Hide details' : 'Fine-tune'}</button>
          {fine && (
            <div class="fade-in stack">
              <Toggle on={r.penalties.escalate} onChange={(v) => set((x) => { x.penalties.escalate = v; })} label="Repeat offences cost more" sub="×2, then ×3, within 7 days." />
              <Toggle on={r.penalties.lockdown} onChange={(v) => set((x) => { x.penalties.lockdown = v; })} label="Lock down on overdue tasks" />
              <Toggle on={r.penalties.goalLockdown} onChange={(v) => set((x) => { x.penalties.goalLockdown = v; })} label="Lock down on a missed focus goal" />
              <div class="penalty-grid">
                <div><span class="muted small">Overdue: coins</span><Stepper value={r.penalties.overdueCoins} onChange={(v) => set((x) => { x.penalties.overdueCoins = v; })} max={200} step={5} /></div>
                <div><span class="muted small">Overdue: reels</span><Stepper value={r.penalties.overdueReels} onChange={(v) => set((x) => { x.penalties.overdueReels = v; })} max={50} /></div>
                <div><span class="muted small">Give up: coins</span><Stepper value={r.penalties.giveUpCoins} onChange={(v) => set((x) => { x.penalties.giveUpCoins = v; })} max={200} step={5} /></div>
                <div><span class="muted small">Give up: reels</span><Stepper value={r.penalties.giveUpReels} onChange={(v) => set((x) => { x.penalties.giveUpReels = v; })} max={50} /></div>
                <div><span class="muted small">Missed goal: coins</span><Stepper value={r.penalties.missedGoalCoins} onChange={(v) => set((x) => { x.penalties.missedGoalCoins = v; })} max={200} step={5} /></div>
                <div><span class="muted small">Missed goal: reels</span><Stepper value={r.penalties.missedGoalReels} onChange={(v) => set((x) => { x.penalties.missedGoalReels = v; })} max={50} /></div>
                <div><span class="muted small">Free time lost</span><Stepper value={r.penalties.breaksLost} onChange={(v) => set((x) => { x.penalties.breaksLost = v; })} max={60} step={5} suffix="m" /></div>
              </div>
            </div>
          )}
        </Rule>
      </div>

      <div class="save-bar" hidden={!dirty}>
        <span>Unsaved changes</span>
        <Button kind="ghost" small onClick={() => setR(clone(base))}>Discard</Button>
        <Button small disabled={busy} onClick={save}>Save</Button>
      </div>
      <TargetPicker open={picking} onClose={() => setPicking(false)} taken={r.appLimits.map((l) => l.target)} onPick={(t) => { set((x) => { x.appLimits.push({ target: t, minutes: 30 }); }); setPicking(false); }} />
    </div>
  );
}

/** One rule as a row: what it is now at a glance, its editor one tap away. */
function Rule({ id, icon, hue, title, value, sub, open, onToggle, children }: {
  id: string; icon: string; hue: string; title: string; value: string; sub: string; open: boolean; onToggle: (id: string) => void; children: ComponentChildren;
}) {
  return (
    <section class={cls('rule', open && 'open')} style={{ '--c': hue } as any}>
      <button class="rule-head" onClick={() => onToggle(id)} aria-expanded={open}>
        <span class="rule-icon"><Icon name={icon} size={20} /></span>
        <span class="grow">
          <span class="rule-title">{title}</span>
          <span class="muted small block">{sub}</span>
        </span>
        <span class="rule-value">{value}</span>
        <Icon name="chevR" size={18} class="rule-chev" />
      </button>
      <div class="rule-body"><div class="rule-inner">{children}</div></div>
    </section>
  );
}

function TargetPicker({ open, onClose, onPick, taken }: { open: boolean; onClose: () => void; onPick: (t: string) => void; taken: string[] }) {
  const [q, setQ] = useState('');
  const seen = state.value!.today.apps.map((a) => a.target);
  const list = useMemo(() => {
    const ids = Array.from(new Set([...catalog.value.targets.map((t) => t.id), ...seen]));
    return ids
      .filter((id) => !taken.includes(id))
      .map((id) => targetInfo(id, state.value!.today.apps.find((a) => a.target === id)?.name))
      .filter((t) => !q || t.name.toLowerCase().includes(q.toLowerCase()) || t.id.includes(q.toLowerCase()));
  }, [q, taken.join(), seen.join()]);
  return (
    <Sheet open={open} onClose={onClose} title="Limit an app or site">
      <input placeholder="Search" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      <div class="picker-list">
        {list.map((t) => (
          <button key={t.id} class="picker-row" onClick={() => onPick(t.id)}>
            <span class="app-badge" style={{ background: swatch(t.id), color: swatchText(t.id) }}>{t.name.charAt(0)}</span>
            <span class="grow">{t.name}</span>
            <span class="muted small">{categoryName(t.category)}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}
