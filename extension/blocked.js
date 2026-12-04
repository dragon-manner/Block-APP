// The page a blocked site's load is redirected to (background.js browser rules). It checks the
// policy every few seconds and offers the site again once the block is over (a focus round
// ended, a break started), since the rule that sent it here no longer holds.

// chrome.* first: Firefox has it too, with callbacks, while its browser.* ignores a callback and a
// call waiting on one never returns.
const api = globalThis.chrome ?? globalThis.browser;
const q = new URLSearchParams(location.search);
const reason = q.get('r') || '';
const name = q.get('n') || '';
const kind = q.get('k') || 'site';
const domain = q.get('d') || '';

const titles = {
  focus: 'Back to focus',
  lockdown: 'Lockdown',
  quiet: 'Quiet hours',
  limit: 'Done for today',
  reels: 'Reel limit reached',
};

document.getElementById('t').textContent = titles[reason] || 'Blocked';
document.getElementById('msg').textContent = q.get('m') || `${name || 'This site'} is blocked right now.`;
document.title = `${name || 'Blocked'} · Canopy`;
if (reason === 'lockdown' || reason === 'limit' || reason === 'reels') document.body.classList.add('ember');

document.getElementById('back').addEventListener('click', () => {
  if (history.length > 1) history.back();
  else location.href = 'about:blank';
});

// The home page of what was blocked, for when it opens again. Reel pages go to the site's
// front page, not back into the feed.
const home = kind === 'reels' || !domain ? null : 'https://' + domain;

function check() {
  try {
    api.runtime.sendMessage({ type: 'status', domain }, (s) => {
      void api.runtime.lastError;
      const p = s && s.policy;
      if (!p) return;
      const open = kind === 'reels' ? p.reels && p.reels.allowed : !s.site;
      const a = document.getElementById('open');
      if (open) {
        document.getElementById('t').textContent = kind === 'reels' ? 'Reels are open again' : `${name || 'It'}'s open again`;
        document.getElementById('msg').textContent = 'The block that sent you here has ended.';
        if (home) {
          a.href = home;
          a.textContent = `Open ${name}`;
          a.hidden = false;
        }
      }
    });
  } catch {}
}
setInterval(check, 5000);
