import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef } from 'preact/hooks';

// A living landscape: sky for the time of day, sun or moon on its arc, drifting clouds, birds,
// stars, and weather that means something (Grove: how the week went; Today: how today is going).
// Callers draw the ground and trees as children, in the same 400-wide viewBox.
//
// Everything here loops, so all of it is aria-hidden (the label goes on the wrapper) and the
// particles are a <canvas>: a forever-moving node in the accessibility tree keeps the WebView
// reporting layout changes to every accessibility service on the phone (see styles.css .sway).
// The particle loop stops when the scene is off screen or the page is hidden.

export type Weather = 'clear' | 'cloudy' | 'rain' | 'storm' | 'snow' | 'fog';
export type Sky = 'dawn' | 'day' | 'dusk' | 'night';
export type Particle = 'rain' | 'snow' | 'fireflies' | 'petals' | 'leaves' | 'sparkles' | 'pollen';

export function skyFor(d = new Date()): Sky {
  const h = d.getHours() + d.getMinutes() / 60;
  return h < 5.5 ? 'night' : h < 7.5 ? 'dawn' : h < 17.5 ? 'day' : h < 19.5 ? 'dusk' : 'night';
}

const SKIES: Record<Sky, [string, string, string]> = {
  dawn: ['#27306B', '#B9628A', '#FFB27A'],
  day: ['#2F7DE1', '#6FB2FF', '#CDE6FF'],
  dusk: ['#24184A', '#8A3D78', '#FF8F5E'],
  night: ['#060918', '#0F1735', '#1E2A55'],
};
const HILLS: Record<Sky, [string, string]> = {
  dawn: ['#3B3560', '#2A2748'],
  day: ['#3E8F6B', '#2C6E52'],
  dusk: ['#3A2A55', '#28203F'],
  night: ['#141B33', '#0D1326'],
};

let uid = 0;

