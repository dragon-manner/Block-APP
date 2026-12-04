import { useState } from 'preact/hooks';
import { act, api, say, state } from '../api';
import { haptic } from '../bridge';
import { go } from '../nav';
import { Button, Chips, Empty, Field, Icon, PageHead, Panel, Ring, Sheet, Stepper, useNow } from '../components/ui';
import { clock, cls, plural, when } from '../lib';
import { CoachHint } from '../components/Coach';
import type { Task } from '../types';

function at(daysAhead: number, h: number, m = 0) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

function quickDues() {
  const now = Date.now();
  const opts = [
    { label: 'In 1 hour', value: Math.ceil((now + 3600_000) / 300_000) * 300_000 },
    { label: 'Today 6 PM', value: at(0, 18) },
    { label: 'Tonight 11 PM', value: at(0, 23) },
    { label: 'Tomorrow 9 AM', value: at(1, 9) },
    { label: 'Tomorrow 6 PM', value: at(1, 18) },
  ].filter((o) => o.value > now + 5 * 60_000);
  return [{ label: 'No deadline', value: 0 }, ...opts];
}

function toLocalInput(ms: number) {
  const d = new Date(ms - new Date().getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

export function TaskRow({ t, compact }: { t: Task; compact?: boolean }) {
  const overdue = t.status === 'open' && t.due > 0 && t.due < Date.now();
  const debt = t.penalized && !t.debtCleared && t.status === 'open';
  const goal = t.kind === 'goal' || t.kind === 'coach';
  const [burst, setBurst] = useState(0);
  const toggle = async () => {
    haptic(t.status === 'open' ? 'success' : 'tap');
    if (t.status === 'open') {
      setBurst(Date.now());
      setTimeout(() => setBurst(0), 900);
    }
    const r = await act(() => api('PATCH', `/tasks/${t.id}`, { status: t.status === 'open' ? 'done' : 'open' }));
    if (r?.coins) say(r.coins > 0 ? `Done. +${r.coins} coins${r.breaks ? `, +${r.breaks} min free time` : ''}` : `${r.coins} coins`, r.coins > 0 ? 'good' : 'plain');
  };
  return (
    <div class={cls('task', t.status === 'done' && 'done', overdue && 'overdue')}>
      {goal && t.status === 'open' ? (
        <button class="check locked" onClick={() => go('focus')} aria-label="Work it off with a focus session" title="Clears with a 25-minute focus session"><Icon name="lock" size={14} /></button>
      ) : (
        <button class="check" onClick={toggle} aria-label={t.status === 'done' ? 'Mark not done' : 'Mark done'}>
          {t.status === 'done' && <Icon name="check" size={16} />}
          {burst > 0 && <span class="confetti" key={burst} aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <i key={i} style={{ '--a': `${i * 36}deg`, '--c': ['#FFB547', '#5BE3A6', '#A78BFA', '#60A5FA', '#FB7185'][i % 5] } as any} />)}</span>}
        </button>
      )}
      <div class="grow">
        <div class="task-title">{t.title}</div>
        <div class="task-meta">
          {goal ? <span class={t.status === 'open' ? 'bad' : ''}>{t.kind === 'coach' ? 'Missed a checkpoint' : 'Missed focus goal'} · clears with 25 focused minutes</span> : t.due > 0 && <span class={overdue ? 'bad' : ''}>{overdue ? 'Overdue · ' : ''}{when(t.due)}</span>}
          {!compact && !goal && <span>{plural(t.est, 'pomodoro')}</span>}
          {t.focusMin > 0 && <span>{t.focusMin}m focused</span>}
          {debt && <span class="tag bad"><Icon name="lock" size={12} /> lockdown</span>}
          {t.penalized && t.debtCleared && t.status === 'open' && <span class="tag">worked off</span>}
        </div>
      </div>
      {!compact && t.status === 'open' && (
        <button class="icon-btn" onClick={() => go('focus')} aria-label="Focus on this"><Icon name="focus" /></button>
      )}
    </div>
  );
}

