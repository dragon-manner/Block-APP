import { useEffect, useState } from 'preact/hooks';
import { bridge, haptic } from '../bridge';
import { Button, Icon } from './ui';

// "Canopy 2.1 is out · Update" on the phone. The check, download and install all happen natively
// (android/.../sync/Updater.kt); this only shows the state and forwards the tap. Polls fast
// only while something is moving, so an idle screen costs nothing.

type U = { state: string; current: string; latest: string; notes: string; size: number; available: boolean; progress: number; error: string | null };

export function UpdateBanner() {
  const [u, setU] = useState<U | null>(null);
  const [hidden, setHidden] = useState(false);
  const busy = u && ['checking', 'downloading', 'installing', 'permission'].includes(u.state);
  useEffect(() => {
    if (bridge.kind !== 'android') return;
    let live = true;
    const read = async (name = 'update') => {
      const r = (await bridge.action(name)) as U | null;
      if (live && r && 'state' in r) setU(r);
    };
    void read('checkUpdate');
    // Coming back from "Install unknown apps" or the installer: pick the new state up at once.
    const vis = () => document.visibilityState === 'visible' && read();
    document.addEventListener('visibilitychange', vis);
    // Devices → "Check for updates" announces a fresh result.
    const nudge = () => void read();
    addEventListener('keel-update', nudge);
    const t = setInterval(read, busy ? 700 : 60_000);
    return () => {
      live = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', vis);
      removeEventListener('keel-update', nudge);
    };
  }, [busy]);
  if (!u || hidden || bridge.kind !== 'android') return null;
  const show = u.available || u.state === 'downloading' || u.state === 'installing' || u.state === 'permission' || (u.state === 'error' && u.available);
  if (!show) return null;
  const mb = u.size ? ` · ${(u.size / 1048576).toFixed(1)} MB` : '';
  const go = async () => {
    haptic('tap');
    setU(((await bridge.action('installUpdate')) as U) ?? u);
  };
  return (
    <div class="update-bar">
      <Icon name="bolt" size={20} />
      <div class="grow">
        {u.state === 'downloading' ? (
          <>
            <b>Downloading Canopy {u.latest}… {Math.round(u.progress * 100)}%</b>
            <div class="meter mt-s"><div class="meter-fill" style={{ width: `${u.progress * 100}%`, background: 'var(--ink-950)', animation: 'none' }} /></div>
          </>
        ) : u.state === 'installing' ? (
          <b>Installing Canopy {u.latest}. Confirm on the next screen if Android asks.</b>
        ) : u.state === 'permission' ? (
          <b>Turn on "Allow from this source" for Canopy, come back, and tap Update again.</b>
        ) : (
          <>
            <b>Canopy {u.latest} is out</b>
            <span class="small block">{u.state === 'error' && u.error ? u.error : `You have ${u.current}${mb}`}</span>
          </>
        )}
      </div>
      {(u.state === 'available' || u.state === 'current' || u.state === 'error' || u.state === 'permission' || u.state === 'idle') && (
        <Button small kind="primary" onClick={go}>Update</Button>
      )}
      {!busy && <button class="icon-btn subtle" aria-label="Later" onClick={() => setHidden(true)}><Icon name="close" size={16} /></button>}
    </div>
  );
}
