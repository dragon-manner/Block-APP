import { useState } from 'preact/hooks';
import { authCall, DEFAULT_SERVER, publicCall, retiredServer, say } from '../api';
import { bridge, haptic } from '../bridge';
import { Button, Field, Icon } from '../components/ui';
import { PipSays } from '../components/Pip';

type Mode = 'login' | 'register' | 'forgot';

export function Login() {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const last = bridge.pref('lastServer');
  const [server, setServer] = useState(last && !retiredServer(last) ? last : DEFAULT_SERVER);
  const [showServer, setShowServer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // Forgot password (server password.go): step 1 asks the server for a code, step 2 (sent)
  // takes the code from the server's log and a new password.
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');

  const switchTo = (m: Mode) => {
    setMode(m);
    setErr('');
    setSent(false);
    setCode('');
    if (m === 'forgot') setPw('');
  };

  const submit = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      if (mode !== 'forgot') {
        await authCall(server, mode, email, pw);
      } else if (!sent) {
        await publicCall(server, '/password/forgot', { email });
        setSent(true);
        haptic('success');
      } else {
        await publicCall(server, '/password/reset', { email, code, password: pw });
        say('Password changed. Welcome back!', 'good');
        await authCall(server, 'login', email, pw);
      }
    } catch (x: any) {
      setErr(x.message);
      haptic('reject');
    } finally {
      setBusy(false);
    }
  };

  const host = (() => {
    try {
      return new URL(server).hostname;
    } catch {
      return 'your-server';
    }
  })();
  // The code only ever goes to the server's own log: whoever can run this is the server's owner.
  const cmd = `ssh root@${host} "journalctl -u keel-server --since '-20 min' | grep 'reset code'"`;
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // No clipboard permission (some WebViews): the command is selectable as a whole instead.
      setErr('Copy failed. Press and hold the command to select it.');
    }
  };

  const serverRow = showServer ? (
    <Field label="Sync server" hint="Your own Canopy server. Every device must use the same one.">
      <input type="url" required value={server} onInput={(e) => setServer((e.target as HTMLInputElement).value)} />
    </Field>
  ) : (
    <button type="button" class="link small" onClick={() => setShowServer(true)}>
      Server: {server.replace(/^https?:\/\//, '')}
    </button>
  );

  const pip = mode === 'forgot'
    ? sent
      ? { mood: 'happy' as const, lines: ['Your server has the code. Only you can read it.', 'Type it in with a new password and we are back.'] }
      : { mood: 'worried' as const, lines: ['Forgot it? Happens to the best sprouts.', "No email needed. Your server keeps the key."] }
    : mode === 'register'
      ? { mood: 'wave' as const, lines: ["Welcome! I'm Pip. Let's grow your first tree.", 'One account for your phone, laptop and browser.'] }
      : { mood: 'wave' as const, lines: ["Hi! I'm Pip. Welcome back.", "Sign in and let's grow a forest."] };

  return (
    <div class="login">
      <div class="ambient" aria-hidden="true"><i class="a1" /><i class="a2" /><i class="a3" /></div>
      <PipSays key={mode + sent} mood={pip.mood} size={86} lines={pip.lines} />
      {mode === 'forgot' ? (
        <>
          <h1 class="display login-title">{sent ? 'Check your server' : 'Reset password'}</h1>
          {sent ? (
            <p class="lede">If <b>{email}</b> has an account, a one-time code is in your server's log now. It works once, for 15 minutes. On the computer you manage the server from, run:</p>
          ) : (
            <p class="lede">Canopy doesn't send email. Instead your server writes a one-time code to its own log, which only you can read.</p>
          )}
        </>
      ) : (
        <>
          <h1 class="display">Canopy</h1>
          <p class="lede">One account across your phone, laptop and browser. Reels, apps and focus, all under one canopy.</p>
        </>
      )}
      <form class="login-form" onSubmit={submit}>
        {mode === 'forgot' && sent ? (
          <>
            <div class="cmd-row">
              <code class="cmd">{cmd}</code>
              <button type="button" class="icon-btn" aria-label="Copy the command" onClick={copy}><Icon name={copied ? 'check' : 'copy'} size={18} /></button>
            </div>
            <Field label="Reset code" hint="Looks like 7K2M-QX9D. Dashes and capitals don't matter.">
              <input type="text" inputMode="text" autocomplete="one-time-code" autocapitalize="characters" spellcheck={false} required value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value)} />
            </Field>
            <Field label="New password" hint="At least 8 characters. Devices already signed in stay signed in.">
              <input type="password" autocomplete="new-password" required minLength={8} value={pw} onInput={(e) => setPw((e.target as HTMLInputElement).value)} />
            </Field>
          </>
        ) : (
          <>
            <Field label="Email">
              <input type="email" autocomplete="email" required value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} />
            </Field>
            {mode !== 'forgot' && (
              <Field label="Password" hint={mode === 'register' ? 'At least 8 characters.' : undefined}>
                <input type="password" autocomplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={8} value={pw} onInput={(e) => setPw((e.target as HTMLInputElement).value)} />
              </Field>
            )}
            {mode === 'login' && (
              <button type="button" class="link small forgot-link" onClick={() => switchTo('forgot')}>Forgot password?</button>
            )}
            {serverRow}
          </>
        )}
        {err && <p class="error">{err}</p>}
        <Button type="submit" disabled={busy}>
          {busy ? 'One moment…' : mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : sent ? 'Set new password and sign in' : 'Get a reset code'}
        </Button>
        {mode === 'forgot' ? (
          <div class="login-links">
            {sent && <button type="button" class="link small" onClick={() => { setSent(false); setCode(''); setErr(''); }}>Send a new code</button>}
            <button type="button" class="link small" onClick={() => switchTo('login')}>Back to sign in</button>
          </div>
        ) : (
          <button type="button" class="link" onClick={() => switchTo(mode === 'login' ? 'register' : 'login')}>
            {mode === 'login' ? 'First time? Create the account' : 'Already have an account? Sign in'}
          </button>
        )}
      </form>
    </div>
  );
}
