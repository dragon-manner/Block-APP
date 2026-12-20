import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import { festivalOn, seasonOn, type FestivalId, type Season } from './season';
import { live } from './weather';
import { motionReduced, pageHidden } from '../bridge';

// A living landscape: sky for the time of day, sun or moon on its arc, drifting clouds, birds,
// stars, and weather that means something (Grove: how the week went; Today: how today is going).
// Callers draw the ground and trees as children, in the same 400-wide viewBox.
//
// Everything here loops, so all of it is aria-hidden (the label goes on the wrapper) and the
// particles are a <canvas>: a forever-moving node in the accessibility tree keeps the WebView
// reporting layout changes to every accessibility service on the phone (see styles.css .sway).
// The particle loop stops when the scene is off screen or the page is hidden.

export type Weather = 'clear' | 'cloudy' | 'rain' | 'storm' | 'snow' | 'fog' | 'windy' | 'drizzle' | 'golden' | 'aurora';
export type Sky = 'dawn' | 'day' | 'dusk' | 'night';
export type Particle = 'rain' | 'snow' | 'fireflies' | 'petals' | 'leaves' | 'sparkles' | 'pollen' | 'drizzle' | 'wind' | 'lanterns' | 'colors' | 'confetti' | 'kites' | 'fireworks' | 'marigold';