export function Scene({ sky, weather, width = 400, height = 240, children, label, birds = 2, particles, lite, rainbow, class: cl }: {
  sky: Sky; weather: Weather; width?: number; height?: number; children?: ComponentChildren; label: string; birds?: number;
  particles?: Particle[]; lite?: boolean; rainbow?: boolean; class?: string;
}) {
  const id = useMemo(() => `sc${++uid}`, []);
  const H = height, W = width, kx = W / 400;
  const [top, mid, bot] = SKIES[sky];
  const grey = weather === 'storm' ? 0.55 : weather === 'rain' || weather === 'snow' ? 0.35 : weather === 'cloudy' || weather === 'fog' ? 0.2 : 0;
  const now = new Date();
  const hour = now.getHours() + now.getMinutes() / 60;
  // The sun crosses 6:00 → 19:00, the moon 19:00 → 6:00, each on its own arc.
  const night = sky === 'night';
  // A forced sky (a past week shown in daylight) puts the sun mid-morning, not wherever the
  // real clock would, which at night is the horizon.
  const real = skyFor(now) === sky;
  const t = !real ? 0.3 : night ? (((hour + 24 - 19) % 24) / 11) : Math.min(1, Math.max(0, (hour - 6) / 13));
  const cx = 30 + (W - 60) * t;
  const cy = H * 0.62 - Math.sin(Math.PI * t) * H * 0.48;
  const cloudCount = weather === 'clear' ? 2 : weather === 'cloudy' ? 4 : weather === 'fog' ? 3 : 5;
  const cloudFill = weather === 'storm' ? '#4A5068' : night ? '#3A4468' : weather === 'clear' ? '#FFFFFF' : '#DDE3EE';
  const parts = particles ?? defaultParticles(sky, weather);
  const [h1, h2] = HILLS[sky];
  return (
    <div class={`scene ${cl ?? ''}`} role="img" aria-label={label}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax slice" aria-hidden="true" style={{ '--span': `${W + 40}px` } as any}>
        <defs>
          <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color={top} />
            <stop offset=".55" stop-color={mid} />
            <stop offset="1" stop-color={bot} />
          </linearGradient>
          <radialGradient id={`${id}-glow`}>
            <stop offset="0" stop-color={night ? '#DDE6FF' : '#FFF4C2'} stop-opacity=".9" />
            <stop offset=".35" stop-color={night ? '#9FB4FF' : '#FFD36B'} stop-opacity=".35" />
            <stop offset="1" stop-color={night ? '#9FB4FF' : '#FFB347'} stop-opacity="0" />
          </radialGradient>
          <mask id={`${id}-moon`}>
            <rect x="0" y="0" width={W} height={H} fill="white" />
            <circle cx={cx + 6} cy={cy - 4} r="11" fill="black" />
          </mask>
        </defs>
        <rect width={W} height={H} fill={`url(#${id}-sky)`} />
        {grey > 0 && <rect width={W} height={H} fill="#5B6275" opacity={grey} />}
        {night && Array.from({ length: Math.round(34 * kx) }, (_, i) => {
          const x = (i * 97.3 * kx) % W, y = ((i * 53.7) % (H * 0.55)) + 4;
          return <circle key={i} class="twinkle" cx={x} cy={y} r={i % 5 === 0 ? 1.4 : 0.8} fill="#fff" style={{ animationDelay: `${(i % 7) * 0.6}s` }} />;
        })}
        {weather !== 'storm' && weather !== 'fog' && (
          <g class="celestial" opacity={weather === 'rain' || weather === 'snow' ? 0.3 : weather === 'cloudy' ? 0.8 : 1}>
            <circle cx={cx} cy={cy} r={night ? 34 : 46} fill={`url(#${id}-glow)`} class={lite ? undefined : 'glow-pulse'} />
            {night ? <circle cx={cx} cy={cy} r="13" fill="#F4F1E1" mask={`url(#${id}-moon)`} /> : <circle cx={cx} cy={cy} r="15" fill="#FFE27A" />}
          </g>
        )}
        {rainbow && !night && (
          <g opacity=".55" class="fade-in" transform={`translate(${(W - 400) / 2} 0)`}>
            {['#FF6B6B', '#FFB547', '#FDE68A', '#5EE08F', '#60A5FA', '#A78BFA'].map((c, i) => (
              <path key={c} d={`M ${60 + i * 5} ${H * 0.78} A ${140 - i * 5} ${120 - i * 5} 0 0 1 ${340 - i * 5} ${H * 0.78}`} stroke={c} stroke-width="4" fill="none" />
            ))}
          </g>
        )}
        {Array.from({ length: Math.round(cloudCount * Math.max(1, kx * 0.8)) }, (_, i) => (
          <g key={i} class={lite ? undefined : 'cloud'} style={{ animationDuration: `${70 + i * 23}s`, animationDelay: `${-i * 31}s` }} opacity={weather === 'clear' ? 0.85 : 0.95}>
            <g transform={`translate(${lite ? 40 + ((i * 90) % W) : 0} ${14 + ((i * 37) % Math.max(20, H * 0.35))}) scale(${0.7 + (i % 3) * 0.25})`}>
              <ellipse cx="30" cy="16" rx="26" ry="10" fill={cloudFill} />
              <ellipse cx="46" cy="10" rx="18" ry="11" fill={cloudFill} />
              <ellipse cx="18" cy="11" rx="13" ry="8" fill={cloudFill} />
            </g>
          </g>
        ))}
        {!lite && !night && weather !== 'storm' && Array.from({ length: birds }, (_, i) => (
          <g key={'b' + i} class="bird" style={{ animationDuration: `${26 + i * 9}s`, animationDelay: `${-i * 11}s` }}>
            <g transform={`translate(0 ${24 + i * 18})`}>
              <path class="wing" d="M0 0 q 4 -4 8 0 q 4 -4 8 0" stroke="#1E2433" stroke-width="1.6" fill="none" stroke-linecap="round" />
            </g>
          </g>
        ))}
        <g transform={`scale(${kx} 1)`}>
          <path d={`M0 ${H * 0.64} Q 60 ${H * 0.5} 130 ${H * 0.6} T 270 ${H * 0.56} T 400 ${H * 0.6} V ${H} H 0 Z`} fill={h1} opacity=".75" />
          <path d={`M0 ${H * 0.72} Q 90 ${H * 0.6} 200 ${H * 0.7} T 400 ${H * 0.68} V ${H} H 0 Z`} fill={h2} />
        </g>
        {children}
        {weather === 'fog' && (
          <g class={lite ? undefined : 'fog'}>
            <rect x="-100" y={H * 0.45} width={W + 200} height={H * 0.2} fill="#D9DEE8" opacity=".18" rx="40" />
            <rect x="-60" y={H * 0.62} width={W + 160} height={H * 0.16} fill="#D9DEE8" opacity=".14" rx="40" />
          </g>
        )}
        {weather === 'storm' && !lite && <rect class="lightning" width={W} height={H} fill="#fff" />}
      </svg>
      {!lite && parts.length > 0 && <Particles kinds={parts} />}
    </div>
  );
}

