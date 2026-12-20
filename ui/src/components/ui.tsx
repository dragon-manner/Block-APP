import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { haptic, pageHidden } from '../bridge';
import { cls } from '../lib';
import { Pip, type PipMood } from './Pip';

// ---- Icons (stroke, 24 grid) ---------------------------------------------------------------

const paths: Record<string, string> = {
  today: 'M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z',
  focus: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-4a5 5 0 1 0 0-10 5 5 0 0 0 0 10zm0-4a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  tasks: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  insights: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  grove: 'M12 22v-6m0 0c-4 0-7-2.5-7-6.5C5 6 8 3 12 3s7 3 7 6.5c0 4-3 6.5-7 6.5zm0-5-3-3m3 1 3-3',
  rewards: 'M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12zm-4 0-1 7 5-3 5 3-1-7',
  limits: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z M9 12l2 2 4-4',
  devices: 'M3 6a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v8H3zM1 17h14M19 9h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12.5 10 17 19 7',
  close: 'M6 6l12 12M18 6 6 18',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  chevL: 'M15 5l-7 7 7 7',
  chevR: 'M9 5l7 7-7 7',
  flame: 'M12 22c4 0 7-3 7-7 0-5-5-7-5-12-3 2-4 5-4 7-1-1-2-2-2-4-2 2-3 5-3 9 0 4 3 7 7 7z',
  coin: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-13v8m-3-5.5c0-1 1.3-1.8 3-1.8s3 .8 3 1.8-1.3 1.6-3 1.6-3 .7-3 1.7 1.3 1.8 3 1.8 3-.8 3-1.8',
  lock: 'M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3',
  play: 'M7 4v16l13-8z',
  reel: 'M4 4h16v16H4zM4 9h16M9 4l2 5M15 4l2 5M10 13v5l4-2.5z',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  phone: 'M8 2h8a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM11 18h2',
  laptop: 'M4 5h16v10H4zM2 19h20',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.5 3.5 6 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-6-3.5-9s1-6.5 3.5-9z',
  snow: 'M12 2v20M4 6l16 12M20 6 4 18',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-14v5l3 2',
  coffee: 'M4 9h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 2v3M12 2v3',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-4a5 5 0 1 0 0-10 5 5 0 0 0 0 10zm0-4a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  seed: 'M12 21c0-6 0-9 4-13M12 15c-3 0-6-2-6-6 3 0 6 2 6 6zm4-7c0-3 2-5 5-5 0 3-2 5-5 5z',
  shield: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z',
  gift: 'M3 9h18v4H3zM5 13v8h14v-8M12 9v12M12 9c-2-4-6-4-6-1.5S10 9 12 9zm0 0c2-4 6-4 6-1.5S14 9 12 9z',
  wheel: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-5a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 3v5M12 16v5M3 12h5M16 12h5',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  book: 'M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2zm0 15a2 2 0 0 0 2 2h13v-4M8 7h7M8 10.5h5',
  headphones: 'M4 16v-4a8 8 0 0 1 16 0v4M4 15h3.5v6H5a1 1 0 0 1-1-1zm16 0h-3.5v6H19a1 1 0 0 0 1-1z',
  bookmark: 'M6 3h12v18l-6-4.5L6 21z',
  bag: 'M5 8h14l-1 13H6zM9 10V6a3 3 0 0 1 6 0v4',
  game: 'M7 8h10a5 5 0 0 1 5 5 3.5 3.5 0 0 1-6.3 2.1L14.5 14h-5l-1.2 1.1A3.5 3.5 0 0 1 2 13a5 5 0 0 1 5-5zM7.5 10.5v4M5.5 12.5h4M16 11.5h.01M18 13.5h.01',
  food: 'M3 11h18a9 9 0 0 1-18 0zM8 7.5c0-1.5 1.5-1.5 1.5-3.5M12.5 7.5c0-1.5 1.5-1.5 1.5-3.5',
  shirt: 'M8.5 3 3 6l2 4.5 3-1.2V21h8V9.3l3 1.2L21 6l-5.5-3c0 1.8-1.4 3-3.5 3S8.5 4.8 8.5 3z',
  travel: 'M3 13.5 21 8l-1-2.5-6.5 1.6L8 2.5 6 3.3l3.6 5L4.5 9.7 3 8.3l-1.5.6 1.5 4.6zM4 21h16',
  jar: 'M8 2.5h8v3.5H8zM7 6h10a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM9 14h6M12 11v6',
  chest: 'M3 11h18v9H3zM3 11a5 5 0 0 1 5-5h8a5 5 0 0 1 5 5M10.5 11v3.5h3V11M3 14h7.5M13.5 14H21',
  up: 'M12 19V5M6 11l6-6 6 6',
  copy: 'M9 9h11v12H9zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  down: 'M12 5v14M6 13l6 6 6-6',
};

