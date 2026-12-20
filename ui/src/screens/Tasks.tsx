import { useState } from 'preact/hooks';
import { act, api, say, state } from '../api';
import { haptic } from '../bridge';
import { celebrate, originOf } from '../fx';
import { go } from '../nav';
import { Button, Chips, Empty, Field, Icon, PageHead, Panel, Ring, Sheet, Stepper, useNow } from '../components/ui';
import { clock, cls, plural, when } from '../lib';
import { CoachHint, WarningStrip } from '../components/Coach';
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
  const toggle = async (ev?: Event) => {
    if (t.status === 'open') celebrate(originOf(ev));
    else haptic('tap');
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
          {burst > 0 && <span class="confetti" key={burst} aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <i key={i} style={{ '--a': `${i * 36}deg`, '--c': ['#E6B45E', '#9CCB7E', '#B3A1DB', '#8DB3D3', '#E2907F'][i % 5] } as any} />)}</span>}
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
  const [editing, setEditing] = useState<Task | null>(null);
  const now = Date.now();
  const exams = s.tasks.filter((t) => t.kind === 'exam' && t.status === 'open').sort((a, b) => a.due - b.due);
  const open = s.tasks.filter((t) => t.status === 'open' && t.kind !== 'exam');
  const overdue = open.filter((t) => t.due > 0 && t.due < now);
  const endOfToday = at(0, 23, 59);
  const today = open.filter((t) => t.due >= now && t.due <= endOfToday);
  const later = open.filter((t) => t.due > endOfToday);
  const someday = open.filter((t) => t.due === 0);
  const done = s.tasks.filter((t) => t.status === 'done' && t.kind !== 'exam');
  const [adding, setAdding] = useState<{ kind: '' | 'exam'; due?: number } | null>(null);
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
      <PageHead title="Tasks" sub="Deadlines with teeth. Finish on time for coins; miss one and it costs you." right={<div class="row gap"><Button kind="ghost" icon="star" onClick={() => setAdding({ kind: 'exam', due: at(7, 9) })}>Add exam</Button><Button icon="plus" onClick={() => setAdding({ kind: '' })}>Add task</Button></div>} />
      <WarningStrip />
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
        <Panel><Empty pip="happy" title="No tasks yet">Give each task a deadline. On time pays 20 coins plus 5 per pomodoro.</Empty></Panel>
      )}
      <CalendarPanel tasks={s.tasks} onAdd={(kind, due) => setAdding({ kind, due })} onEdit={setEditing} />
      {exams.length > 0 && <ExamsPanel exams={exams} onEdit={setEditing} />}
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
      {adding && <TaskSheet open kind={adding.kind} initialDue={adding.due} onClose={() => setAdding(null)} />}
      {editing && <TaskSheet open task={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function TaskSheet({ open, onClose, task, kind = task?.kind === 'exam' ? 'exam' : '', initialDue }: { open: boolean; onClose: () => void; task?: Task; kind?: '' | 'exam'; initialDue?: number }) {
  const exam = kind === 'exam';
  const [title, setTitle] = useState(task?.title ?? '');
  const [notes, setNotes] = useState(task?.notes ?? '');
  const [due, setDue] = useState<number>(task ? task.due : initialDue ?? (at(0, 18) > Date.now() + 3600_000 ? at(0, 18) : at(1, 9)));
  const [est, setEst] = useState(task?.est ?? 1);
  // An exam's study is asked in hours and stored as 25-minute sessions (server: est).
  const [hours, setHours] = useState(task && exam ? Math.round((task.est * 25) / 60) : 10);
  const [custom, setCustom] = useState(false);
  const qd = quickDues();
  const penalized = task?.penalized;

  const save = async (e: Event) => {
    e.preventDefault();
    if (!title.trim()) return;
    const body = exam ? { title, notes, due, est: Math.ceil((hours * 60) / 25), kind: 'exam' } : { title, notes, due, est };
    const r = task
      ? await act(() => api('PATCH', `/tasks/${task.id}`, penalized ? { title, notes, est } : body))
      : await act(() => api('POST', '/tasks', body), exam ? 'Exam added: the coach plans for it' : 'Task added');
    if (r) {
      if (r.coins) say(`Deadline moved: ${r.coins} coins`, 'bad');
      onClose();
    }
  };
  const del = async () => {
    if (task && (await act(() => api('DELETE', `/tasks/${task.id}`), 'Deleted'))) onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} title={exam ? (task ? 'Edit exam' : 'New exam') : task ? 'Edit task' : 'New task'}>
      <form class="stack" onSubmit={save}>
        <Field label={exam ? 'Which exam' : 'What needs doing'}>
          <input autoFocus value={title} maxLength={200} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} placeholder={exam ? 'Maths final' : 'Finish the report draft'} />
        </Field>
        {exam && (
          <>
            <Field label="When">
              <input type="datetime-local" value={due ? toLocalInput(due) : ''} min={toLocalInput(Date.now())} onInput={(e) => setDue(new Date((e.target as HTMLInputElement).value).getTime() || 0)} />
            </Field>
            <div class="row between">
              <span>Study it needs<span class="muted small block">Spread over the days left; the coach raises your daily goal to fit.</span></span>
              <Stepper value={hours} onChange={setHours} min={1} max={100} suffix=" h" />
            </div>
          </>
        )}
        {!exam && !penalized && (
          <Field label="Deadline">
            <Chips options={qd.map((q) => ({ value: q.value, label: q.label }))} value={qd.some((q) => q.value === due) && !custom ? due : -1} onChange={(v: number) => { setCustom(false); setDue(v); }} />
            <button type="button" class="link small" onClick={() => setCustom(true)}>{custom || !qd.some((q) => q.value === due) ? 'Custom:' : 'Pick a time…'}</button>
            {(custom || !qd.some((q) => q.value === due)) && (
              <input type="datetime-local" value={due ? toLocalInput(due) : ''} min={toLocalInput(Date.now())} onInput={(e) => setDue(new Date((e.target as HTMLInputElement).value).getTime() || 0)} />
            )}
          </Field>
        )}
        {!exam && <div class="row between">
          <span>Estimate</span>
          <Stepper value={est} onChange={setEst} min={1} max={20} suffix={est === 1 ? ' pomodoro' : ' pomodoros'} />
        </div>}
        <Field label="Notes">
          <textarea rows={3} value={notes} onInput={(e) => setNotes((e.target as HTMLTextAreaElement).value)} />
        </Field>
        {task && task.due > 0 && due > task.due && Date.now() - task.created > 600_000 && <p class="bad small">Moving the deadline later costs 10 coins.</p>}
        <div class="row gap">
          <Button type="submit" class="grow">{task ? 'Save' : exam ? 'Add exam' : 'Add task'}</Button>
          {task && <Button kind="danger" icon="trash" onClick={del} />}
        </div>
      </form>
    </Sheet>
  );
}

