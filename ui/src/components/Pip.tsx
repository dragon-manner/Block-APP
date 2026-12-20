import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { haptic } from '../bridge';
import { cls, reelTotal } from '../lib';
import type { State } from '../types';

// Canopy's cast. Pip is the sprout who keeps you company: it reads the coach's mood and says one
// short thing about the day. Gloop is the reel slime: it grows with every reel watched and is
// full when the limit is. Both are drawn, never image files, so they recolour and scale freely.
//
// Every loop here (breathing, blinking, leaves, Gloop's wobble) runs inside the aria-hidden SVG:
// a forever-moving node in the accessibility tree keeps the Android WebView reporting layout
// changes to every accessibility service on the phone, Canopy's own blocker included. The
// speech bubble is outside the SVG and changes only on a tap.

export type PipMood = 'happy' | 'cheer' | 'focus' | 'worried' | 'sad' | 'sleepy' | 'wave' | 'stern' | 'proud';

const INK = '#1B2A1F';
const MOUTH = '#2A1418';

function Eyes({ mood }: { mood: PipMood }) {
  if (mood === 'sleepy') {
    return (
      <g fill="none" stroke={INK} stroke-width="3" stroke-linecap="round">
        <path d="M37 66 Q46 71 55 66" />
        <path d="M65 66 Q74 71 83 66" />
      </g>
    );
  }
  if (mood === 'cheer' || mood === 'proud') {
    return (
      <g fill="none" stroke={INK} stroke-width="3.4" stroke-linecap="round">
        <path d="M38 67 Q46 57 54 67" />
        <path d="M66 67 Q74 57 82 67" />
      </g>
    );
  }
  return (
    <g class="pip-eyes">
      <ellipse cx="46" cy="64" rx="9.5" ry="11" fill="#fff" />
      <ellipse cx="74" cy="64" rx="9.5" ry="11" fill="#fff" />
      <circle cx="47.5" cy={mood === 'sad' ? 68 : 66} r="6" fill={INK} />
      <circle cx="75.5" cy={mood === 'sad' ? 68 : 66} r="6" fill={INK} />
      <circle cx="50" cy={mood === 'sad' ? 65 : 62.5} r="2.2" fill="#fff" />
      <circle cx="78" cy={mood === 'sad' ? 65 : 62.5} r="2.2" fill="#fff" />
    </g>
  );
}

function Mouth({ mood }: { mood: PipMood }) {
  const line = { fill: 'none', stroke: INK, 'stroke-width': 3, 'stroke-linecap': 'round' } as const;
  switch (mood) {
    case 'cheer': case 'proud': case 'wave':
      return (
        <g>
          <path d="M50 77 Q60 94 70 77 Z" fill={MOUTH} />
          <path d="M54.5 85 Q60 81.5 65.5 85 Q60 90.5 54.5 85 Z" fill="#FF7E95" />
        </g>
      );
    case 'focus': case 'stern': return <path d="M54 81 L66 81" {...line} />;
    case 'worried': return <path d="M51 83 Q55.5 79 60 83 Q64.5 87 69 83" {...line} />;
    case 'sad': return <path d="M52 86 Q60 78 68 86" {...line} />;
    case 'sleepy': return <ellipse cx="60" cy="82" rx="3" ry="3.6" fill={MOUTH} />;
    default: return <path d="M52 79 Q60 87 68 79" {...line} />;
  }
}