export function skyFor(d = new Date()): Sky {
  // The real sunrise and sunset where you are, once live weather knows them.
  const l = live.value;
  if (l && l.sunrise && l.sunset && new Date(l.sunrise).toDateString() === d.toDateString()) {
    const t = d.getTime(), m = 45 * 60 * 1000;
    return t < l.sunrise - m ? 'night' : t < l.sunrise + m ? 'dawn' : t < l.sunset - m ? 'day' : t < l.sunset + m ? 'dusk' : 'night';
  }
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

export function Scene({ sky, weather, width = 400, height = 240, children, label, birds = 2, particles, lite, rainbow, class: cl, wind }: {
  sky: Sky; weather: Weather; width?: number; height?: number; children?: ComponentChildren; label: string; birds?: number;
  particles?: Particle[]; lite?: boolean; rainbow?: boolean; class?: string;
  /** Real wind in km/h: trees bend further and faster as it rises (styles.css .sway). */
  wind?: number;
}) {
  const id = useMemo(() => `sc${++uid}`, []);
  const H = height, W = width, kx = W / 400;
  const [top, mid, bot] = SKIES[sky];
  const grey = weather === 'storm' ? 0.55 : weather === 'rain' || weather === 'snow' ? 0.35 : weather === 'cloudy' || weather === 'fog' || weather === 'drizzle' ? 0.2 : weather === 'windy' ? 0.08 : 0;
  const fest = lite ? null : festivalOn();
  const season = seasonOn();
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
  const cloudCount = weather === 'clear' || weather === 'golden' ? 2 : weather === 'aurora' ? 1 : weather === 'cloudy' || weather === 'windy' ? 4 : weather === 'fog' ? 3 : 5;
  const cloudFill = weather === 'storm' ? '#4A5068' : night ? '#3A4468' : weather === 'clear' ? '#FFFFFF' : '#DDE3EE';
  const parts = particles ?? defaultParticles(sky, weather, season, fest?.id ?? null);
  const [h1, h2] = HILLS[sky];
  // Pause every loop in this scene while it's scrolled out of view.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => el.classList.toggle('paused', !e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={box} class={`scene ${weather === 'windy' ? 'windy' : ''} ${cl ?? ''}`} role="img" aria-label={label}
      style={wind !== undefined ? ({ '--amp': Math.min(3.2, 0.5 + wind / 16).toFixed(2), '--windk': Math.min(2.6, 0.75 + wind / 30).toFixed(2) } as any) : undefined}>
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
        {weather === 'aurora' && night && !lite && <Aurora w={W} h={H} />}
        {weather === 'golden' && !night && !lite && (
          <g class="sunbeams" opacity=".5">
            {[0, 1, 2, 3, 4].map((i) => <path key={i} d={`M ${cx} ${cy} L ${cx - 120 + i * 70} ${H} L ${cx - 90 + i * 70} ${H} Z`} fill="#FFE9A8" opacity={0.09} style={{ animationDelay: `${-i * 1.3}s` }} />)}
          </g>
        )}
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
        {season === 'winter' && !lite && <rect x="0" y={H * 0.55} width={W} height={H * 0.45} fill="#DDE8FF" opacity=".06" />}
        {season === 'autumn' && !lite && <rect x="0" y={H * 0.55} width={W} height={H * 0.45} fill="#E8923A" opacity=".07" />}
        {children}
        {fest && <Festive id={fest.id} w={W} h={H} night={night} />}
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

// Weather falls, the season drifts, a festival celebrates. Decorative sparkles and fireflies on
// ordinary days read as noise and stay out; the season's own (petals in spring, leaves in
// autumn) are slow and few.
function defaultParticles(sky: Sky, weather: Weather, season: Season, fest: FestivalId | null): Particle[] {
  const out: Particle[] = [];
  if (weather === 'rain' || weather === 'storm') out.push('rain');
  if (weather === 'drizzle') out.push('drizzle');
  if (weather === 'snow') out.push('snow');
  if (weather === 'windy') out.push('wind', 'leaves');
  if (weather === 'golden') out.push('pollen');
  if (weather === 'clear' && season === 'spring') out.push('petals');
  if ((weather === 'clear' || weather === 'cloudy') && season === 'autumn') out.push('leaves');
  if (weather === 'cloudy' && season === 'monsoon') out.push('drizzle');
  if (weather === 'aurora' || (sky === 'night' && season === 'summer')) out.push('fireflies');
  switch (fest) {
    case 'diwali': out.push('lanterns', 'fireworks'); break;
    case 'newyear': out.push('fireworks', 'confetti'); break;
    case 'holi': out.push('colors'); break;
    case 'christmas': if (!out.includes('snow')) out.push('snow'); break;
    case 'sankranti': case 'republic': case 'independence': out.push('kites'); break;
    case 'ganesh': case 'navratri': out.push('marigold'); break;
    case 'eid': out.push('lanterns'); break;
  }
  return [...new Set(out)];
}

/** Northern lights: a reward for a big week, drawn at night. */
function Aurora({ w, h }: { w: number; h: number }) {
  return (
    <g class="aurora" opacity=".55">
      {['#5EE08F', '#60A5FA', '#A78BFA'].map((c, i) => (
        <path key={c} d={`M -20 ${h * (0.2 + i * 0.07)} C ${w * 0.25} ${h * (0.05 + i * 0.06)}, ${w * 0.55} ${h * (0.35 + i * 0.05)}, ${w + 20} ${h * (0.15 + i * 0.06)}`} stroke={c} stroke-width={14 - i * 3} fill="none" opacity={0.35 - i * 0.07} stroke-linecap="round" style={{ animationDelay: `${-i * 2}s` }} />
      ))}
    </g>
  );
}

/** What a festival hangs on the scene: lights, garlands, flags, diyas, a crescent. */
function Festive({ id, w, h, night }: { id: FestivalId; w: number; h: number; night: boolean }) {
  const n = Math.round(w / 26);
  const garland = (colors: string[], bulb = 2.6) => (
    <g>
      <path d={`M -5 6 Q ${w / 4} 30 ${w / 2} 10 T ${w + 5} 8`} stroke="#3B2F2A" stroke-width="1" fill="none" opacity=".7" />
      {Array.from({ length: n }, (_, i) => {
        const t = (i + 0.5) / n;
        const x = t * w;
        const y = 6 + Math.sin(t * Math.PI * 2) * 10 + (t < 0.5 ? 12 * Math.sin(t * Math.PI * 2) : 0);
        return <circle key={i} class="twinkle" cx={x} cy={Math.abs(y) + 6} r={bulb} fill={colors[i % colors.length]} style={{ animationDelay: `${(i % 5) * 0.4}s`, animationDuration: '1.8s' }} />;
      })}
    </g>
  );
  switch (id) {
    case 'diwali':
      return (
        <g>
          {garland(['#FCD34D', '#FB923C', '#F87171', '#FDE68A'])}
          {Array.from({ length: 9 }, (_, i) => {
            const x = w * (0.08 + i * 0.105), y = h - 10 - (i % 2) * 6;
            return (
              <g key={i} transform={`translate(${x} ${y})`}>
                <path d="M -6 0 Q 0 6 6 0 Z" fill="#B45309" />
                <ellipse class="flame" cx="0" cy="-3" rx="1.8" ry="3.4" fill="#FCD34D" style={{ animationDelay: `${-i * 0.23}s` }} />
                <circle cx="0" cy="-3" r="6" fill="#FCD34D" opacity={night ? 0.22 : 0.12} />
              </g>
            );
          })}
        </g>
      );
    case 'christmas':
    case 'newyear':
      return garland(['#F87171', '#5EE08F', '#FCD34D', '#60A5FA']);
    case 'ganesh':
    case 'navratri':
      return garland(['#FB923C', '#FCD34D', '#F97316'], 3.4);
    case 'republic':
    case 'independence':
      return (
        <g>
          <path d={`M -5 4 Q ${w / 2} 26 ${w + 5} 4`} stroke="#3B2F2A" stroke-width="1" fill="none" opacity=".6" />
          {Array.from({ length: n }, (_, i) => {
            const t = (i + 0.5) / n, x = t * w, y = 4 + Math.sin(t * Math.PI) * 22;
            return <path key={i} class="flag" d={`M ${x - 5} ${y} L ${x + 5} ${y} L ${x} ${y + 10} Z`} fill={['#FB923C', '#FFFFFF', '#22C55E'][i % 3]} style={{ animationDelay: `${-i * 0.2}s` }} />;
          })}
        </g>
      );
    case 'eid':
      return (
        <g>
          <path d={`M ${w - 60} 22 a 14 14 0 1 0 12 22 a 11 11 0 1 1 -12 -22 Z`} fill="#FDE68A" />
          {[0.18, 0.34, 0.5].map((t, i) => (
            <g key={i} transform={`translate(${w * t} 0)`}>
              <g class="lantern-sway" style={{ animationDelay: `${-i * 0.8}s` }}>
                <line x1="0" y1="0" x2="0" y2={18 + i * 8} stroke="#B8A17A" stroke-width=".8" />
                <rect x="-4" y={18 + i * 8} width="8" height="11" rx="2" fill="#F59E0B" />
                <circle cx="0" cy={23 + i * 8} r="7" fill="#FCD34D" opacity=".2" />
              </g>
            </g>
          ))}
        </g>
      );
    default:
      return null;
  }
}

// ---- Particles ---------------------------------------------------------------------------------

type P = { x: number; y: number; vx: number; vy: number; r: number; a: number; s: number; k: Particle; c: string };

const COUNTS: Record<Particle, number> = { rain: 90, snow: 60, fireflies: 22, petals: 22, leaves: 16, sparkles: 26, pollen: 18, drizzle: 40, wind: 14, lanterns: 14, colors: 10, confetti: 40, kites: 4, fireworks: 0, marigold: 22 };
const FIREWORK_COLORS = ['#FCD34D', '#F87171', '#60A5FA', '#5EE08F', '#F472B6', '#FFFFFF'];
const HOLI_COLORS = ['#F472B6', '#FACC15', '#22D3EE', '#A78BFA', '#4ADE80', '#FB923C'];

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
    case 'drizzle': return { k, x: rnd() * w * 1.2, y, vx: -0.6, vy: 5 + rnd() * 3, r: 1, a: 0.25 + rnd() * 0.2, s: 0, c: '#C9D6FF' };
    case 'wind': return { k, x: anywhere ? rnd() * w : -40, y: h * (0.15 + rnd() * 0.7), vx: 5 + rnd() * 4, vy: (rnd() - 0.5) * 0.3, r: 14 + rnd() * 18, a: 0.12 + rnd() * 0.12, s: 0, c: '#FFFFFF' };
    case 'lanterns': return { k, x: rnd() * w, y: anywhere ? rnd() * h : h + 10, vx: 0, vy: -(0.25 + rnd() * 0.35), r: 3 + rnd() * 2.5, a: 0.95, s: rnd() * 6, c: rnd() > 0.5 ? '#FDBA74' : '#FCD34D' };
    case 'colors': return { k, x: rnd() * w, y: h * (0.2 + rnd() * 0.7), vx: (rnd() - 0.5) * 0.4, vy: -0.1 - rnd() * 0.2, r: 4 + rnd() * 6, a: 0.42, s: 0, c: HOLI_COLORS[Math.floor(rnd() * HOLI_COLORS.length)] };
    case 'confetti': return { k, x: rnd() * w, y, vx: (rnd() - 0.5) * 0.6, vy: 1 + rnd() * 1.2, r: 2.5 + rnd() * 1.5, a: 0.95, s: rnd() * 6, c: FIREWORK_COLORS[Math.floor(rnd() * FIREWORK_COLORS.length)] };
    case 'kites': return { k, x: anywhere ? rnd() * w : -20, y: h * (0.08 + rnd() * 0.3), vx: 0.25 + rnd() * 0.3, vy: 0, r: 7 + rnd() * 4, a: 1, s: rnd() * 6, c: ['#F87171', '#FCD34D', '#60A5FA', '#F472B6', '#FB923C'][Math.floor(rnd() * 5)] };
    case 'marigold': return { k, x: rnd() * w, y, vx: 0.2 + rnd() * 0.4, vy: 0.5 + rnd() * 0.7, r: 2.2 + rnd() * 1.6, a: 0.95, s: rnd() * 6, c: rnd() > 0.5 ? '#FB923C' : '#FCD34D' };
    case 'fireworks': return { k, x: 0, y: 0, vx: 0, vy: 0, r: 0, a: 0, s: 0, c: '#fff' };
  }
}

