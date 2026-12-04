// Keel content script: tells the desktop app which site is in front and whether a video is
// playing, counts short-form videos, and puts up the wall when the shared limits say so.
// Reels are recognised by the id in the URL where the site has one (YouTube Shorts, Instagram,
// Facebook), and by the playing video's permalink on TikTok's feed, where the URL never changes.
//
// The background worker blocks page loads itself (blocked.html); this wall is for what that
// can't reach: a page already open when a limit runs out, and in-page navigation.

(() => {
  if (window.top !== window) return;
  // chrome.* first: Firefox has it too, with callbacks, while its browser.* ignores a callback
  // and a call waiting on one never returns.
  const api = globalThis.chrome ?? globalThis.browser;
  const host = location.hostname.replace(/^www\./, '');
  if (!/^https?:$/.test(location.protocol)) return;

  const send = (msg) =>
    new Promise((resolve) => {
      try {
        api.runtime.sendMessage(msg, (r) => {
          void api.runtime.lastError;
          resolve(r || null);
        });
      } catch {
        resolve(null); // extension reloaded underneath this page
      }
    });

  // ---- Reel recognition -------------------------------------------------------------------

  function reelId() {
    const p = location.pathname;
    let m;
    if (/(^|\.)youtube\.com$/.test(host) && (m = p.match(/^\/shorts\/([\w-]{6,})/))) return 'yt:' + m[1];
    if (/(^|\.)instagram\.com$/.test(host) && (m = p.match(/^\/reels?\/([\w-]{5,})/))) return 'ig:' + m[1];
    if (/(^|\.)facebook\.com$/.test(host) && (m = p.match(/^\/reel\/(\d+)/))) return 'fb:' + m[1];
    if (/(^|\.)tiktok\.com$/.test(host)) {
      if ((m = p.match(/\/video\/(\d+)/))) return 'tt:' + m[1];
      return tiktokFeedId();
    }
    return null;
  }

  function onReelSurface() {
    const p = location.pathname;
    return (
      (/(^|\.)youtube\.com$/.test(host) && p.startsWith('/shorts')) ||
      (/(^|\.)instagram\.com$/.test(host) && /^\/reels?\//.test(p)) ||
      (/(^|\.)facebook\.com$/.test(host) && /^\/reel/.test(p)) ||
      /(^|\.)tiktok\.com$/.test(host)
    );
  }

  /** How much of the viewport a media element covers, 0..1. */
  function cover(el) {
    const r = el.getBoundingClientRect();
    const w = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
    const h = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
    return (w * h) / Math.max(1, innerWidth * innerHeight);
  }

  function tiktokFeedId() {
    let best = null;
    let bestCover = 0;
    for (const v of document.querySelectorAll('video')) {
      if (v.paused) continue;
      const c = cover(v);
      if (c > bestCover) {
        bestCover = c;
        best = v;
      }
    }
    if (!best || bestCover < 0.15) return null;
    const box = best.closest('article, [data-e2e*="item"], [class*="DivItemContainer"]') || best.parentElement;
    const a = box && box.querySelector('a[href*="/video/"]');
    const m = a && a.getAttribute('href').match(/\/video\/(\d+)/);
    return m ? 'tt:' + m[1] : null;
  }

  /** Someone is watching something here: a video playing with sound, or a big one playing
   *  muted (a lecture on mute with captions). The muted hover previews on YouTube's home page
   *  are small and don't count. Watching needs no input, so the desktop app would otherwise
   *  stop counting after five minutes of a film. */
  function playing() {
    for (const v of document.querySelectorAll('video')) {
      if (v.paused || v.ended || v.readyState < 3) continue;
      const c = cover(v);
      if ((!v.muted && v.volume > 0 && c > 0.04) || c > 0.4) return true;
    }
    return false;
  }

  // ---- The wall ---------------------------------------------------------------------------

  let wall = null;
  let pauser = 0;
  let guard = null;
  let savedOverflow = null;

  const titles = {
    focus: 'Back to focus',
    lockdown: 'Lockdown',
    quiet: 'Quiet hours',
    limit: 'Done for today',
    reels: 'Reel limit reached',
  };

  const stopMedia = () =>
    document.querySelectorAll('video, audio').forEach((m) => {
      try {
        m.pause();
        m.muted = true;
      } catch {}
    });

  // While walled: no media starts (sites restart it, and autoplay the next one), and no key
  // reaches the page (YouTube's "k" and space played the video under the wall).
  const onPlay = (e) => {
    if (wall && e.target && e.target.pause) e.target.pause();
  };
  const onKey = (e) => {
    if (wall && e.target !== wall) {
      e.stopImmediatePropagation();
      e.preventDefault();
    }
  };
  document.addEventListener('play', onPlay, true);
  addEventListener('keydown', onKey, true);
  addEventListener('keypress', onKey, true);
  addEventListener('keyup', onKey, true);

  function showWall(verdict, kind) {
    const key = kind + verdict.reason + verdict.message;
    if (wall && wall.dataset.key === key && wall.isConnected) return;
    hideWall();
    wall = document.createElement('keel-wall');
    wall.dataset.key = key;
    wall.tabIndex = -1;
    const root = wall.attachShadow({ mode: 'closed' });
    const ember = verdict.reason === 'lockdown' || verdict.reason === 'limit' || verdict.reason === 'reels';
    root.innerHTML = `
      <style>
        :host { all: initial; }
        .w { position: fixed; inset: 0; z-index: 2147483647; background: #0B0E0C; color: #F0EDE4; display: grid; place-items: center; text-align: center; font-family: Manrope, system-ui, sans-serif; }
        .c { max-width: 520px; padding: 24px; }
        .m { width: 64px; height: 64px; border-radius: 20px; background: ${ember ? '#E9825A' : '#C2DE5B'}; color: ${ember ? '#0B0E0C' : '#142000'}; display: grid; place-items: center; font: 800 34px system-ui; margin: 0 auto 24px; }
        h1 { font: 700 34px/1.15 system-ui, sans-serif; margin: 0 0 10px; }
        p { color: #A9ADA2; font-size: 17px; line-height: 1.5; margin: 0 0 22px; }
        button { font: 700 15px system-ui; border: 0; border-radius: 14px; padding: 13px 22px; background: #252C26; color: #F0EDE4; cursor: pointer; }
        small { display: block; color: #6B7268; margin-top: 22px; font-size: 13px; }
      </style>
      <div class="w"><div class="c">
        <div class="m">K</div>
        <h1></h1><p></p>
        <button type="button"></button>
        <small>Keel · the same limits as your phone and computer</small>
      </div></div>`;
    root.querySelector('h1').textContent = titles[verdict.reason] || 'Blocked';
    root.querySelector('p').textContent = verdict.message || '';
    const btn = root.querySelector('button');
    btn.textContent = kind === 'reels' ? 'Leave the reels' : 'Go back';
    btn.addEventListener('click', () => {
      if (kind === 'reels') location.href = location.origin + '/';
      else if (history.length > 1) history.back();
      else location.href = 'about:blank';
    });
    mount();
    const html = document.documentElement;
    if (html && savedOverflow === null) {
      savedOverflow = html.style.overflow;
      html.style.setProperty('overflow', 'hidden', 'important');
    }
    stopMedia();
    pauser = setInterval(() => {
      stopMedia();
      mount();
    }, 400);
    // A page can remove any element, ours included; put it straight back.
    guard = new MutationObserver(() => {
      if (wall && !wall.isConnected) mount();
    });
    guard.observe(document, { childList: true, subtree: true });
  }

  function mount() {
    if (!wall) return;
    const parent = document.documentElement || document;
    if (!wall.isConnected || parent.lastElementChild !== wall) parent.appendChild(wall);
  }

  function hideWall() {
    guard?.disconnect();
    guard = null;
    clearInterval(pauser);
    if (wall) wall.remove();
    wall = null;
    if (savedOverflow !== null && document.documentElement) {
      document.documentElement.style.overflow = savedOverflow;
      savedOverflow = null;
    }
  }

  // ---- Running-out warnings -----------------------------------------------------------------

  const warned = new Set();
  function warn(left) {
    const mark = left <= 60 ? 1 : left <= 300 ? 5 : 0;
    if (!mark || warned.has(mark) || wall) return;
    warned.add(mark);
    if (mark === 1) warned.add(5);
    const t = document.createElement('keel-toast');
    const root = t.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        div { position: fixed; right: 18px; bottom: 18px; z-index: 2147483647; max-width: 320px; padding: 12px 16px; border-radius: 14px; background: #1A201B; color: #F0EDE4; border: 1px solid #2F3830; font: 600 14px/1.4 Manrope, system-ui, sans-serif; box-shadow: 0 12px 30px rgba(0,0,0,.4); }
        b { color: #E9825A; }
      </style><div></div>`;
    const box = root.querySelector('div');
    const b = document.createElement('b');
    b.textContent = mark === 1 ? 'Under a minute' : `${Math.ceil(left / 60)} minutes`;
    box.append(b, ` of ${host} left today, counted across your devices.`);
    (document.documentElement || document).appendChild(t);
    setTimeout(() => t.remove(), 7000);
  }

  // ---- Verdicts -----------------------------------------------------------------------------

  let reelsClosed = null; // the reel verdict from the last policy, if reels are closed

  /** A verdict from the desktop app (beat/reel): `site` is a Verdict. */
  function apply(v) {
    if (!v) return;
    if (!v.signedIn) return hideWall();
    reelsClosed = v.reels && !v.reels.allowed ? v.reels.verdict : null;
    if (v.site && v.site.blocked) return showWall(v.site, 'site');
    if (onReelSurface() && reelsClosed) return showWall(reelsClosed, 'reels');
    if (typeof v.left === 'number') warn(v.left);
    hideWall();
  }

  /** The background's policy for this tab: `site` is the blocked entry, if this site is one. */
  function applyPolicy(m) {
    if (!m || !m.policy) return;
    apply({ signedIn: m.policy.signedIn, reels: m.policy.reels, site: m.site ? m.site.verdict : { blocked: false } });
  }

  api.runtime.onMessage.addListener((m) => {
    if (m.type === 'policy') applyPolicy(m);
    if (m.type === 'nav') {
      applyPolicy(m);
      lastBeat = 0;
      void tick();
    }
  });

  // ---- Loop -------------------------------------------------------------------------------

  let lastReel = null;
  let lastBeat = 0;

  async function tick() {
    const visible = document.visibilityState === 'visible';
    const id = visible ? reelId() : null;
    if (id && id !== lastReel) {
      lastReel = id;
      // Closed already: wall it without counting (the desktop app wouldn't count it either).
      if (reelsClosed) showWall(reelsClosed, 'reels');
      apply(await send({ type: 'reel', domain: host, id }));
      lastBeat = Date.now();
      return;
    }
    if (reelsClosed && onReelSurface()) showWall(reelsClosed, 'reels');
    if (visible && Date.now() - lastBeat > BEAT_MS) {
      lastBeat = Date.now();
      apply(await send({ type: 'beat', domain: host, focused: document.hasFocus(), visible, playing: !wall && playing() }));
    }
  }

  const BEAT_MS = 2500;
  // Ask before the page has drawn: a page that is blocked is walled at once.
  send({ type: 'policy', domain: host }).then(applyPolicy);
  setInterval(tick, 500);
  document.addEventListener('visibilitychange', () => {
    lastBeat = 0;
    void tick();
  });
  addEventListener('focus', () => {
    lastBeat = 0;
    void tick();
  });
  void tick();
})();