// Only weather falls. Decorative sparkles, pollen and fireflies read as visual noise and were
// taken out on request; the kinds stay available for a caller that asks for one explicitly.
function defaultParticles(_sky: Sky, weather: Weather): Particle[] {
  if (weather === 'rain' || weather === 'storm') return ['rain'];
  if (weather === 'snow') return ['snow'];
  return [];
}

// ---- Particles ---------------------------------------------------------------------------------

type P = { x: number; y: number; vx: number; vy: number; r: number; a: number; s: number; k: Particle; c: string };

const COUNTS: Record<Particle, number> = { rain: 90, snow: 60, fireflies: 22, petals: 26, leaves: 18, sparkles: 26, pollen: 18 };

function spawn(k: Particle, w: number, h: number, anywhere: boolean): P {
  const rnd = Math.random;
  const y = anywhere ? rnd() * h : k === 'sparkles' ? h * (0.55 + rnd() * 0.4) : -10;
  switch (k) {
    case 'rain': return { k, x: rnd() * w * 1.2, y, vx: -1.2, vy: 9 + rnd() * 5, r: 1, a: 0.35 + rnd() * 0.3, s: 0, c: '#B9CCFF' };
    case 'snow': return { k, x: rnd() * w, y, vx: 0, vy: 0.5 + rnd() * 0.9, r: 1 + rnd() * 2, a: 0.8, s: rnd() * 6, c: '#FFFFFF' };
    case 'fireflies': return { k, x: rnd() * w, y: h * (0.45 + rnd() * 0.5), vx: (rnd() - 0.5) * 0.4, vy: (rnd() - 0.5) * 0.3, r: 1.6 + rnd(), a: rnd(), s: rnd() * 6, c: '#E9FF8A' };
    case 'petals': return { k, x: rnd() * w, y, vx: 0.4 + rnd() * 0.6, vy: 0.6 + rnd() * 0.8, r: 2.5 + rnd() * 2, a: 0.9, s: rnd() * 6, c: rnd() > 0.5 ? '#FFB3CC' : '#FFD9E6' };
    case 'leaves': return { k, x: rnd() * w, y, vx: 0.3 + rnd() * 0.7, vy: 0.7 + rnd() * 0.8, r: 3 + rnd() * 2, a: 0.9, s: rnd() * 6, c: ['#F28C3A', '#FFC070', '#9CCB6B'][Math.floor(rnd() * 3)] };
    case 'sparkles': return { k, x: w * (0.3 + rnd() * 0.4), y, vx: (rnd() - 0.5) * 0.3, vy: -(0.3 + rnd() * 0.6), r: 1 + rnd() * 1.6, a: 1, s: rnd() * 6, c: rnd() > 0.5 ? '#FFF1A8' : '#B6FFD9' };
    case 'pollen': return { k, x: rnd() * w, y: h * (0.3 + rnd() * 0.6), vx: 0.15 + rnd() * 0.3, vy: (rnd() - 0.5) * 0.15, r: 1 + rnd(), a: 0.6, s: rnd() * 6, c: '#FFF6C9' };
  }
}

function Particles({ kinds }: { kinds: Particle[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const ctx = cv.getContext('2d');
    if (!ctx || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let w = 0, h = 0, raf = 0, visible = true, t = 0;
    let ps: P[] = [];
    const size = () => {
      const r = cv.getBoundingClientRect();
      const dpr = Math.min(2, devicePixelRatio || 1);
      w = r.width; h = r.height;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ps = kinds.flatMap((k) => Array.from({ length: Math.round(COUNTS[k] * Math.min(1.4, w / 500)) }, () => spawn(k, w, h, true)));
    };
    const frame = () => {
      raf = 0;
      if (!visible || document.hidden) return;
      t += 1;
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i];
        p.s += 0.03;
        if (p.k === 'snow' || p.k === 'petals' || p.k === 'leaves') p.x += p.vx + Math.sin(p.s) * 0.5;
        else if (p.k === 'fireflies') { p.vx += (Math.random() - 0.5) * 0.04; p.vy += (Math.random() - 0.5) * 0.04; p.vx *= 0.98; p.vy *= 0.98; p.x += p.vx; }
        else p.x += p.vx;
        p.y += p.vy;
        if (p.k === 'sparkles') p.a -= 0.006;
        const gone = p.y > h + 12 || p.x > w + 20 || p.x < -30 || p.a <= 0 || (p.k === 'sparkles' && p.y < h * 0.1) || (p.k === 'fireflies' && (p.y < h * 0.3 || p.y > h));
        if (gone) { ps[i] = spawn(p.k, w, h, p.k === 'fireflies' || p.k === 'pollen'); continue; }
        ctx.globalAlpha = p.k === 'fireflies' ? 0.35 + 0.65 * Math.abs(Math.sin(p.s * 1.7)) : p.a;
        ctx.fillStyle = p.c;
        ctx.strokeStyle = p.c;
        if (p.k === 'rain') {
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.vx * 1.6, p.y + p.vy * 1.6); ctx.stroke();
        } else if (p.k === 'petals' || p.k === 'leaves') {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.s);
          ctx.beginPath(); ctx.ellipse(0, 0, p.r, p.r * 0.55, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        } else {
          if (p.k === 'fireflies' || p.k === 'sparkles') {
            ctx.shadowColor = p.c; ctx.shadowBlur = 8;
          }
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
          ctx.shadowBlur = 0;
        }
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    };
    const kick = () => { if (!raf && visible && !document.hidden) raf = requestAnimationFrame(frame); };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(cv);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; kick(); });
    io.observe(cv);
    document.addEventListener('visibilitychange', kick);
    kick();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', kick);
    };
  }, [kinds.join()]);
  return <canvas ref={ref} class="particles" aria-hidden="true" />;
}

