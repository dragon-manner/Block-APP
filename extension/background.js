// Canopy extension background. The desktop app owns every count, limit and sync, so the browser
// can't disagree with the phone; this worker relays what the tabs see to it and enforces the
// answer at three levels:
//
// 1. Browser rules (declarativeNetRequest). The desktop app's /ext/policy lists every site that
//    is blocked right now; each becomes a redirect to blocked.html for page loads and a block
//    for embedded frames. A blocked site never loads, and a blocked YouTube can't play inside
//    another page's embed. Reel pages get the same when reels are closed.
// 2. The policy pushed to every tab, which walls a page already open (a background tab, a
//    second window) and catches in-page navigation (Instagram feed → Reels) that never reaches
//    the network rules.
// 3. A cached copy of the last policy, so quitting or restarting the desktop app doesn't open
//    everything up. It holds for the rest of the day it was issued, focus blocks until they end.
//
// The way in is native messaging (host "app.keel.bridge", a relay mode of the Canopy binary).
// Chromium 14x+ blocks an extension worker's fetch to 127.0.0.1 behind a Local Network Access
// permission it has no way to ask for, so the direct fetch below is only a fallback for
// browsers that still allow it. The port is kept open: a connected native port also keeps the
// MV3 worker alive, and it avoids starting a process per heartbeat.

const BRIDGE = 'http://127.0.0.1:47823';
const HOST = 'app.keel.bridge';
// chrome.* first: Firefox has it too, with callbacks, while its browser.* ignores a callback and a
// call waiting on one never returns.
const api = globalThis.chrome ?? globalThis.browser;
const BROWSER = navigator.userAgent.includes('Firefox') ? 'Firefox'
  : navigator.userAgent.includes('Edg/') ? 'Edge'
  : navigator.brave ? 'Brave' : 'Chrome';

/** How often the policy is refreshed: a limit that runs out in another tab or on the phone is
 *  enforced here within this long. One small native message; the desktop app answers from memory. */
const POLICY_MS = 3000;

let last = { ok: false, at: 0, data: null, via: '' };
let port = null;
let nextId = 1;
const waiting = new Map();
let nativeBroken = false;

// ---- Bridge ---------------------------------------------------------------------------------

function openPort() {
  if (port || nativeBroken) return port;
  try {
    port = api.runtime.connectNative(HOST);
  } catch {
    nativeBroken = true;
    return null;
  }
  port.onMessage.addListener((m) => {
    const cb = waiting.get(m.id);
    if (cb) {
      waiting.delete(m.id);
      cb(m);
    }
  });
  port.onDisconnect.addListener(() => {
    const err = api.runtime.lastError?.message || '';
    // "Specified native messaging host not found" means the desktop app never installed its
    // manifest here: stop trying and fall back to fetch until the worker restarts.
    if (/not found|forbidden/i.test(err)) nativeBroken = true;
    port = null;
    for (const [, cb] of waiting) cb({ ok: false, error: err || 'native host closed' });
    waiting.clear();
  });
  return port;
}

function viaNative(path, body) {
  return new Promise((resolve) => {
    const p = openPort();
    if (!p) return resolve(null);
    const id = nextId++;
    const timer = setTimeout(() => {
      waiting.delete(id);
      resolve(null);
    }, 4000);
    waiting.set(id, (m) => {
      clearTimeout(timer);
      resolve(m.ok ? m.data : /desktop is not running/.test(m.error || '') ? { __down: true } : null);
    });
    try {
      p.postMessage({ id, path, body });
    } catch {
      clearTimeout(timer);
      waiting.delete(id);
      port = null;
      resolve(null);
    }
  });
}

async function viaFetch(path, body) {
  try {
    const res = await fetch(BRIDGE + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Keel-Ext': '1' },
      body: JSON.stringify(body),
    });
    return await res.json();
  } catch {
    return null;
  }
}

async function bridge(path, payload) {
  const body = { browser: BROWSER, ...payload };
  let data = await viaNative(path, body);
  let via = 'native';
  if (data === null) {
    data = await viaFetch(path, body);
    via = 'fetch';
  }
  if (data && !data.__down && !data.error) {
    last = { ok: true, at: Date.now(), data, via };
    return data;
  }
  // Canopy isn't running (or can't be reached): the cached policy is all that's enforced.
  last = { ok: false, at: Date.now(), data: null, via, nativeBroken };
  return null;
}

// ---- Catalog: which site is which target --------------------------------------------------

let catalog = null;
async function loadCatalog() {
  if (catalog) return catalog;
  try {
    catalog = await (await fetch(api.runtime.getURL('catalog.json'))).json();
  } catch {
    catalog = { targets: [] };
  }
  return catalog;
}

const bare = (h) => (h || '').toLowerCase().replace(/^www\./, '');
const under = (host, d) => host === d || host.endsWith('.' + d);

