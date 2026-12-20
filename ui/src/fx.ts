import { bridge, haptic, hapticAt, motionReduced, pageHidden } from './bridge';

// Feel: taps that buzz, wins that burst, and a lighter look on phones that can't afford the full
// one. Installed once from main.tsx.

/**
 * Every tappable thing buzzes, not just the ones that remember to call haptic(). Before this,
 * only Button, chips and a few handlers did, so most of the app (rows, tabs, links, the forest)
 * felt dead under the thumb on a phone.
 *
 * Runs in the capture phase but plays on the next task, and only if no handler played its own
 * haptic in between: a handler that calls haptic('success') would otherwise buzz twice, a tap
 * and then the success. A label's synthetic click on its input is folded the same way.
 */
export function installHaptics() {
  const TAPPABLE = 'button, a[href], [role=button], [role=tab], [role=radio], [role=switch], summary, select, label, input[type=checkbox], input[type=radio]';
  document.addEventListener('click', (e) => {
    const el = (e.target as Element | null)?.closest?.(TAPPABLE) as HTMLButtonElement | null;
    if (!el || el.disabled || el.closest('[data-haptic="off"]')) return;
    const at = performance.now();
    setTimeout(() => { if (hapticAt() < at) haptic('tap'); }, 0);
  }, true);
  // Sliders tick as they move, at most every 45ms: one tick per input event felt like a motor.
  let last = 0;
  document.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t?.type !== 'range') return;
    const now = performance.now();
    if (now - last > 45) { last = now; haptic('tick'); }
  }, true);
}

/**
 * The phone can't take the full look: few cores or little memory (a 2-3GB Android Go phone,
 * an old Chromebook). There the glass loses its live blur, scenes draw fewer particles and the
 * ambient light stops cross-fading, which kept scrolling smooth on a Moto E-class phone.
 * The 'look' pref overrides the guess either way (Devices → Look).
 */
export function isLite(): boolean {
  const pref = bridge.pref('look') || 'auto';
  if (pref === 'lite') return true;
  if (pref === 'full') return false;
  const n = navigator as Navigator & { deviceMemory?: number };
  return (n.deviceMemory !== undefined && n.deviceMemory <= 3) || (n.hardwareConcurrency > 0 && n.hardwareConcurrency <= 4);
}

export function applyLook() {
  document.documentElement.classList.toggle('lite', isLite());
}

const CONFETTI = ['#C2DE5B', '#FFD866', '#FF7E95', '#7CC4FF', '#BFA3FF', '#5CE6B0', '#FF8A4C'];

/**
 * A short burst of confetti over the whole window, for real wins: a tree planted, a task done on
 * time, a quest or chest claimed. Finite (about 1.8s) and on a canvas that removes itself, so
 * nothing keeps moving afterwards. With motion off it is only the haptic.
 */
export function celebrate(opts: { x?: number; y?: number; big?: boolean } = {}) {
  haptic(opts.big ? 'celebrate' : 'success');
  if (motionReduced() || pageHidden()) return;
  const lite = document.documentElement.classList.contains('lite');
  const dpr = Math.min(2, devicePixelRatio || 1);
  const W = innerWidth, H = innerHeight;
  const c = document.createElement('canvas');
  c.className = 'confetti-fx';
  c.setAttribute('aria-hidden', 'true');
  c.width = W * dpr;
  c.height = H * dpr;
  document.body.appendChild(c);
  const g = c.getContext('2d');
  if (!g) { c.remove(); return; }
  g.scale(dpr, dpr);
  const ox = opts.x ?? W / 2, oy = opts.y ?? H * 0.42;
  const n = Math.round((opts.big ? 140 : 80) * (lite ? 0.45 : 1));
  const ps = Array.from({ length: n }, () => {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1;
    const v = (opts.big ? 9 : 7) + Math.random() * 7;
    return {
      x: ox, y: oy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2,
      w: 5 + Math.random() * 6, h: 3 + Math.random() * 4, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
      c: CONFETTI[(Math.random() * CONFETTI.length) | 0], round: Math.random() < 0.3,
    };
  });
  const start = performance.now();
  const DUR = 1800;
  const frame = (t: number) => {
    const k = (t - start) / DUR;
    g.clearRect(0, 0, W, H);
    if (k >= 1) { c.remove(); return; }
    g.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
    for (const p of ps) {
      p.vy += 0.32; p.vx *= 0.985; p.vy *= 0.985;
      p.x += p.vx; p.y += p.vy; p.r += p.vr;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.r);
      g.fillStyle = p.c;
      if (p.round) { g.beginPath(); g.arc(0, 0, p.h, 0, Math.PI * 2); g.fill(); }
      else g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)) + 1);
      g.restore();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** Where an element sits, for bursting confetti from the button that earned it. */
export function originOf(e?: Event): { x?: number; y?: number } {
  const el = e?.currentTarget as Element | null;
  if (!el?.getBoundingClientRect) return {};
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