// ---- Critters ----------------------------------------------------------------------------------

export function Rabbit({ x, y, s = 1, delay = 0 }: { x: number; y: number; s?: number; delay?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g class="hop" style={{ animationDelay: `${delay}s` }}>
        <ellipse cx="0" cy="-5" rx="7" ry="5" fill="#C9B8A6" />
        <circle cx="6" cy="-9" r="3.6" fill="#C9B8A6" />
        <ellipse cx="6" cy="-15" rx="1.2" ry="4" fill="#C9B8A6" transform="rotate(-10 6 -15)" />
        <ellipse cx="8" cy="-15" rx="1.2" ry="4" fill="#B8A794" transform="rotate(12 8 -15)" />
        <circle cx="-7" cy="-6" r="2" fill="#F3EEE7" />
        <circle cx="7.4" cy="-9.4" r=".7" fill="#222" />
      </g>
    </g>
  );
}

export function Deer({ x, y, s = 1, flip }: { x: number; y: number; s?: number; flip?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`}>
      <g fill="#A8754B">
        <rect x="-9" y="-16" width="18" height="8" rx="4" />
        <rect x="-8" y="-9" width="2" height="9" rx="1" />
        <rect x="-4" y="-9" width="2" height="9" rx="1" />
        <rect x="3" y="-9" width="2" height="9" rx="1" />
        <rect x="7" y="-9" width="2" height="9" rx="1" />
        <g class="graze">
          <rect x="7" y="-24" width="3.5" height="10" rx="1.5" transform="rotate(20 8 -16)" />
          <ellipse cx="12" cy="-25" rx="4" ry="2.8" />
          <path d="M11 -27 l -2 -5 m 2 5 l 1 -6 m 2 6 l 3 -4" stroke="#7A5233" stroke-width="1" fill="none" stroke-linecap="round" />
        </g>
      </g>
      <circle cx="-3" cy="-13" r=".8" fill="#F3E6D4" />
      <circle cx="2" cy="-12" r=".8" fill="#F3E6D4" />
    </g>
  );
}

export function Butterfly({ x, y, color, delay = 0 }: { x: number; y: number; color: string; delay?: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g class="flutter-path" style={{ animationDelay: `${delay}s` }}>
        <g class="flap">
          <ellipse cx="-2.6" cy="0" rx="2.6" ry="3.4" fill={color} />
          <ellipse cx="2.6" cy="0" rx="2.6" ry="3.4" fill={color} />
        </g>
        <rect x="-.4" y="-2.5" width=".8" height="5" fill="#2A2233" />
      </g>
    </g>
  );
}

export function Pond({ x, y, w = 60 }: { x: number; y: number; w?: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cx="0" cy="0" rx={w / 2} ry={w / 7} fill="#2E6FA8" />
      <ellipse cx="0" cy="-1" rx={w / 2 - 4} ry={w / 7 - 2.5} fill="#4C93D1" />
      <path class="shimmer" d={`M ${-w / 4} -1 h ${w / 7} M ${w / 10} 2 h ${w / 6}`} stroke="#CFE8FF" stroke-width="1" stroke-linecap="round" />
    </g>
  );
}
