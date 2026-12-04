import { act, api, state } from '../api';
import { haptic } from '../bridge';
import { go } from '../nav';
import { Button, Icon } from './ui';
import { cls, dur } from '../lib';

// The coach's voice (server/coach.go): what to do right now, and the three checkpoints the day
// is judged at. Shown on Today in full and on Focus and Tasks as one line.

const MOOD: Record<string, { label: string; color: string; icon: string }> = {
  locked: { label: 'Locked down', color: 'var(--bad)', icon: 'lock' },
  focusing: { label: 'In a session', color: 'var(--good)', icon: 'focus' },
  behind: { label: 'Behind pace', color: 'var(--ember)', icon: 'bolt' },
  onTrack: { label: 'On track', color: 'var(--lime)', icon: 'target' },
  ahead: { label: 'Ahead of pace', color: 'var(--good)', icon: 'trend' },
  done: { label: 'Goal done', color: 'var(--good)', icon: 'check' },
  rest: { label: 'Rest', color: 'var(--steel)', icon: 'coffee' },
};

export function moodOf(m: string) {
  return MOOD[m] ?? MOOD.onTrack;
}

export async function runCoachAction() {
  const c = state.value!.coach;
  const a = c.action;
  if (a.kind === 'focus' || a.kind === 'task') {
    if (await act(() => api('POST', '/focus', { mode: 'focus', minutes: a.minutes, strict: true, taskId: a.taskId || 0 }))) {
      haptic('success');
      go('focus');
    }
  } else if (a.kind === 'break') {
    if (await act(() => api('POST', '/break', { minutes: a.minutes }), `App limits paused for ${a.minutes} minutes`)) haptic('success');
  }
}

const hourLabel = (at: string) => {
  const h = Number(at.slice(0, 2));
  return h === 12 ? '12 PM' : h > 12 ? `${h - 12} PM` : `${h} AM`;
};

export function CoachCard() {
  const s = state.value!;
  const c = s.coach;
  if (!c) return null;
  const m = moodOf(c.mood);
  const scoreColor = (v: number) => (v < 0 ? 'var(--surface-3)' : v >= 70 ? 'var(--good)' : v >= 45 ? 'var(--lime)' : 'var(--ember)');
  return (
    <section class="panel coach" style={{ '--mood': m.color } as any}>
      <div>
        <span class="coach-mood"><Icon name={m.icon} size={14} /> {m.label}</span>
        <h2>{c.headline}</h2>
        <p class="coach-detail">{c.detail}</p>
        <div class="coach-actions">
          {c.action.kind !== 'none' && (
            <Button icon={c.action.kind === 'break' ? 'coffee' : 'play'} onClick={runCoachAction}>{c.action.label}</Button>
          )}
          {c.action.kind !== 'none' && c.mood !== 'locked' && <Button kind="ghost" onClick={() => go('focus')}>Choose another</Button>}
          {c.mood === 'focusing' && <Button kind="ghost" icon="focus" onClick={() => go('focus')}>Open the session</Button>}
        </div>
      </div>
      <div class="coach-score">
        <div title="Today so far, judged against the pace the goal needs by now">
          <b style={{ color: scoreColor(c.score) }}>{c.score}</b>
          <span>Today</span>
        </div>
        <div title="The average of the last 7 days">
          <b>{c.weekScore < 0 ? '–' : c.weekScore}</b>
          <span class="coach-days" aria-label="Last 7 days">
            {c.days.map((d) => <i key={d.date} style={{ height: `${Math.max(8, d.score < 0 ? 8 : d.score)}%`, background: scoreColor(d.score) }} title={`${d.date}: ${d.score < 0 ? 'no data' : d.score}`} />)}
          </span>
          <span>Last 7 days</span>
        </div>
      </div>
      <div class="checkpoints">
        {c.checkpoints.map((cp) => (
          <div key={cp.at} class={cls('cp', cp.status)}>
            <div class="cp-top"><span>{cp.at === '12:00' ? 'Noon' : hourLabel(cp.at)}</span><span>{cp.status === 'met' ? 'Met' : cp.status === 'missed' ? 'Missed' : cp.status === 'next' ? 'Next' : 'Later'}</span></div>
            <div class="meter"><div class="meter-fill" style={{ width: `${Math.min(100, (cp.have / Math.max(1, cp.need)) * 100)}%`, background: cp.status === 'missed' ? 'var(--bad)' : cp.have >= cp.need ? 'var(--good)' : 'var(--mood)' }} /></div>
            <small>{Math.min(cp.have, cp.need)} / {cp.need} min</small>
          </div>
        ))}
      </div>
      {!c.goalSet && <p class="muted small" style={{ gridColumn: '1 / -1', margin: 0 }}>No daily focus goal yet, so these checkpoints are only advice. <button class="link" onClick={() => go('limits')}>Set one</button></p>}
      {c.goalSet && !c.lockdown && <p class="muted small" style={{ gridColumn: '1 / -1', margin: 0 }}>Met checkpoints pay 10 coins and 5 minutes of free time. <button class="link" onClick={() => go('limits')}>Make a missed one lock distractions</button></p>}
    </section>
  );
}

/** One line of the coach, for pages where the full card would be too much. */
export function CoachHint({ onUse }: { onUse?: (minutes: number) => void }) {
  const c = state.value?.coach;
  if (!c || c.mood === 'focusing' || c.action.kind === 'none') return null;
  const m = moodOf(c.mood);
  return (
    <div class="coach-hint" style={{ borderLeft: `3px solid ${m.color}` }}>
      <Icon name={m.icon} size={16} />
      <span class="grow"><b>{c.headline}</b> <span class="muted">{dur(c.focus * 60)} focused today.</span></span>
      {(c.action.kind === 'focus' || c.action.kind === 'task') && onUse ? (
        <Button small kind="ghost" onClick={() => onUse(c.action.minutes)}>Use {c.action.minutes >= 60 ? `${c.action.minutes / 60}h` : `${c.action.minutes}m`}</Button>
      ) : (
        <Button small kind="ghost" onClick={runCoachAction}>{c.action.label}</Button>
      )}
    </div>
  );
}