// ---- Calendar ----------------------------------------------------------------------------------

const dayKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

/** A month of deadlines and exams. Tap a day to see it and to put something on it. */
function CalendarPanel({ tasks, onAdd, onEdit }: { tasks: Task[]; onAdd: (kind: '' | 'exam', due: number) => void; onEdit: (t: Task) => void }) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [month, setMonth] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const [picked, setPicked] = useState(today.getTime());
  const first = new Date(month);
  const lead = (first.getDay() + 6) % 7; // Monday first
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const byDay = new Map<string, Task[]>();
  for (const t of tasks) if (t.due > 0 && t.kind !== 'goal' && t.kind !== 'coach') {
    const k = dayKey(t.due);
    byDay.set(k, [...(byDay.get(k) ?? []), t]);
  }
  const cells = Array.from({ length: lead + days }, (_, i) => (i < lead ? null : new Date(month.getFullYear(), month.getMonth(), i - lead + 1)));
  const sel = byDay.get(dayKey(picked)) ?? [];
  const pickedDate = new Date(picked);
  const isPast = picked < today.getTime();
  return (
    <Panel title="Calendar" action={
      <div class="row gap">
        <button class="icon-btn subtle" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><Icon name="chevL" size={18} /></button>
        <b style={{ minWidth: 118, textAlign: 'center' }}>{month.toLocaleDateString([], { month: 'long', year: 'numeric' })}</b>
        <button class="icon-btn subtle" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><Icon name="chevR" size={18} /></button>
      </div>
    }>
      <div class="cal-wrap">
      <div class="month">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={'h' + i} class="month-head">{d}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={i} />;
          const list = byDay.get(dayKey(d.getTime())) ?? [];
          const exam = list.some((t) => t.kind === 'exam');
          const late = list.some((t) => t.status === 'open' && t.kind === '' && t.due < Date.now());
          return (
            <button key={i} class={cls('month-day', d.getTime() === today.getTime() && 'today', d.getTime() === picked && 'on', exam && 'exam', d < today && 'past')} onClick={() => { haptic('tick'); setPicked(d.getTime()); }}>
              <span>{d.getDate()}</span>
              <i class="dots">{list.slice(0, 3).map((t) => <b key={t.id} class={t.kind === 'exam' ? 'x' : t.status === 'done' ? 'd' : late ? 'l' : 'o'} />)}</i>
            </button>
          );
        })}
      </div>
      <div class="day-list">
        <div class="row between wrap" style={{ gap: 8 }}>
          <b>{pickedDate.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</b>
          {!isPast && (
            <div class="row gap">
              <Button small kind="ghost" icon="star" onClick={() => onAdd('exam', new Date(picked).setHours(9, 0, 0, 0))}>Exam</Button>
              <Button small icon="plus" onClick={() => onAdd('', Math.max(Date.now() + 3600_000, new Date(picked).setHours(18, 0, 0, 0)))}>Task</Button>
            </div>
          )}
        </div>
        {sel.length === 0 ? <p class="muted small mt-s">Nothing on this day.</p> : (
          <div class="task-list mt-s">
            {sel.map((t) => t.kind === 'exam'
              ? <button key={t.id} class="exam-row" onClick={() => onEdit(t)}><Icon name="star" size={16} /><span class="grow"><b>{t.title}</b><span class="muted small block">Exam · {when(t.due)} · {Math.round((t.est * 25) / 60)} h of study planned</span></span></button>
              : <TaskRow key={t.id} t={t} />)}
          </div>
        )}
      </div>
      </div>
    </Panel>
  );
}

