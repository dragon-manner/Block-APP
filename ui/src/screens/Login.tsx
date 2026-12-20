import { useState } from 'preact/hooks';
import { authCall, DEFAULT_SERVER, retiredServer } from '../api';
import { bridge } from '../bridge';
import { Button, Field } from '../components/ui';
import { PipSays } from '../components/Pip';

export function Login() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const last = bridge.pref('lastServer');
  const [server, setServer] = useState(last && !retiredServer(last) ? last : DEFAULT_SERVER);
  const [showServer, setShowServer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await authCall(server, mode, email, pw);
    } catch (x: any) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="login">
      <div class="ambient" aria-hidden="true"><i class="a1" /><i class="a2" /><i class="a3" /></div>
      <PipSays mood="wave" size={86} lines={mode === 'register' ? ["Welcome! I'm Pip. Let's grow your first tree.", 'One account for your phone, laptop and browser.'] : ["Hi! I'm Pip. Welcome back.", 'Sign in and let\'s grow a forest.']} />
      <h1 class="display">Canopy</h1>
      <p class="lede">One account across your phone, laptop and browser. Reels, apps and focus, all under one canopy.</p>
      <form class="login-form" onSubmit={submit}>
        <Field label="Email">
          <input type="email" autocomplete="email" required value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} />
        </Field>
        <Field label="Password" hint={mode === 'register' ? 'At least 8 characters.' : undefined}>
          <input type="password" autocomplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={8} value={pw} onInput={(e) => setPw((e.target as HTMLInputElement).value)} />
        </Field>
        {showServer ? (
          <Field label="Sync server" hint="Your own Canopy server. Every device must use the same one.">
            <input type="url" required value={server} onInput={(e) => setServer((e.target as HTMLInputElement).value)} />
          </Field>
        ) : (
          <button type="button" class="link small" onClick={() => setShowServer(true)}>
            Server: {server.replace(/^https?:\/\//, '')}
          </button>
        )}
        {err && <p class="error">{err}</p>}
        <Button type="submit" disabled={busy}>{busy ? 'One moment…' : mode === 'login' ? 'Sign in' : 'Create account'}</Button>
        <button type="button" class="link" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setErr(''); }}>
          {mode === 'login' ? 'First time? Create the account' : 'Already have an account? Sign in'}
        </button>
      </form>
    </div>
  );
}