export function Tasks() {
  const s = state.value!;
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const now = Date.now();
  const open = s.tasks.filter((t) => t.status === 'open');
  const overdue = open.filter((t) => t.due > 0 && t.due < now);
  const endOfToday = at(0, 23, 59);
  const today = open.filter((t) => t.due >= now && t.due <= endOfToday);
  const later = open.filter((t) => t.due > endOfToday);
  const someday = open.filter((t) => t.due === 0);
  const done = s.tasks.filter((t) => t.status === 'done');
  const p = s.rules.penalties;
  useNow(30_000);
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const doneToday = done.filter((t) => t.doneAt >= start.getTime()).length;
  const dueToday = overdue.length + today.length;
  const target = doneToday + dueToday;
  const nextDue = open.filter((t) => t.due > now).sort((a, b) => a.due - b.due)[0];
  const line = target === 0 ? (open.length ? 'Nothing due today. Get ahead on something.' : 'A clean slate. Add what matters next.')
    : doneToday >= target ? 'All clear for today. Plant a tree to celebrate?'
    : overdue.length ? `${plural(overdue.length, 'task')} overdue. Clear ${overdue.length > 1 ? 'them' : 'it'} first.`
    : doneToday === 0 ? 'Pick the smallest one and start. Momentum does the rest.'
    : doneToday / target < 0.5 ? 'Good start. Keep the chain going.'
    : 'Almost there. One more.';

  const group = (title: string, list: Task[], tone?: string) =>
    list.length > 0 && (
      <Panel title={`${title} · ${list.length}`} tone={tone as any}>
        <div class="task-list">
          {list.map((t) => (
            <div key={t.id} class="task-wrap" onDblClick={() => t.kind === '' && setEditing(t)}>
              <TaskRow t={t} />
              {t.status === 'open' && t.kind === '' && <button class="icon-btn subtle" onClick={() => setEditing(t)} aria-label="Edit"><Icon name="edit" size={16} /></button>}
            </div>
          ))}
        </div>
      </Panel>
    );

  return (
    <div class="page">
      <PageHead title="Tasks" sub="Deadlines with teeth. Finish on time for coins; miss one and it costs you." right={<Button icon="plus" onClick={() => setAdding(true)}>Add task</Button>} />
      <CoachHint />
      <section class="panel task-hero">
        <Ring value={doneToday} max={Math.max(1, target)} size={innerWidth < 520 ? 84 : 100} stroke={9} color="var(--lime)">
          <strong class="figure">{doneToday}<small>/{target}</small></strong>
        </Ring>
        <div class="grow">
          <span class="eyebrow">Today</span>
          <h2>{line}</h2>
          <div class="task-hero-meta">
            {nextDue && <span><Icon name="clock" size={14} /><span>Next due in <b>{clock(nextDue.due - now)}</b>: {nextDue.title}</span></span>}
            <span><Icon name="coin" size={14} /><span>On time pays <b>20 + 5/pomo</b> coins and <b>5 min</b> of free time per pomo</span></span>
          </div>
        </div>
      </section>
      {open.length === 0 && done.length === 0 && (
        <Panel><Empty icon="tasks" title="No tasks yet">Give each task a deadline. On time pays 20 coins plus 5 per pomodoro.</Empty></Panel>
      )}
      {group('Overdue', overdue, 'ember')}
      {group('Today', today)}
      {group('Coming up', later)}
      {group('Whenever', someday)}
      {group('Done recently', done)}
      <Panel title="How consequences work">
        <ul class="rules-list">
          <li><b>On time:</b> +20 coins and +5 per pomodoro estimated, plus 5 minutes of free time per pomodoro (up to 30). Late still pays 5 coins.</li>
          <li><b>Overdue:</b> −{p.overdueCoins} coins and −{plural(p.overdueReels, 'reel')} off today's allowance{p.breaksLost ? `, and ${p.breaksLost} minutes of free time` : ''}, once per task.</li>
          {p.escalate && <li><b>Repeat offences:</b> every overdue task, give-up or missed goal in the last 7 days raises the next penalty: ×2, then ×3.{s.wallet.offences > 1 && <span class="bad"> The next one is ×{s.wallet.offences}.</span>}</li>}
          {p.lockdown && <li><b>Lockdown:</b> while a task is overdue, distracting apps and sites are locked on every device. Finish it, or do 25 focused minutes to work it off.</li>}
          {s.rules.dailyFocusGoal > 0 && <li><b>Missed focus goal:</b> −{p.missedGoalCoins} coins and −{plural(p.missedGoalReels, 'reel')} the next day{p.goalLockdown ? ', and a lockdown until you make it up with a 25-minute session' : ''}. The day can't count as clean.</li>}
          {s.rules.dailyFocusGoal > 0 && <li><b>Coach checkpoints:</b> 30% of the focus goal by noon, 65% by 4 PM, 90% by 8 PM. Each one met pays 10 coins and 5 minutes of free time{p.coachLockdown ? '; each one missed locks distractions until a 25-minute session makes it up' : ''}.</li>}
          <li><b>Moving a deadline later</b> costs 10 coins (free for 10 minutes after you add it). An overdue task can't be moved or deleted.</li>
        </ul>
        <button class="link small" onClick={() => go('limits')}>Change consequences</button>
      </Panel>
      <TaskSheet open={adding} onClose={() => setAdding(false)} />
      {editing && <TaskSheet open task={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function TaskSheet({ open, onClose, task }: { open: boolean; onClose: () => void; task?: Task }) {
  const [title, setTitle] = useState(task?.title ?? '');
  const [notes, setNotes] = useState(task?.notes ?? '');
  const [due, setDue] = useState<number>(task ? task.due : at(0, 18) > Date.now() + 3600_000 ? at(0, 18) : at(1, 9));
  const [est, setEst] = useState(task?.est ?? 1);
  const [custom, setCustom] = useState(false);
  const qd = quickDues();
  const penalized = task?.penalized;

  const save = async (e: Event) => {
    e.preventDefault();
    if (!title.trim()) return;
    const body = { title, notes, due, est };
    const r = task
      ? await act(() => api('PATCH', `/tasks/${task.id}`, penalized ? { title, notes, est } : body))
      : await act(() => api('POST', '/tasks', body), 'Task added');
    if (r) {
      if (r.coins) say(`Deadline moved: ${r.coins} coins`, 'bad');
      onClose();
    }
  };
  const del = async () => {
    if (task && (await act(() => api('DELETE', `/tasks/${task.id}`), 'Deleted'))) onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} title={task ? 'Edit task' : 'New task'}>
      <form class="stack" onSubmit={save}>
        <Field label="What needs doing">
          <input autoFocus value={title} maxLength={200} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} placeholder="Finish the report draft" />
        </Field>
        {!penalized && (
          <Field label="Deadline">
            <Chips options={qd.map((q) => ({ value: q.value, label: q.label }))} value={qd.some((q) => q.value === due) && !custom ? due : -1} onChange={(v: number) => { setCustom(false); setDue(v); }} />
            <button type="button" class="link small" onClick={() => setCustom(true)}>{custom || !qd.some((q) => q.value === due) ? 'Custom:' : 'Pick a time…'}</button>
            {(custom || !qd.some((q) => q.value === due)) && (
              <input type="datetime-local" value={due ? toLocalInput(due) : ''} min={toLocalInput(Date.now())} onInput={(e) => setDue(new Date((e.target as HTMLInputElement).value).getTime() || 0)} />
            )}
          </Field>
        )}
        <div class="row between">
          <span>Estimate</span>
          <Stepper value={est} onChange={setEst} min={1} max={20} suffix={est === 1 ? ' pomodoro' : ' pomodoros'} />
        </div>
        <Field label="Notes">
          <textarea rows={3} value={notes} onInput={(e) => setNotes((e.target as HTMLTextAreaElement).value)} />
        </Field>
        {task && task.due > 0 && due > task.due && Date.now() - task.created > 600_000 && <p class="bad small">Moving the deadline later costs 10 coins.</p>}
        <div class="row gap">
          <Button type="submit" class="grow">{task ? 'Save' : 'Add task'}</Button>
          {task && <Button kind="danger" icon="trash" onClick={del} />}
        </div>
      </form>
    </Sheet>
  );
}