/** Pip, the sprout. `still` drops every loop, for the small faces in toasts and lists. */
export function Pip({ mood = 'happy', size = 96, still, class: c, body = '#86CF6A' }: { mood?: PipMood; size?: number; still?: boolean; class?: string; body?: string }) {
  const arms = mood === 'cheer'
    ? [<ellipse key="l" cx="20" cy="54" rx="6" ry="10" transform="rotate(-28 20 54)" />, <ellipse key="r" cx="100" cy="54" rx="6" ry="10" transform="rotate(28 100 54)" />]
    : [
        <ellipse key="l" cx="21" cy="77" rx="6" ry="10" transform="rotate(22 21 77)" />,
        mood === 'wave'
          ? <g key="r" class="pip-wave"><ellipse cx="101" cy="58" rx="6" ry="10" transform="rotate(30 101 58)" /></g>
          : <ellipse key="r" cx="99" cy="77" rx="6" ry="10" transform="rotate(-22 99 77)" />,
      ];
  return (
    <svg class={cls('pip', 'm-' + mood, still && 'still', c)} viewBox="0 0 120 120" width={size} height={size} aria-hidden="true">
      <ellipse class="pip-shadow" cx="60" cy="111" rx="30" ry="4.5" fill="#000" opacity=".28" />
      <g class="pip-bob">
        <g fill="#5FA748">
          <ellipse cx="47" cy="105" rx="9" ry="4.5" />
          <ellipse cx="73" cy="105" rx="9" ry="4.5" />
        </g>
        <g fill={body} style={{ filter: 'brightness(.9)' }}>{arms}</g>
        <g class="pip-leaves">
          <path d="M60 31 Q59 22 61 15" fill="none" stroke="#4E9A3A" stroke-width="3.4" stroke-linecap="round" />
          <path d="M60 21 C52 10 38 9 33 14 C38 23 51 26 60 21 Z" fill="#5DB547" />
          <path d="M58 20 Q46 16 37 14.5" fill="none" stroke="#3F8C33" stroke-width="1.2" opacity=".6" />
          <path d="M61 17 C66 5 81 2 88 6 C84 16 71 21 61 17 Z" fill="#7DD35E" />
          <path d="M63 16 Q74 9 85 6.5" fill="none" stroke="#4E9A3A" stroke-width="1.2" opacity=".6" />
        </g>
        <path d="M60 28 C84 28 100 48 100 72 C100 94 84 106 60 106 C36 106 20 94 20 72 C20 48 36 28 60 28 Z" fill={body} />
        <path d="M23 82 C29 99 44 106 60 106 C76 106 91 99 97 82 C89 96 75 101 60 101 C45 101 31 96 23 82 Z" fill="#000" opacity=".11" />
        <ellipse cx="41" cy="45" rx="9" ry="5" transform="rotate(-35 41 45)" fill="#fff" opacity=".32" />
        <ellipse cx="60" cy="88" rx="21" ry="12" fill="#fff" opacity=".12" />
        {mood === 'focus' && (
          <g>
            <path d="M21 52 Q60 40 99 52 L99 59 Q60 47 21 59 Z" fill="#E2574C" />
            <path d="M97 54 l12 -6 l-3 9 Z M97 56 l10 6 l-7 3 Z" fill="#C9463D" />
          </g>
        )}
        <ellipse cx="34" cy="78" rx="6" ry="3.6" fill="#FF7E95" opacity=".45" />
        <ellipse cx="86" cy="78" rx="6" ry="3.6" fill="#FF7E95" opacity=".45" />
        <Eyes mood={mood} />
        {(mood === 'focus' || mood === 'stern') && (
          <g fill={body}>
            <path d="M34 50 L58 50 L58 61 L34 56 Z" />
            <path d="M62 50 L86 50 L86 56 L62 61 Z" />
          </g>
        )}
        {(mood === 'worried' || mood === 'sad') && (
          <g fill="none" stroke={INK} stroke-width="2.6" stroke-linecap="round">
            <path d="M37 52 Q45 50 53 45" />
            <path d="M67 45 Q75 50 83 52" />
          </g>
        )}
        {mood === 'stern' && (
          <g fill="none" stroke={INK} stroke-width="2.8" stroke-linecap="round">
            <path d="M37 48 L55 54" />
            <path d="M65 54 L83 48" />
          </g>
        )}
        {mood === 'sad' && <path class="pip-tear" d="M34 71 Q30.5 77 34 79.5 Q37.5 77 34 71 Z" fill="#7CC4FF" />}
        <Mouth mood={mood} />
      </g>
      {mood === 'sleepy' && (
        <g fill="#CFE6FF" font-family="Bricolage, sans-serif" font-weight="800">
          <text class="pip-z" x="92" y="34" font-size="13">z</text>
          <text class="pip-z" x="101" y="22" font-size="10">z</text>
        </g>
      )}
      {(mood === 'cheer' || mood === 'proud') && (
        <g fill="#FFD866">
          <path class="pip-spark" d="M14 30 l2.2 5 5 2.2 -5 2.2 -2.2 5 -2.2 -5 -5 -2.2 5 -2.2 Z" />
          <path class="pip-spark" d="M104 22 l1.6 3.6 3.6 1.6 -3.6 1.6 -1.6 3.6 -1.6 -3.6 -3.6 -1.6 3.6 -1.6 Z" />
          <path class="pip-spark" d="M108 86 l1.4 3 3 1.4 -3 1.4 -1.4 3 -1.4 -3 -3 -1.4 3 -1.4 Z" />
        </g>
      )}
    </svg>
  );
}