export const iconPath = (name: string) => paths[name] ?? '';

export function Icon({ name, size = 20, class: c }: { name: string; size?: number; class?: string }) {
  return (
    <svg class={cls('icon', c)} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={paths[name] ?? ''} />
    </svg>
  );
}

// ---- Layout --------------------------------------------------------------------------------

export function Panel({ children, class: c, title, action, tone }: { children: ComponentChildren; class?: string; title?: string; action?: ComponentChildren; tone?: 'ember' | 'lime' }) {
  return (
    <section class={cls('panel', tone && 'panel-' + tone, c)}>
      {(title || action) && (
        <header class="panel-head">
          {title && <h3>{title}</h3>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function PageHead({ title, sub, right }: { title: string; sub?: ComponentChildren; right?: ComponentChildren }) {
  return (
    <header class="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p class="muted">{sub}</p>}
      </div>
      {right}
    </header>
  );
}

export function Button({ children, onClick, kind = 'primary', small, disabled, type = 'button', class: c, icon }: {
  children?: ComponentChildren; onClick?: (e: MouseEvent) => void; kind?: 'primary' | 'ghost' | 'quiet' | 'danger' | 'ember';
  small?: boolean; disabled?: boolean; type?: 'button' | 'submit'; class?: string; icon?: string;
}) {
  return (
    <button
      type={type}
      class={cls('btn', 'btn-' + kind, small && 'btn-small', c)}
      disabled={disabled}
      onClick={(e) => {
        haptic('tap');
        onClick?.(e as unknown as MouseEvent);
      }}
    >
      {icon && <Icon name={icon} size={small ? 16 : 18} />}
      {children}
    </button>
  );
}

/** Press and hold to confirm: for the actions that cost something (giving up a session). */
export function HoldButton({ children, onDone, ms = 1600, kind = 'danger' }: { children: ComponentChildren; onDone: () => void; ms?: number; kind?: 'danger' | 'ghost' }) {
  const [p, setP] = useState(0);
  const raf = useRef(0);
  const start = useRef(0);
  const ticks = useRef(0);
  const stop = () => {
    cancelAnimationFrame(raf.current);
    setP(0);
  };
  const down = () => {
    start.current = performance.now();
    ticks.current = 0;
    const step = () => {
      const v = Math.min(1, (performance.now() - start.current) / ms);
      setP(v);
      const t = Math.floor(v * 6);
      if (t > ticks.current) {
        ticks.current = t;
        haptic('tick');
      }
      if (v >= 1) {
        haptic('reject');
        setP(0);
        onDone();
        return;
      }
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return (
    <button class={cls('btn', 'btn-' + kind, 'hold')} data-haptic="off" onPointerDown={down} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={(e) => e.preventDefault()}>
      <span class="hold-fill" style={{ transform: `scaleX(${p})` }} />
      <span class="hold-label">{children}</span>
    </button>
  );
}

export function Chips<T extends string | number>({ options, value, onChange, multi }: {
  options: { value: T; label: ComponentChildren }[]; value: T | T[]; onChange: (v: any) => void; multi?: boolean;
}) {
  const sel = (v: T) => (multi ? (value as T[]).includes(v) : value === v);
  return (
    <div class="chips" role={multi ? 'group' : 'radiogroup'}>
      {options.map((o) => (
        <button
          type="button"
          key={String(o.value)}
          class={cls('chip', sel(o.value) && 'on')}
          aria-pressed={sel(o.value)}
          onClick={() => {
            haptic('tick');
            if (!multi) onChange(o.value);
            else {
              const cur = value as T[];
              onChange(cur.includes(o.value) ? cur.filter((x) => x !== o.value) : [...cur, o.value]);
            }
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A segmented control: one choice of a few, in a tray. Chips stay for multi-select. */
export function Seg<T extends string | number>({ options, value, onChange, full }: { options: { value: T; label: ComponentChildren }[]; value: T; onChange: (v: T) => void; full?: boolean }) {
  return (
    <div class={cls('seg', full && 'full')} role="radiogroup">
      {options.map((o) => (
        <button type="button" key={String(o.value)} role="radio" aria-checked={value === o.value} class={cls(value === o.value && 'on')} onClick={() => { haptic('tick'); onChange(o.value); }}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---- Achievements ------------------------------------------------------------------------------

export const TIERS: { name: string; color: string }[] = [
  { name: '', color: '#888' },
  { name: 'Common', color: '#A3A6AE' },
  { name: 'Uncommon', color: '#63BF7A' },
  { name: 'Rare', color: '#4C9AEF' },
  { name: 'Epic', color: '#A887F5' },
  { name: 'Legendary', color: '#E9C25B' },
];
const GROUP_ICON: Record<string, string> = { trees: 'grove', focus: 'focus', tasks: 'tasks', streak: 'flame', discipline: 'shield', collection: 'star' };

/** A milestone's medal: a round coin, its rim in the tier's colour, its group's icon inside.
 *  Epic and legendary get a second ring; locked ones are a grey outline. */
export function Medal({ tier, group, size = 48, locked }: { tier: number; group: string; size?: number; locked?: boolean }) {
  const c = locked ? '#4A5168' : TIERS[tier]?.color ?? '#888';
  return (
    <svg class="medal" viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill={c} fill-opacity={locked ? 0.06 : 0.18} />
      <circle cx="24" cy="24" r="21" fill="none" stroke={c} stroke-width="2.5" stroke-opacity={locked ? 0.7 : 1} stroke-dasharray={locked ? '3 3' : undefined} />
      {tier >= 4 && !locked && <circle cx="24" cy="24" r="16.5" fill="none" stroke={c} stroke-opacity=".5" stroke-width="1" />}
      <svg x="13" y="13" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={c} stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity={locked ? 0.7 : 1}>
        <path d={paths[GROUP_ICON[group] ?? 'rewards']} />
      </svg>
    </svg>
  );
}

export function Toggle({ on, onChange, label, sub }: { on: boolean; onChange: (v: boolean) => void; label: ComponentChildren; sub?: ComponentChildren }) {
  return (
    <label class="toggle-row">
      <span>
        <span class="toggle-label">{label}</span>
        {sub && <span class="muted small block">{sub}</span>}
      </span>
      <input
        type="checkbox"
        class="switch"
        checked={on}
        onChange={(e) => {
          haptic('tick');
          onChange((e.target as HTMLInputElement).checked);
        }}
      />
    </label>
  );
}

export function Stepper({ value, onChange, min = 0, max = 999, step = 1, suffix }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; suffix?: string }) {
  const set = (v: number) => {
    haptic('tick');
    onChange(Math.max(min, Math.min(max, v)));
  };
  return (
    <div class="stepper">
      <button type="button" onClick={() => set(value - step)} disabled={value <= min} aria-label="Less">−</button>
      <span class="stepper-val">
        {value}
        {suffix && <small>{suffix}</small>}
      </span>
      <button type="button" onClick={() => set(value + step)} disabled={value >= max} aria-label="More">+</button>
    </div>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ComponentChildren }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [open]);
  if (!open) return null;
  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <div class="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <header class="sheet-head">
          <h3>{title}</h3>
          <button class="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </header>
        <div class="sheet-body">{children}</div>
      </div>
    </div>
  );
}

// ---- Data marks ----------------------------------------------------------------------------

export function Ring({ value, max, size = 132, stroke = 12, color = 'var(--lime)', children }: { value: number; max: number | null; size?: number; stroke?: number; color?: string; children?: ComponentChildren }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const target = max === null ? 0 : max === 0 ? (value > 0 ? 1 : 0) : Math.min(1, value / max);
  // Starts empty and fills on the next frame, so the arc sweeps in instead of appearing.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const t = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(t);
  }, []);
  const frac = shown ? target : 0;
  return (
    <div class="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--ink-800)" stroke-width={stroke} fill="none" />
        <circle
          cx={size / 2} cy={size / 2} r={r} stroke={color} stroke-width={stroke} fill="none" stroke-linecap={frac > 0 ? 'round' : 'butt'}
          stroke-dasharray={`${c * frac} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} class="ring-arc"
        />
      </svg>
      <div class="ring-center">{children}</div>
    </div>
  );
}

export function Meter({ value, max, color = 'var(--lime)', warnAt = 0.85 }: { value: number; max: number; color?: string; warnAt?: number }) {
  const f = max <= 0 ? 1 : Math.min(1, value / max);
  return (
    <div class="meter">
      <div class="meter-fill" style={{ width: `${f * 100}%`, background: f >= 1 ? 'var(--ember)' : f >= warnAt ? 'var(--gold)' : color }} />
    </div>
  );
}

/** Stacked vertical bars. Each bar is a list of [key, value, color]. */
export function Bars({ bars, height = 140, labels, onPick, picked, format, goal }: {
  bars: [string, number, string][][]; height?: number; labels: string[]; onPick?: (i: number) => void; picked?: number;
  format?: (v: number) => string; goal?: number;
}) {
  const totals = bars.map((b) => b.reduce((s, x) => s + x[1], 0));
  const max = Math.max(1, goal ?? 0, ...totals);
  return (
    <div class="bars" style={{ height: height + 22 }}>
      {goal !== undefined && goal > 0 && <div class="bars-goal" style={{ bottom: 22 + (goal / max) * height }} />}
      {bars.map((stack, i) => (
        <button
          type="button"
          key={i}
          class={cls('bar-col', picked === i && 'picked', !onPick && 'static')}
          onClick={() => onPick?.(i)}
          title={format ? `${labels[i]}: ${format(totals[i])}` : labels[i]}
          aria-label={format ? `${labels[i]}: ${format(totals[i])}` : labels[i]}
        >
          <div class="bar-stack" style={{ height }}>
            {stack.filter((s) => s[1] > 0).map(([k, v, c]) => (
              <div key={k} class="bar-seg" style={{ height: `${(v / max) * 100}%`, background: c }} />
            ))}
          </div>
          <span class="bar-label">{labels[i]}</span>
        </button>
      ))}
    </div>
  );
}

export function Split({ parts }: { parts: { key: string; value: number; color: string; label: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <div class="split">
      <div class="split-bar">
        {parts.filter((p) => p.value > 0).map((p) => (
          <div key={p.key} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} title={p.label} />
        ))}
      </div>
    </div>
  );
}

export function Legend({ items }: { items: { color: string; label: ComponentChildren }[] }) {
  return (
    <div class="legend">
      {items.map((it, i) => (
        <span key={i}>
          <i style={{ background: it.color }} />
          {it.label}
        </span>
      ))}
    </div>
  );
}

/** An empty state. With `pip` it is Pip who says so, for the big empty pages; the small cards
 *  keep an icon, since three Pips on one screen stopped being a character and became wallpaper. */
export function Empty({ icon = 'grove', title, children, pip }: { icon?: string; title: string; children?: ComponentChildren; pip?: PipMood }) {
  return (
    <div class="empty">
      {pip ? <Pip mood={pip} size={84} /> : <Icon name={icon} size={28} />}
      <strong>{title}</strong>
      {children && <p class="muted">{children}</p>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ComponentChildren; hint?: ComponentChildren }) {
  return (
    <label class="field">
      <span class="field-label">{label}</span>
      {children}
      {hint && <span class="muted small">{hint}</span>}
    </label>
  );
}

/** A number that counts up to its value when it first appears and glides when it changes. */
export function Count({ value, format = (v: number) => String(Math.round(v)), ms = 900 }: { value: number; format?: (v: number) => string; ms?: number }) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      const cur = a + (value - a) * e;
      setV(cur);
      from.current = cur;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{format(v)}</>;
}

/** The hatch patterns that inkFill() points at. Rendered once, at the app root. */
export function HatchDefs() {
  const inks = ['#F2F2F0', '#A8A8A6', '#6E6E6C', '#464644'];
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        {inks.map((c, i) => (
          <pattern key={i} id={`hatch-${i}`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="5" height="5" fill="#0F0F0F" />
            <rect width="2" height="5" fill={c} />
          </pattern>
        ))}
      </defs>
    </svg>
  );
}

/** A clock for countdowns. It doesn't tick while the page is hidden (a background tab, the
 *  phone app in the background): re-rendering a page nobody sees only burns battery. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => !pageHidden() && setNow(Date.now()), ms);
    const v = () => !pageHidden() && setNow(Date.now());
    document.addEventListener('visibilitychange', v);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', v); };
  }, [ms]);
  return now;
}

export type Child = JSX.Element | null;
