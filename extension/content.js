// Canopy content script: tells the desktop app which site is in front and whether a video is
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
        .m svg { width: 58%; height: 70%; display: block; }
      </style>
      <div class="w"><div class="c">
        <div class="m"><svg viewBox="27 20 54 66" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M78.88,44.55L78.73,43.33L78.52,42.12L78.25,40.93L77.92,39.74L77.54,38.58L77.10,37.43L76.60,36.31L76.05,35.22L75.44,34.15L74.79,33.11L74.08,32.11L73.33,31.14L72.52,30.21L71.68,29.32L70.79,28.48L69.86,27.67L68.89,26.92L67.89,26.21L66.85,25.56L65.78,24.95L64.69,24.40L63.57,23.90L62.42,23.46L61.26,23.08L60.07,22.75L58.88,22.48L57.67,22.27L56.45,22.12L55.23,22.03L54.00,22.00L52.77,22.03L51.55,22.12L50.33,22.27L49.12,22.48L47.93,22.75L46.74,23.08L45.58,23.46L44.43,23.90L43.31,24.40L42.22,24.95L41.15,25.56L40.11,26.21L39.11,26.92L38.14,27.67L37.21,28.48L36.32,29.32L35.48,30.21L34.67,31.14L33.92,32.11L33.21,33.11L32.56,34.15L31.95,35.22L31.40,36.31L30.90,37.43L30.46,38.58L30.08,39.74L29.75,40.93L29.48,42.12L29.27,43.33L29.12,44.55L29.03,45.77L29.00,47.00L29.03,48.23L29.12,49.45L29.27,50.67L29.48,51.88L29.75,53.07L30.08,54.26L30.46,55.42L30.90,56.57L31.40,57.69L31.95,58.78L32.56,59.85L33.21,60.89L33.92,61.89L34.67,62.86L35.48,63.79L36.32,64.68L37.21,65.52L38.14,66.33L39.11,67.08L40.11,67.79L41.15,68.44L42.22,69.05L43.31,69.60L44.43,70.10L45.58,70.54L46.74,70.92L47.93,71.25L49.12,71.52L50.33,71.73L51.50,71.87L51.50,61.04L42.57,52.09L42.30,51.68L42.19,51.46L42.11,51.23L42.01,50.75L42.00,50.50L42.05,50.01L42.19,49.54L42.30,49.32L42.57,48.91L42.91,48.57L43.32,48.30L43.77,48.11L44.25,48.01L44.75,48.01L45.23,48.11L45.68,48.30L46.09,48.57L46.27,48.73L51.50,53.96L51.50,50.00L51.55,49.51L51.69,49.04L51.92,48.61L52.23,48.23L52.61,47.92L53.04,47.69L53.27,47.61L53.75,47.51L54.00,47.50L54.49,47.55L54.96,47.69L55.18,47.80L55.59,48.07L55.93,48.41L56.20,48.82L56.31,49.04L56.45,49.51L60.23,45.73L60.41,45.57L60.82,45.30L61.27,45.11L61.51,45.05L61.75,45.01L62.25,45.01L62.73,45.11L62.96,45.19L63.18,45.30L63.59,45.57L63.93,45.91L64.20,46.32L64.39,46.77L64.49,47.25L64.49,47.75L64.39,48.23L64.31,48.46L64.08,48.89L63.77,49.27L56.50,56.54L56.50,71.87L57.67,71.73L58.88,71.52L60.07,71.25L61.26,70.92L62.42,70.54L63.57,70.10L64.69,69.60L65.78,69.05L66.85,68.44L67.89,67.79L68.89,67.08L69.86,66.33L70.79,65.52L71.68,64.68L72.52,63.79L73.33,62.86L74.08,61.89L74.79,60.89L75.44,59.85L76.05,58.78L76.60,57.69L77.10,56.57L77.54,55.42L77.92,54.26L78.25,53.07L78.52,51.88L78.73,50.67L78.88,49.45L78.97,48.23L79.00,47.00L78.97,45.77ZM51.51,82.25L51.61,82.73L51.80,83.18L52.07,83.59L52.23,83.77L52.61,84.08L53.04,84.31L53.27,84.39L53.75,84.49L54.25,84.49L54.73,84.39L54.96,84.31L55.39,84.08L55.77,83.77L55.93,83.59L56.20,83.18L56.39,82.73L56.49,82.25L56.50,82.00L56.49,73.25L56.45,73.01L56.31,72.54L56.20,72.32L55.93,71.91L55.77,71.73L55.39,71.42L54.96,71.19L54.73,71.11L54.25,71.01L53.75,71.01L53.27,71.11L52.82,71.30L52.41,71.57L52.07,71.91L51.80,72.32L51.61,72.77L51.55,73.01L51.50,73.50Z"/></svg></div>
        <h1></h1><p></p>
        <button type="button"></button>
        <small>Canopy · the same limits as your phone and computer</small>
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
