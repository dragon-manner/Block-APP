import { act, api, state } from '../api';
import { haptic } from '../bridge';
import { go } from '../nav';
import { Button, Icon, Ring, useNow } from './ui';
import type { Coach } from '../types';
import { plural } from '../lib';

// The coach (server/coach.go), drawn rather than written: a ring for today's focus against the
// goal, one short line saying what to do next, and the day as a path with its three
// checkpoints. The server's sentences stay out of the way on purpose: a card full of "75
// minutes needed by 4 PM" read as a nagging robot, not as a plan.

const MOOD: Record<string, { label: string; color: string; icon: string }> = {
  locked: { label: 'Locked down', color: '#FF7A3D', icon: 'lock' },
  focusing: { label: 'Growing', color: '#86CF8F', icon: 'grove' },
  behind: { label: 'Behind pace', color: '#E6B45E', icon: 'bolt' },
  onTrack: { label: 'On track', color: '#C2DE5B', icon: 'target' },
  ahead: { label: 'Ahead', color: '#86CF8F', icon: 'trend' },
  done: { label: 'Goal done', color: '#86CF8F', icon: 'check' },
  rest: { label: 'Rest', color: '#8FB3C9', icon: 'coffee' },
};

export function moodOf(m: string) {
  return MOOD[m] ?? MOOD.onTrack;
}

const len = (m: number) => (m >= 60 ? `${m / 60 === Math.floor(m / 60) ? m / 60 : (m / 60).toFixed(1)}h` : `${m} min`);
const hourWord = (at: string) => {
  const h = Number(at.slice(0, 2));
  return h === 12 ? 'Noon' : h > 12 ? `${h - 12} PM` : `${h} AM`;
};

/** Short words for the coach's state, built from its numbers. */
export function coachLine(c: Coach): { title: string; sub: string } {
  const next = c.checkpoints.find((x) => x.status === 'next');
  const a = c.action;
  switch (c.mood) {
    case 'locked': return { title: 'Work off the lockdown', sub: 'One 25-minute session clears it.' };
    case 'focusing': return { title: 'Growing a tree', sub: `${c.focus} of ${c.goal} minutes today so far.` };
    case 'done': return { title: 'Goal done for today', sub: a.kind === 'break' ? 'You earned a break from your limits.' : 'Anything more is a bonus.' };
    case 'ahead': return { title: `Ahead of pace`, sub: next ? `Next checkpoint at ${hourWord(next.at)}.` : 'Keep the streak going.' };
    default:
      if (a.kind === 'task') return { title: 'Finish the overdue task', sub: 'Put a session on it now.' };
      return { title: `Next: ${len(a.minutes)} of focus`, sub: next ? `Keeps you on pace for ${hourWord(next.at)}.` : 'Closes out today\'s goal.' };
  }
}

export async function runCoachAction() {
  const a = state.value!.coach.action;
  if (a.kind === 'focus' || a.kind === 'task') {
    if (await act(() => api('POST', '/focus', { mode: 'focus', minutes: a.minutes, strict: true, taskId: a.taskId || 0 }))) {
      haptic('success');
      go('focus');
    }
  } else if (a.kind === 'break') {
    if (await act(() => api('POST', '/break', { minutes: a.minutes }), `App limits paused for ${a.minutes} minutes`)) haptic('success');
  }
}

// The day runs 8 AM to 10 PM on the path; the checkpoints sit where their hours fall on it.
const DAY_FROM = 8, DAY_TO = 22;
const along = (h: number) => Math.min(100, Math.max(0, ((h - DAY_FROM) / (DAY_TO - DAY_FROM)) * 100));

/** The three checkpoints as small pills, not a timeline across the card: the path took a third
 *  of Today's height to say three things. */
function Checkpoints({ c }: { c: Coach }) {
  return (
    <div class="cp-row" aria-label="Today's checkpoints">
      {c.checkpoints.map((cp) => (
        <span key={cp.at} class={`cp ${cp.status}`} title={`${cp.have} of ${cp.need} focused minutes by ${hourWord(cp.at)}`}>
          <i>{cp.status === 'met' ? '✓' : cp.status === 'missed' ? '–' : ''}</i>
          {hourWord(cp.at)} <small>{cp.need}m</small>
        </span>
      ))}
    </div>
  );
}