/** The target a host counts as: the first catalog target whose domain it falls under (the
 *  order matters, music.youtube.com is Music, not YouTube), else "web:<host>", as the desktop
 *  app's Catalog::domain_target does. */
function targetOf(host) {
  const h = bare(host);
  const t = catalog?.targets.find((x) => (x.domains || []).some((d) => under(h, d)));
  return t ? t.id : 'web:' + h;
}

function hostOf(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.hostname : '';
  } catch {
    return '';
  }
}

// ---- Policy ---------------------------------------------------------------------------------

let policy = null; // the one being enforced: fresh from the desktop app, or the cached copy
let fromCache = false;

const localDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The cached policy, minus what has run out since: a day's limits end with the day, and a
 *  focus block at its end time. Without the desktop app nothing can be counted, so nothing new
 *  gets blocked either; this only keeps what was already blocked. */
function stillHolds(p) {
  if (!p || !p.signedIn || p.date !== localDate()) return null;
  const now = Date.now();
  const live = (v) => v && v.blocked && !(v.until > 0 && v.until <= now);
  return {
    ...p,
    blocked: (p.blocked || []).filter((b) => live(b.verdict)),
    reels: { ...p.reels, allowed: !live(p.reels?.verdict) },
  };
}

function siteVerdict(p, host) {
  if (!p || !host) return null;
  const id = targetOf(host);
  const h = bare(host);
  return (p.blocked || []).find((b) => b.target === id || (b.target.startsWith('web:') && under(h, b.target.slice(4)))) || null;
}

async function incognitoAllowed() {
  try {
    return await new Promise((r) => api.extension.isAllowedIncognitoAccess((v) => r(!!v)));
  } catch {
    return false;
  }
}

let refreshing = null;
function refreshPolicy() {
  if (!refreshing) {
    refreshing = (async () => {
      await loadCatalog();
      let tabs = 0;
      try {
        tabs = (await api.tabs.query({})).length;
      } catch {}
      const d = await bridge('/ext/policy', { info: { incognitoAllowed: await incognitoAllowed(), tabs } });
      if (d && Array.isArray(d.blocked)) {
        policy = d;
        fromCache = false;
        api.storage.local.set({ policy: d });
      } else {
        const cached = policy && fromCache ? policy : policy || (await api.storage.local.get('policy')).policy;
        policy = stillHolds(cached);
        fromCache = !!policy;
      }
      setBadge();
      await applyRules();
    })().finally(() => (refreshing = null));
  }
  return refreshing;
}

// ---- 1. Browser rules -----------------------------------------------------------------------

const REEL_PAGES = [
  { urlFilter: '||youtube.com/shorts/' },
  { urlFilter: '||instagram.com/reels/' },
  { urlFilter: '||instagram.com/reel/' },
  { urlFilter: '||facebook.com/reel/' },
  { requestDomains: ['tiktok.com'] },
];

function wallUrl(v, name, kind, domain = '') {
  const q = new URLSearchParams({ r: v.reason || '', m: v.message || '', n: name || '', k: kind, d: domain });
  return '/blocked.html?' + q.toString();
}

let appliedKey = '';
async function applyRules() {
  const dnr = api.declarativeNetRequest;
  if (!dnr) return;
  const rules = [];
  const add = (action, condition, priority = 1) => rules.push({ id: rules.length + 1, priority, action, condition });
  const p = policy;
  if (p && p.signedIn) {
    const blockedIds = new Set(p.blocked.map((b) => b.target));
    for (const b of p.blocked) {
      const domains = b.domains.map(bare).filter(Boolean);
      if (!domains.length) continue;
      add({ type: 'redirect', redirect: { extensionPath: wallUrl(b.verdict, b.name, 'site', domains[0]) } }, { requestDomains: domains, resourceTypes: ['main_frame'] });
      add({ type: 'block' }, { requestDomains: domains, resourceTypes: ['sub_frame'] });
      // A domain rule also covers subdomains, and some of those are another target with its
      // own budget (music.youtube.com is Music): those stay open unless they're blocked too.
      const spared = (catalog?.targets || [])
        .filter((t) => !blockedIds.has(t.id))
        .flatMap((t) => t.domains || [])
        .filter((d) => domains.some((x) => d !== x && d.endsWith('.' + x)));
      if (spared.length) add({ type: 'allow' }, { requestDomains: spared, resourceTypes: ['main_frame', 'sub_frame'] }, 2);
    }
    if (p.reels && !p.reels.allowed) {
      for (const c of REEL_PAGES) add({ type: 'redirect', redirect: { extensionPath: wallUrl(p.reels.verdict, 'Reels', 'reels') } }, { ...c, resourceTypes: ['main_frame'] });
    }
  }
  const key = JSON.stringify(rules);
  if (key === appliedKey) return;
  try {
    const old = await dnr.getDynamicRules();
    await dnr.updateDynamicRules({ removeRuleIds: old.map((r) => r.id), addRules: rules });
    appliedKey = key;
  } catch (e) {
    console.warn('Canopy: rules not applied', e);
  }
  await pushToTabs();
}

