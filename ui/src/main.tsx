import { render } from 'preact';
import { BrandMark } from './components/BrandMark';
import { useEffect, useState } from 'preact/hooks';
import { boot, booted, connect, link, refresh, say, session, signOut, state, toast } from './api';
import { bridge, motionReduced, pageHidden } from './bridge';
import { applyLook, celebrate, installHaptics } from './fx';
import { Pip, PipSays, pipFor, type PipMood } from './components/Pip';
import { HatchDefs, Icon, Medal, TIERS } from './components/ui';
import { UpdateBanner } from './components/UpdateBanner';
import { cls, dur, plural, reelTotal } from './lib';
import type { Achievement } from './types';
import { Login } from './screens/Login';
import { Today } from './screens/Today';
import { FocusScreen } from './screens/Focus';
import { Tasks } from './screens/Tasks';
import { Insights } from './screens/Insights';
import { Grove } from './screens/Grove';
import { Rewards } from './screens/Rewards';
import { Limits } from './screens/Limits';
import { Devices } from './screens/Devices';
import { applyAccent } from './screens/accent';
import { applySeason } from './components/season';
import { startLiveWeather } from './components/weather';
import { go, route, type Route } from './nav';
import './styles.css';

// Each page's hue (main[data-route] in styles.css): the nav icon wears it when active.
const routes: { id: Route; label: string; icon: string; desc: string; hue: string; primary?: boolean }[] = [
  { id: 'today', label: 'Today', icon: 'today', desc: '', hue: '#E6B45E', primary: true },
  { id: 'focus', label: 'Focus', icon: 'focus', desc: '', hue: '#9CCB7E', primary: true },
  { id: 'tasks', label: 'Tasks', icon: 'tasks', desc: '', hue: '#B3A1DB', primary: true },
  { id: 'insights', label: 'Insights', icon: 'insights', desc: '', hue: '#8DB3D3', primary: true },
  { id: 'grove', label: 'Grove', icon: 'grove', desc: 'Your forest, week by week', hue: '#6FC09A' },
  { id: 'rewards', label: 'Rewards', icon: 'rewards', desc: 'Trophies, quests, free time', hue: '#E2BE62' },
  { id: 'limits', label: 'Limits', icon: 'limits', desc: 'Reels, app limits, quiet hours', hue: '#E2907F' },
  { id: 'devices', label: 'Devices', icon: 'devices', desc: 'This device, the rest, your account', hue: '#8EBDBF' },
];

function Screen() {
  switch (route.value) {
    case 'focus': return <FocusScreen />;
    case 'tasks': return <Tasks />;
    case 'insights': return <Insights />;
    case 'grove': return <Grove />;
    case 'rewards': return <Rewards />;
    case 'limits': return <Limits />;
    case 'devices': return <Devices />;
    default: return <Today />;
  }
}

/** Achievement pop-ups, one at a time, for unlocks this device hasn't shown yet. The first run
 *  on a device (no pref yet) folds the backlog into one line instead of thirty pop-ups. */