/** Pip with something to say. A tap makes it hop and moves to its next line. */
export function PipSays({ mood, lines, size = 92, class: c, children, label = 'Pip' }: {
  mood: PipMood; lines: string[]; size?: number; class?: string; children?: ComponentChildren; label?: string;
}) {
  const [i, setI] = useState(0);
  const [boing, setBoing] = useState(0);
  const key = lines.join('|');
  useEffect(() => setI(0), [key]);
  useEffect(() => {
    if (!boing) return;
    const t = setTimeout(() => setBoing(0), 650);
    return () => clearTimeout(t);
  }, [boing]);
  const line = lines.length ? lines[i % lines.length] : '';
  return (
    <div class={cls('pip-says', c)}>
      <button
        type="button"
        class={cls('pip-btn', boing > 0 && 'boing')}
        aria-label={`${label}: tap for another line`}
        onClick={() => {
          haptic('tap');
          setBoing(Date.now());
          if (lines.length > 1) setI((x) => x + 1);
        }}
      >
        <Pip mood={mood} size={size} />
      </button>
      {(line || children) && (
        <div class="bubble" key={i} aria-live="polite">
          {line && <p>{line}</p>}
          {children}
        </div>
      )}
    </div>
  );
}

/** What Pip feels and says about the day, from the coach's mood and the day's numbers. */
export function pipFor(s: State, now = new Date()): { mood: PipMood; lines: string[] } {
  const e = s.enforce;
  const h = now.getHours();
  const reels = reelTotal(e);
  const reelsOut = e.reels.limit !== null && reels >= e.reels.limit;
  const streak = s.wallet.streak;
  const streakLine = streak >= 2 ? [`${streak}-day streak! Let's not let it wilt.`] : [];
  if (e.focus) return { mood: 'focus', lines: ['Shh… our tree is growing.', "I'm guarding the door. You do the work.", 'Every minute is a new branch.', "Stay with it. I'm right here."] };
  if (e.lockdown.active) return { mood: 'worried', lines: ["Uh-oh, we're locked down. One 25-minute session clears it.", "I know, I know. One focused session and we're free.", "Let's fix this together. 25 minutes."] };
  if (h >= 23 || h < 5) return { mood: 'sleepy', lines: ["It's late… phones down, lights out?", 'Sleepy forest time. See you tomorrow.'] };
  if (reelsOut) return { mood: 'worried', lines: ['Gloop ate every reel today. Closed till midnight.', 'No more reels today. More time for us!'] };
  const c = s.coach;
  switch (c?.mood) {
    case 'done': return { mood: 'cheer', lines: ["Goal done! I'm so proud of you.", "That's the day won. Anything more is a bonus.", ...streakLine] };
    case 'ahead': return { mood: 'proud', lines: ["Whoa, ahead of pace! I'm impressed.", "You're on fire today. Not literally. I'm a plant.", ...streakLine] };
    case 'onTrack': return { mood: 'happy', lines: ['Nice pace today. Keep it rolling!', 'Steady wins the forest.', ...streakLine] };
    case 'behind': return { mood: 'wave', lines: ["Psst! We're a little behind. One short session catches us up.", "Let's plant something. Just 25 minutes?", "The day's not over. One tree at a time."] };
    case 'rest': return { mood: 'sleepy', lines: ['Rest is part of growing too.', "Feet up. You've earned it."] };
  }
  return { mood: 'wave', lines: ["Hi! I'm Pip. Let's grow a forest together.", "Pick a length and I'll keep the distractions out.", ...streakLine] };
}

// ---- Gloop, the reel slime ---------------------------------------------------------------------

/** How full Gloop is: reels over the limit. A limit of 0 is real ("no reels"), so a clean day
 *  under it keeps Gloop asleep and any reel at all fills it. With no limit it grows towards 60. */
export function gloopLevel(total: number, limit: number | null) {
  if (limit === null) return Math.min(1, total / 60);
  if (limit === 0) return total > 0 ? 1.15 : 0;
  return total / limit;
}