// ---- 2. Every open tab ----------------------------------------------------------------------

function forTab(host) {
  const p = policy;
  return { policy: p ? { signedIn: p.signedIn, reels: p.reels, focus: p.focus } : null, site: siteVerdict(p, host), fromCache };
}

async function pushToTabs() {
  let tabs = [];
  try {
    tabs = await api.tabs.query({});
  } catch {
    return;
  }
  for (const t of tabs) {
    const host = hostOf(t.url || '');
    if (!host) continue;
    try {
      api.tabs.sendMessage(t.id, { type: 'policy', ...forTab(host) }, () => void api.runtime.lastError);
    } catch {}
  }
}

// In-page navigation (pushState) never reaches the network rules: tell the tab at once rather
// than wait for its own poll to notice the URL changed.
api.webNavigation?.onHistoryStateUpdated.addListener((d) => {
  if (d.frameId !== 0) return;
  try {
    api.tabs.sendMessage(d.tabId, { type: 'nav', ...forTab(hostOf(d.url)) }, () => void api.runtime.lastError);
  } catch {}
});

// ---- Badge ----------------------------------------------------------------------------------

function setBadge() {
  const a = api.action;
  if (!a) return;
  if (!policy) {
    a.setBadgeText({ text: '!' });
    a.setBadgeBackgroundColor({ color: '#E9825A' });
    a.setTitle?.({ title: 'Canopy: the desktop app isn\'t running, so nothing is counted or blocked' });
    return;
  }
  if (fromCache) {
    a.setBadgeText({ text: '!' });
    a.setBadgeBackgroundColor({ color: '#E9825A' });
    a.setTitle?.({ title: 'Canopy: the desktop app isn\'t running. Today\'s blocks still hold.' });
    return;
  }
  const r = policy.reels || {};
  a.setBadgeText({ text: r.remaining == null ? '' : String(r.remaining) });
  a.setBadgeBackgroundColor({ color: r.allowed ? '#2F3830' : '#E9825A' });
  a.setTitle?.({ title: policy.blocked.length ? `Canopy: ${policy.blocked.length} blocked right now` : 'Canopy' });
}

// ---- Messages from tabs and the popup ---------------------------------------------------------

api.runtime.onMessage.addListener((msg, sender, reply) => {
  const tabActive = sender.tab ? sender.tab.active : false;
  if (msg.type === 'policy') {
    // A page asking at document_start: answer from memory, so a blocked page is walled before
    // it draws. A worker that just woke loads the cached copy first.
    (policy ? Promise.resolve() : refreshPolicy()).then(() => reply(forTab(msg.domain)));
    return true;
  }
  if (msg.type === 'beat') {
    // Only the active tab of a focused window counts as "in front"; a visible tab elsewhere
    // (another window, another screen) still reports a playing video.
    bridge('/ext/heartbeat', {
      domain: msg.domain,
      focused: !!msg.focused && tabActive,
      visible: !!msg.visible,
      playing: !!msg.playing,
    }).then((d) => reply(d ? { ...d, fromCache: false } : cachedVerdict(msg.domain)));
    return true;
  }
  if (msg.type === 'reel') {
    bridge('/ext/reel', { domain: msg.domain, id: msg.id }).then((d) => {
      reply(d || cachedVerdict(msg.domain));
      // The reel that used the last of the limit closes reels in every other tab too.
      if (d && d.reels && !d.reels.allowed) void refreshPolicy();
    });
    return true;
  }
  if (msg.type === 'status') {
    Promise.all([bridge('/ext/status', { domain: msg.domain || '' }), incognitoAllowed()]).then(([d, inc]) =>
      reply({ ...last, data: d, policy, fromCache, incognitoAllowed: inc, browser: BROWSER, site: siteVerdict(policy, msg.domain) }),
    );
    return true;
  }
  return false;
});

/** The verdict a tab gets when the desktop app can't answer: the cached policy's. */
function cachedVerdict(domain) {
  if (!policy) return null;
  const s = siteVerdict(policy, domain);
  return { signedIn: policy.signedIn, site: s ? s.verdict : { blocked: false }, reels: policy.reels, fromCache: true };
}

// ---- Keep it running ------------------------------------------------------------------------

setInterval(refreshPolicy, POLICY_MS);
// An MV3 worker can be stopped when idle; an alarm brings it back so the rules stay current.
api.alarms?.create('keel-policy', { periodInMinutes: 0.5 });
api.alarms?.onAlarm.addListener(() => void refreshPolicy());
api.runtime.onStartup?.addListener(() => void refreshPolicy());
api.runtime.onInstalled?.addListener(() => void refreshPolicy());
api.tabs.onActivated?.addListener(() => void refreshPolicy());
void refreshPolicy();