function AchievementPops() {
  const list = state.value?.achievements ?? [];
  const [queue, setQueue] = useState<Achievement[]>([]);
  const [out, setOut] = useState(false);
  useEffect(() => {
    const got = list.filter((a) => a.unlocked > 0);
    if (!got.length) return;
    const newest = Math.max(...got.map((a) => a.unlocked));
    const seen = Number(bridge.pref('achSeen') || 0);
    if (!seen) {
      bridge.pref('achSeen', String(newest));
      say(`${plural(got.length, 'achievement')} unlocked from your history. See Rewards.`, 'good');
      return;
    }
    const fresh = got.filter((a) => a.unlocked > seen).sort((a, b) => a.unlocked - b.unlocked || a.tier - b.tier);
    if (!fresh.length) return;
    bridge.pref('achSeen', String(newest));
    celebrate({ big: true });
    setQueue((q) => [...q, ...fresh.filter((f) => !q.some((x) => x.id === f.id))]);
  }, [list.map((a) => a.unlocked).join()]);
  const cur = queue[0];
  useEffect(() => {
    if (!cur) return;
    setOut(false);
    const a = setTimeout(() => setOut(true), 4600);
    const b = setTimeout(() => setQueue((q) => q.slice(1)), 5000);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [cur?.id]);
  if (!cur) return null;
  return (
    <button key={cur.id} class={cls('ach-pop', out && 'out')} style={{ '--tier': TIERS[cur.tier].color } as any} role="status" onClick={() => { setQueue((q) => q.slice(1)); go('rewards'); }}>
      <Medal tier={cur.tier} group={cur.group} size={46} />
      <span class="grow">
        <span class="k">Achievement unlocked · {TIERS[cur.tier].name}</span>
        <b>{cur.title}</b>
        <span class="muted small">+{cur.coins} coins · +{cur.xp} XP{cur.breaks ? ` · +${cur.breaks} min free time` : ''}</span>
      </span>
    </button>
  );
}

function Shell() {
  const [more, setMore] = useState(false);
  const s = state.value;
  const focusOn = !!s?.enforce.focus;
  const overdue = s?.enforce.lockdown.active;
  const badge: Partial<Record<Route, string>> = {};
  if (focusOn) badge.focus = '•';
  if (overdue) badge.tasks = '!';
  const claimable = s?.quests.filter((q) => q.progress >= q.goal && !q.claimed).length ?? 0;
  if (claimable) badge.rewards = String(claimable);
  const moreBadge = routes.some((r) => !r.primary && badge[r.id]);
  useEffect(() => {
    if (!more) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setMore(false);
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [more]);
  const pip = s ? pipFor(s) : null;
  const primary = routes.filter((r) => r.primary);
  const tabIndex = Math.max(0, primary.findIndex((r) => r.id === route.value));
  const onPrimary = primary.some((r) => r.id === route.value);
  return (
    <div class={cls('shell', bridge.kind === 'android' && 'is-android')} data-route={route.value}>
      <Ambient />
      <aside class="side">
        <div class="brand">
          <span class="brand-mark"><BrandMark /></span>
          <span>Canopy</span>
        </div>
        <nav>
          {routes.map((r) => (
            <button key={r.id} class={cls('side-link', route.value === r.id && 'on')} style={{ '--nav': r.hue } as any} title={r.label} aria-label={r.label} onClick={() => go(r.id)}>
              <Icon name={r.icon} size={19} />
              <span>{r.label}</span>
              {badge[r.id] && <em class="badge">{badge[r.id]}</em>}
            </button>
          ))}
        </nav>
        {s && (
          <div class="side-foot">
            {pip && (
              <div class="side-pip">
                <PipSays mood={pip.mood} lines={[]} size={50} />
                <span>{pip.lines[0]}</span>
              </div>
            )}
            <div class="side-stat"><Icon name="coffee" size={15} /> Free time <b>{s.wallet.breaks} min</b></div>
            <div class="side-stat"><Icon name="coin" size={15} /> Coins <b>{s.wallet.coins}</b></div>
            <div class="side-stat"><Icon name="flame" size={15} /> Streak <b>{plural(s.wallet.streak, 'day')}</b></div>
            <div class="side-stat"><Icon name="reel" size={15} /> Reels <b>{reelTotal(s.enforce)}{s.enforce.reels.limit !== null ? ` / ${s.enforce.reels.limit}` : ''}</b></div>
            <div class="side-stat"><Icon name="clock" size={15} /> Screen <b>{dur(s.today.seconds)}</b></div>
            <div class={cls('link-dot', link.value)}>{link.value === 'online' ? 'Synced' : link.value === 'offline' ? 'Offline, retrying' : 'Connecting'}</div>
          </div>
        )}
      </aside>
      <main data-route={route.value}>
        {link.value === 'offline' && <div class="offline-bar">Offline. Limits still apply from the last sync.</div>}
        <UpdateBanner />
        {/* Keyed by route so each page plays its arrival animation when you switch to it. */}
        <div key={route.value} style={{ display: 'contents' }}><Screen /></div>
      </main>
      <nav class="tabbar">
        <span class="tab-ind" style={{ '--i': onPrimary ? tabIndex : primary.length } as any} aria-hidden="true" />
        {primary.map((r) => (
          <button key={r.id} class={cls('tab', route.value === r.id && 'on')} style={{ '--nav': r.hue } as any} onClick={() => go(r.id)}>
            <Icon name={r.icon} size={21} />
            <span>{r.label}</span>
            {badge[r.id] && <em class="badge">{badge[r.id]}</em>}
          </button>
        ))}
        <button class={cls('tab', !onPrimary && 'on')} style={{ '--nav': routes.find((r) => r.id === route.value)?.hue } as any} onClick={() => setMore(true)}>
          <Icon name="more" size={21} />
          <span>More</span>
          {moreBadge && <em class="badge">•</em>}
        </button>
      </nav>
      {more && (
        <div class="sheet-backdrop" onClick={() => setMore(false)}>
          <div class="sheet" role="dialog" aria-modal="true" aria-label="More" onClick={(e) => e.stopPropagation()}>
            {pip && <div class="more-pip"><PipSays mood={pip.mood} lines={pip.lines} size={64} /></div>}
            <div class="more-list">
              {routes.filter((r) => !r.primary).map((r) => (
                <button key={r.id} class={cls('more-item', route.value === r.id && 'on')} style={{ '--nav': r.hue } as any} onClick={() => { setMore(false); go(r.id); }}>
                  <span class="more-icon"><Icon name={r.icon} size={20} /></span>
                  <span class="grow"><b>{r.label}</b><span class="muted small">{r.desc}</span></span>
                  {badge[r.id] && <em class="badge">{badge[r.id]}</em>}
                  <Icon name="chevR" size={16} class="chev" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      <AchievementPops />
    </div>
  );
}

const TOAST_MOOD: Record<string, PipMood> = { good: 'cheer', bad: 'worried', plain: 'happy' };

/** The page's light: three soft pools under the glass, the first in the page's own hue. Static
 *  (no loop), so it costs one paint, not one per frame. */
function Ambient() {
  return <div class="ambient" aria-hidden="true"><i class="a1" /><i class="a2" /><i class="a3" /></div>;
}

function Splash() {
  return (
    <div class="splash">
      <Ambient />
      <div class="splash-in">
        <Pip mood="wave" size={120} />
        <b>Canopy</b>
      </div>
    </div>
  );
}

/** Signed in, but the first load failed. Limits still hold on the device; this only says so. */
function Unreachable() {
  const [busy, setBusy] = useState(false);
  if (link.value !== 'offline') return <Splash />;
  return (
    <div class="splash">
      <Ambient />
      <div class="unreachable">
        <Pip mood="sad" size={120} />
        <h2>Can't reach your Canopy server</h2>
        <p class="muted">{session.value?.server.replace(/^https?:\/\//, '')} isn't answering. This device keeps enforcing the limits it last received.</p>
        <button class="btn btn-primary" disabled={busy} onClick={async () => { setBusy(true); await refresh(); connect(); setBusy(false); }}>{busy ? 'Trying…' : 'Try again'}</button>
        <button class="btn btn-quiet" onClick={() => signOut(false)}>Sign out</button>
      </div>
    </div>
  );
}

function App() {
  useEffect(() => {
    applyAccent();
    applySeason();
    startLiveWeather();
    void boot();
    const h = () => {
      const r = location.hash.slice(1) as Route;
      if (routes.some((x) => x.id === r)) route.value = r;
    };
    addEventListener('hashchange', h);
    return () => removeEventListener('hashchange', h);
  }, []);
  const t = toast.value;
  return (
    <>
      {!booted.value ? <Splash /> : session.value && state.value ? <Shell /> : session.value ? <Unreachable /> : <Login />}
      <HatchDefs />
      {t && <div key={t.id} class={cls('toast', 'toast-' + t.tone)} role="status"><Pip still mood={TOAST_MOOD[t.tone]} size={36} /><span>{t.text}</span></div>}
    </>
  );
}

// The Android WebView reports 100vh as 0, so every viewport height comes from here instead
// (styles.css --app-h). Updated on resize: rotation, split screen, a keyboard opening.
const setAppHeight = () => document.documentElement.style.setProperty('--app-h', `${innerHeight}px`);
setAppHeight();
addEventListener('resize', setAppHeight);
applyLook();
installHaptics();
// Hidden page: every CSS loop pauses (styles.css :root.idle).
const setIdle = () => document.documentElement.classList.toggle('idle', pageHidden());
document.documentElement.classList.toggle('reduce-motion', motionReduced());
setIdle();
document.addEventListener('visibilitychange', setIdle);

render(<App />, document.getElementById('app')!);