const GLOOP_STOPS: [number, [number, number, number]][] = [[0, [169, 139, 255]], [0.6, [224, 107, 208]], [1, [255, 122, 77]]];

function gloopColor(level: number) {
  const k = Math.max(0, Math.min(1, level));
  let i = 0;
  while (i < GLOOP_STOPS.length - 2 && k > GLOOP_STOPS[i + 1][0]) i++;
  const [a, ca] = GLOOP_STOPS[i];
  const [b, cb] = GLOOP_STOPS[i + 1];
  const t = (k - a) / (b - a || 1);
  return `rgb(${ca.map((v, j) => Math.round(v + (cb[j] - v) * t)).join(',')})`;
}

/** Gloop grows with the reels watched today: `level` is reels over the limit (0..1, more past
 *  it). Small and dozing on a clean day, round and grinning at the limit. */
export function Gloop({ level, size = 110 }: { level: number; size?: number }) {
  const k = Math.max(0, level);
  const scale = 0.7 + 0.36 * Math.min(1.15, k);
  const col = gloopColor(k);
  const sleepy = k < 0.15;
  const full = k >= 1;
  return (
    <svg class={cls('gloop', full && 'full')} viewBox="0 0 120 120" width={size} height={size} aria-hidden="true">
      <ellipse cx="60" cy="110" rx={34 * scale} ry="4.5" fill="#000" opacity=".28" style={{ transition: 'rx .8s' }} />
      <g class="gloop-grow" style={{ transform: `scale(${scale})` }}>
        <g class="gloop-body">
          <path d="M20 96 C14 70 30 38 60 38 C90 38 106 70 100 96 C97 106 86 105 82 100 C78 108 68 109 64 102 C58 109 48 108 44 100 C38 106 23 106 20 96 Z" fill={col} style={{ transition: 'fill .8s' }} />
          <path d="M24 92 C30 100 40 102 46 96 C52 104 62 104 66 97 C72 103 82 102 88 96 C94 100 98 96 100 90 C98 100 92 104 84 100 C78 107 69 107 64 101 C58 107 48 107 44 100 C36 104 26 101 24 92 Z" fill="#000" opacity=".14" />
          <ellipse cx="40" cy="54" rx="8" ry="4.5" transform="rotate(-30 40 54)" fill="#fff" opacity=".35" />
          <rect x="45" y="72" width="30" height="21" rx="5" fill="#160C2A" opacity=".55" />
          <path d="M57 77.5 L66 82.5 L57 87.5 Z" fill="#fff" opacity=".85" />
          {sleepy ? (
            <g fill="none" stroke="#1A0F2E" stroke-width="3" stroke-linecap="round">
              <path d="M41 57 Q48 61 55 57" />
              <path d="M65 57 Q72 61 79 57" />
            </g>
          ) : (
            <g class="gloop-eyes">
              <circle cx="48" cy="56" r="8" fill="#fff" />
              <circle cx="72" cy="56" r="8" fill="#fff" />
              <circle cx="48.5" cy="59.5" r="4" fill="#1A0F2E" />
              <circle cx="71.5" cy="59.5" r="4" fill="#1A0F2E" />
            </g>
          )}
          {full ? (
            <g>
              <path d="M44 66 Q60 80 76 66 Z" fill="#1A0F2E" />
              <path d="M49 67 l3 4 3 -4 M65 67 l3 4 3 -4" fill="#fff" />
              <path class="gloop-drool" d="M70 71 q2 6 0 9 q-2 -3 0 -9 Z" fill="#CFE6FF" opacity=".8" />
            </g>
          ) : sleepy ? (
            <ellipse cx="60" cy="67" rx="2.6" ry="3" fill="#1A0F2E" />
          ) : (
            <path d="M48 66 Q60 75 72 66" fill="none" stroke="#1A0F2E" stroke-width="3" stroke-linecap="round" />
          )}
        </g>
      </g>
    </svg>
  );
}

/** Restarts a CSS animation by toggling a class off and on, for one-off reactions. */
export function useBump(dep: unknown): string {
  const [on, setOn] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setOn(false);
    const r = requestAnimationFrame(() => setOn(true));
    const t = setTimeout(() => setOn(false), 700);
    return () => { cancelAnimationFrame(r); clearTimeout(t); };
  }, [dep]);
  return on ? 'bump' : '';
}
