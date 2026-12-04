// The popup: what Canopy is doing in this browser right now, and anything that leaves a gap.

// chrome.* first: Firefox has it too, with callbacks, while its browser.* ignores a callback and a
// call waiting on one never returns.
const api = globalThis.chrome ?? globalThis.browser;
const out = document.getElementById('out');

const reasons = { focus: 'focus', lockdown: 'lockdown', quiet: 'quiet hours', limit: 'limit used', reels: 'reels' };

function card() {
  const c = document.createElement('div');
  c.className = 'card';
  out.appendChild(c);
  const add = (tag, text, cls) => {
    const el = document.createElement(tag);
    el.textContent = text;
    if (cls) el.className = cls;
    c.appendChild(el);
    return el;
  };
  return add;
}

const mins = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.max(0, Math.ceil(s / 60))} min`);

function render(s, domain) {
  out.textContent = '';
  const p = s && s.policy;
  if (!s || (!s.ok && !p)) {
    const add = card();
    add('div', 'Canopy desktop is not running', 'bad');
    add('div', 'Nothing is counted or blocked in this browser until it is. Start Canopy on this computer.', 'muted');
    return;
  }
  if (s.fromCache) {
    const add = card();
    add('div', 'Canopy desktop is not running', 'bad');
    add('div', 'Today\'s blocks still hold from the last check, but nothing is counted until it\'s back.', 'muted');
  }
  const d = s.data || {};
  if (!(d.signedIn ?? p?.signedIn)) {
    const add = card();
    add('div', 'Signed out', 'bad');
    add('div', 'Open Canopy on this computer and sign in.', 'muted');
    return;
  }

  if (domain) {
    const add = card();
    add('div', domain.replace(/^www\./, ''), 'label');
    if (s.site) add('div', s.site.verdict.message || 'Blocked right now', 'bad');
    else if (typeof d.left === 'number') add('div', d.left > 0 ? `${mins(d.left)} left today, across your devices` : 'Today\'s time is used up', d.left > 300 ? 'muted' : 'bad');
    else add('div', 'No limit on this site', 'muted');
  }

  const r = (p && p.reels) || d.reels || {};
  {
    const add = card();
    add('div', 'Reels today', 'label');
    add('div', r.limit == null ? String(r.total ?? 0) : `${r.total ?? 0} / ${r.limit}`, 'big');
    add('div', r.allowed ? (r.remaining == null ? 'No reel limit' : `${r.remaining} left on every device`) : r.verdict?.message || 'Reels are closed', r.allowed ? 'muted' : 'bad');
  }

  const focus = (p && p.focus) || d.focus;
  if (focus) {
    const add = card();
    add('div', 'Focus session running', 'good');
    if (focus.label) add('div', focus.label, 'muted');
    if (focus.ends) add('div', `Until ${new Date(focus.ends).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`, 'muted');
  }

  if (p && p.blocked.length) {
    const add = card();
    add('div', `Blocked right now · ${p.blocked.length}`, 'label');
    const ul = add('ul', '');
    for (const b of p.blocked.slice(0, 8)) {
      const li = document.createElement('li');
      const a = document.createElement('span');
      a.textContent = b.name;
      const z = document.createElement('span');
      z.textContent = reasons[b.verdict.reason] || b.verdict.reason;
      li.append(a, z);
      ul.appendChild(li);
    }
    if (p.blocked.length > 8) add('div', `and ${p.blocked.length - 8} more`, 'muted');
  }

  if (s.incognitoAllowed === false) {
    const add = card();
    add('div', 'Private windows aren\'t covered', 'bad');
    add('div', `Turn on "Allow in ${s.browser === 'Edge' ? 'InPrivate' : s.browser === 'Firefox' ? 'private windows' : 'Incognito'}" for Canopy in the browser's extension settings, or a private window counts and blocks nothing.`, 'muted');
  }
}

api.tabs?.query({ active: true, currentWindow: true }, (tabs) => {
  let domain = '';
  try {
    const u = new URL(tabs?.[0]?.url || '');
    if (/^https?:$/.test(u.protocol)) domain = u.hostname;
  } catch {}
  api.runtime.sendMessage({ type: 'status', domain }, (s) => render(s, domain));
});