function Particles({ kinds }: { kinds: Particle[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const ctx = cv.getContext('2d');
    if (!ctx || motionReduced()) return;
    let w = 0, h = 0, raf = 0, visible = true, t = 0;
    let ps: P[] = [];
    const size = () => {
      const r = cv.getBoundingClientRect();
      // Lite look (fx.ts isLite): half the particles at 1x. A full-DPR canvas of 90 raindrops
      // was most of a low-end phone's frame budget on Today.
      const lite = document.documentElement.classList.contains('lite');
      const dpr = lite ? 1 : Math.min(2, devicePixelRatio || 1);
      w = r.width; h = r.height;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ps = kinds.flatMap((k) => Array.from({ length: Math.round(COUNTS[k] * Math.min(1.4, w / 500) * (lite ? 0.5 : 1)) }, () => spawn(k, w, h, true)));
      bursts = kinds.includes('fireworks') ? Array.from({ length: 3 }, (_, i) => newBurst(-i * 60)) : [];
    };
    // Fireworks: a few bursts, each a ring of sparks that spreads, falls and fades, then goes
    // up again somewhere else after a pause.
    type Burst = { x: number; y: number; t: number; c: string; n: number };
    let bursts: Burst[] = [];
    const newBurst = (t = -Math.random() * 90): Burst => ({ x: w * (0.15 + Math.random() * 0.7), y: h * (0.12 + Math.random() * 0.3), t, c: FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)], n: 16 + Math.floor(Math.random() * 8) });
    const drawBursts = () => {
      for (let b = 0; b < bursts.length; b++) {
        const B = bursts[b];
        B.t += 1;
        if (B.t < 0) continue;
        if (B.t > 80) { bursts[b] = newBurst(); continue; }
        const k = B.t / 80;
        ctx.globalAlpha = Math.max(0, 1 - k);
        ctx.fillStyle = B.c;
        for (let i = 0; i < B.n; i++) {
          const a = (i / B.n) * Math.PI * 2;
          const d = 34 * Math.sqrt(k) * Math.min(1, w / 420);
          ctx.beginPath();
          ctx.arc(B.x + Math.cos(a) * d, B.y + Math.sin(a) * d + 18 * k * k, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };
    const frame = () => {
      raf = 0;
      if (!visible || pageHidden()) return;
      t += 1;
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i];
        p.s += 0.03;
        if (p.k === 'snow' || p.k === 'petals' || p.k === 'leaves' || p.k === 'marigold' || p.k === 'confetti') p.x += p.vx + Math.sin(p.s) * 0.5;
        else if (p.k === 'lanterns') p.x += Math.sin(p.s) * 0.25;
        else if (p.k === 'kites') { p.x += p.vx; p.y += Math.sin(p.s * 1.3) * 0.25; }
        else if (p.k === 'fireflies') { p.vx += (Math.random() - 0.5) * 0.04; p.vy += (Math.random() - 0.5) * 0.04; p.vx *= 0.98; p.vy *= 0.98; p.x += p.vx; }
        else p.x += p.vx;
        p.y += p.vy;
        if (p.k === 'sparkles') p.a -= 0.006;
        if (p.k === 'colors') { p.r += 0.25; p.a -= 0.0028; }
        if (p.k === 'lanterns' && p.y < h * 0.35) p.a -= 0.004;
        const gone = p.y > h + 12 || p.x > w + 60 || p.x < -60 || p.a <= 0 || (p.k === 'lanterns' && p.y < -10) || (p.k === 'sparkles' && p.y < h * 0.1) || (p.k === 'fireflies' && (p.y < h * 0.3 || p.y > h));
        if (gone) { ps[i] = spawn(p.k, w, h, p.k === 'fireflies' || p.k === 'pollen' || p.k === 'colors'); continue; }
        ctx.globalAlpha = p.k === 'fireflies' ? 0.35 + 0.65 * Math.abs(Math.sin(p.s * 1.7)) : p.a;
        ctx.fillStyle = p.c;
        ctx.strokeStyle = p.c;
        if (p.k === 'rain' || p.k === 'drizzle') {
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.vx * 1.6, p.y + p.vy * 1.6); ctx.stroke();
        } else if (p.k === 'wind') {
          ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.quadraticCurveTo(p.x + p.r / 2, p.y - 3, p.x + p.r, p.y); ctx.stroke();
        } else if (p.k === 'lanterns') {
          ctx.globalAlpha = p.a * 0.22; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 2.4, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = p.a; ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r * 0.75, p.r, 0, 0, Math.PI * 2); ctx.fill();
        } else if (p.k === 'colors') {
          // A puff of gulal: a few overlapping blobs, not one flat disc.
          for (let j = 0; j < 4; j++) {
            ctx.beginPath(); ctx.arc(p.x + Math.cos(j * 1.7 + p.s) * p.r * 0.45, p.y + Math.sin(j * 2.3 + p.s) * p.r * 0.35, p.r * (0.55 + (j % 2) * 0.2), 0, Math.PI * 2); ctx.fill();
          }
        } else if (p.k === 'confetti') {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.s * 2); ctx.fillRect(-p.r / 2, -p.r, p.r, p.r * 2); ctx.restore();
        } else if (p.k === 'kites') {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.sin(p.s) * 0.2);
          ctx.beginPath(); ctx.moveTo(0, -p.r); ctx.lineTo(p.r * 0.7, 0); ctx.lineTo(0, p.r); ctx.lineTo(-p.r * 0.7, 0); ctx.closePath(); ctx.fill();
          ctx.globalAlpha = 0.5; ctx.strokeStyle = '#E5E7EB'; ctx.lineWidth = 0.7;
          ctx.beginPath(); ctx.moveTo(0, p.r); ctx.quadraticCurveTo(-4, p.r + 8, 2, p.r + 16); ctx.stroke(); ctx.restore();
        } else if (p.k === 'petals' || p.k === 'leaves' || p.k === 'marigold') {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.s);
          ctx.beginPath(); ctx.ellipse(0, 0, p.r, p.r * 0.55, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        } else {
          // No shadowBlur: WebKitGTK (the Linux desktop app) drew a square outline around
          // every blurred dot.
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
        }
      }
      if (bursts.length) drawBursts();
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    };
    const kick = () => { if (!raf && visible && !pageHidden()) raf = requestAnimationFrame(frame); };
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