/** Exams coming up, and how far the study for each has got. */
function ExamsPanel({ exams, onEdit }: { exams: Task[]; onEdit: (t: Task) => void }) {
  const plans = state.value?.coach?.exams ?? [];
  return (
    <Panel title="Exams" action={<span class="muted small">The coach raises your daily focus as they get close</span>}>
      <div class="exam-list">
        {exams.map((t) => {
          const p = plans.find((x) => x.id === t.id);
          const need = t.est * 25;
          const days = Math.max(0, Math.ceil((t.due - Date.now()) / 86400_000));
          return (
            <button key={t.id} class="exam-card" onClick={() => onEdit(t)}>
              <span class="exam-days"><b>{days}</b><span>{days === 1 ? 'day' : 'days'}</span></span>
              <span class="grow" style={{ minWidth: 0 }}>
                <b>{t.title}</b>
                <span class="muted small block">{when(t.due)}{p ? ` · ${p.perDay} min a day to be ready` : ''}</span>
                <div class="meter mt-s"><div class="meter-fill" style={{ width: `${Math.min(100, (t.focusMin / Math.max(1, need)) * 100)}%`, background: '#E2BE62' }} /></div>
                <span class="muted small">{Math.round(t.focusMin / 6) / 10} of {Math.round(need / 6) / 10} hours studied</span>
              </span>
            </button>
          );
        })}
      </div>
    </Panel>
  );
}