export function DayPath({ c }: { c: Coach }) {
  const d = new Date();
  const now = along(d.getHours() + d.getMinutes() / 60);
  return (
    <div class="day-path" aria-label="Today's checkpoints">
      <div class="rail" />
      <div class="done" style={{ width: `${now}%` }} />
      {c.checkpoints.map((cp) => (
        <div key={cp.at} class={`stop ${cp.status}`} style={{ left: `${along(Number(cp.at.slice(0, 2)))}%` }} title={`${cp.have} of ${cp.need} focused minutes by ${hourWord(cp.at)}`}>
          <i>{cp.status === 'met' ? '✓' : cp.status === 'missed' ? '✕' : ''}</i>
          <span>{hourWord(cp.at)}</span>
          <small>{cp.need}m</small>
        </div>
      ))}
      <div class="now" style={{ left: `${now}%` }} />
    </div>
  );
}

export function NextStep() {
  const c = state.value?.coach;
  if (!c) return null;
  const m = moodOf(c.mood);
  const line = coachLine(c);
  return (
    <section class="panel next" style={{ '--mood': m.color } as any}>
      <Ring value={c.focus} max={Math.max(1, c.goal)} size={innerWidth < 640 ? 84 : 104} stroke={innerWidth < 640 ? 9 : 10} color={m.color}>
        <b>{c.focus}</b>
        <span>of {c.goal} min</span>
      </Ring>
      <div style={{ minWidth: 0 }}>
        <span class="next-mood"><i />{m.label}</span>
        <h2>{line.title}</h2>
        <p class="next-sub">{line.sub}</p>
        <WarningStrip />
        {c.exams?.length > 0 && (
          <div class="next-tags">
            {c.exams?.slice(0, 2).map((x) => <span key={x.id} class="next-tag"><Icon name="star" size={13} /> {x.title} in {plural(x.daysLeft, 'day')}</span>)}
          </div>
        )}
        <div class="next-actions">
          {c.action.kind !== 'none' && (
            <Button icon={c.action.kind === 'break' ? 'coffee' : 'play'} onClick={runCoachAction}>
              {c.action.kind === 'break' ? `Take ${c.action.minutes} min` : `Start ${len(c.action.minutes)}`}
            </Button>
          )}
          <Button kind="ghost" onClick={() => go('focus')}>{c.mood === 'focusing' ? 'Open' : innerWidth < 640 ? 'More' : 'Other lengths'}</Button>
        </div>
      </div>
      <Checkpoints c={c} />
    </section>
  );
}

/** The warning ladder (server coach.go): what was missed, which warning this is, and when the
 *  coach starts focus by itself. Shown on Today and Tasks until a session is started. */
export function WarningStrip() {
  const n = state.value?.enforce.nudge;
  useNow(30000);
  if (!n || n.level >= 3 || (n.at && n.at <= Date.now())) return null;
  const last = n.level === 2;
  return (
    <div class={`warn-strip ${last ? 'last' : ''}`} role="status">
      <span class="warn-pips" aria-hidden="true"><i class="on" /><i class={last ? 'on' : ''} /></span>
      <span class="grow">
        <b>{n.at ? (last ? 'Last reminder' : 'Reminder 1 of 2') : n.title}</b>{' '}
        <span>{n.body}</span>
      </span>
      {n.at > 0 && <span class="warn-at"><Icon name="lock" size={13} /> {new Date(n.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>}
    </div>
  );
}

/** The coach in one row, for Tasks. */
export function CoachHint() {
  const c = state.value?.coach;
  if (!c || c.mood === 'focusing' || c.action.kind === 'none') return null;
  const m = moodOf(c.mood);
  const line = coachLine(c);
  return (
    <div class="coach-hint" style={{ '--mood': m.color } as any}>
      <span class="hint-icon"><Icon name={m.icon} size={17} /></span>
      <span class="grow"><b>{line.title}</b> <span class="muted">{line.sub}</span></span>
      <Button small onClick={runCoachAction}>{c.action.kind === 'break' ? `Take ${c.action.minutes} min` : `Start ${len(c.action.minutes)}`}</Button>
    </div>
  );
}
