/* Runs background.js against an in-memory fake of the WebExtension API. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const EXT = path.join(__dirname, '..', 'extension');

function createEnv() {
  let store = {};
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => (listeners[name] = fn) });
  const tabs = new Map();
  const alarms = new Map();
  const net = { sent: [], fail: false, uninstallUrl: null };
  const chrome = {
    runtime: {
      id: 'self',
      getURL: (p) => 'chrome-extension://self/' + p,
      onMessage: on('message'),
      onStartup: on('startup'),
      onInstalled: on('installed'),
      openOptionsPage: () => {},
      setUninstallURL: (u) => {
        net.uninstallUrl = u;
      },
    },
    storage: {
      onChanged: on('storageChanged'),
      local: {
        get: async (keys) => {
          const out = {};
          for (const k of keys) if (k in store) out[k] = structuredClone(store[k]);
          return out;
        },
        set: async (obj) => {
          Object.assign(store, structuredClone(obj));
        },
        remove: async (keys) => {
          for (const k of [].concat(keys)) delete store[k];
        },
      },
    },
    alarms: {
      create: (name, info) => alarms.set(name, info),
      clear: (name) => alarms.delete(name),
      get: async (name) => alarms.get(name),
      onAlarm: on('alarm'),
    },
    tabs: {
      query: async () => [...tabs.entries()].map(([id, url]) => ({ id, url })),
      update: async (id, { url }) => tabs.set(id, url),
      remove: async (id) => tabs.delete(id),
      get: async (id) => ({ id, url: tabs.get(id), incognito: id >= 100 }),
      onUpdated: on('tabUpdated'),
    },
    webNavigation: { onBeforeNavigate: on('beforeNav'), onCommitted: on('committed') },
  };
  const ctx = vm.createContext({
    chrome,
    console,
    URL,
    TextEncoder,
    crypto,
    btoa,
    atob,
    setTimeout,
    clearTimeout,
    AbortController,
    Date,
    fetch: async (url, init) => {
      net.sent.push({ url, body: JSON.parse(init.body) });
      if (net.fail) return { ok: false, status: 401, json: async () => ({ ok: false, description: 'Unauthorized' }) };
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  });
  ctx.self = ctx;
  ctx.globalThis = ctx;
  vm.runInContext(fs.readFileSync(path.join(EXT, 'lib.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(EXT, 'background.js'), 'utf8'), ctx);

  const send = (msg, sender = { id: 'self' }) =>
    new Promise((resolve) => listeners.message(msg, sender, (r) => resolve(JSON.parse(JSON.stringify(r)))));
  return { send, tabs, listeners, store: () => store, ctx, net };
}

async function configured(env, sites = [{ domain: 'facebook.com', dailyLimitMin: 0 }]) {
  assert.deepEqual(await env.send({ type: 'setup', password: 'pass1234' }), { ok: true });
  const res = await env.send({ type: 'saveSettings', password: 'pass1234', settings: { sites, maxSessionMin: 60, presets: [5, 15] } });
  assert.equal(res.ok, true);
}

const settle = () => new Promise((r) => setTimeout(r, 20));

test('blocked site is redirected; other sites untouched', async () => {
  const env = createEnv();
  await configured(env);
  env.tabs.set(1, 'https://m.facebook.com/feed');
  env.tabs.set(2, 'https://example.com/');
  env.listeners.beforeNav({ tabId: 1, frameId: 0, url: 'https://m.facebook.com/feed' });
  env.listeners.beforeNav({ tabId: 2, frameId: 0, url: 'https://example.com/' });
  await settle();
  assert.match(env.tabs.get(1), /^chrome-extension:\/\/self\/blocked\.html\?domain=facebook\.com/);
  assert.equal(env.tabs.get(2), 'https://example.com/');
});

test('nothing is blocked before a password is set', async () => {
  const env = createEnv();
  const st = await env.send({ type: 'status', url: 'https://facebook.com' });
  assert.equal(st.blocked, false);
  const add = await env.send({ type: 'addSite', domain: 'facebook.com' });
  assert.equal(add.error, 'not_configured');
});

test('unlock with password grants a timed session, then auto-locks', async () => {
  const env = createEnv();
  await configured(env);
  const bad = await env.send({ type: 'unlock', domain: 'facebook.com', password: 'nope', minutes: 5 });
  assert.equal(bad.error, 'wrong_password');
  assert.equal(bad.attemptsLeft, 4);

  const ok = await env.send({ type: 'unlock', domain: 'facebook.com', password: 'pass1234', minutes: 5, url: 'https://facebook.com/x' });
  assert.equal(ok.ok, true);
  assert.equal(ok.url, 'https://facebook.com/x');
  const minutes = Math.round((ok.expiresAt - Date.now()) / 60000);
  assert.equal(minutes, 5);

  let st = await env.send({ type: 'status', url: 'https://facebook.com/' });
  assert.equal(st.blocked, false);
  assert.equal(st.expiresAt, ok.expiresAt);

  // Simulate the session running out.
  const s = env.store().state;
  s.unlocks['facebook.com'].expiresAt = Date.now() - 1;
  env.tabs.set(7, 'https://facebook.com/');
  env.listeners.alarm({ name: 'expire:facebook.com' });
  await settle();
  st = await env.send({ type: 'status', url: 'https://facebook.com/' });
  assert.equal(st.blocked, true);
  assert.match(env.tabs.get(7), /blocked\.html/);
});

test('minutes are capped by maxSessionMin', async () => {
  const env = createEnv();
  await configured(env);
  const ok = await env.send({ type: 'unlock', domain: 'facebook.com', password: 'pass1234', minutes: 9999 });
  assert.equal(Math.round((ok.expiresAt - Date.now()) / 60000), 60);
});

test('lockout after too many wrong passwords', async () => {
  const env = createEnv();
  await configured(env);
  let res;
  for (let i = 0; i < 5; i++) res = await env.send({ type: 'unlock', domain: 'facebook.com', password: 'x', minutes: 5 });
  assert.equal(res.error, 'locked_out');
  res = await env.send({ type: 'unlock', domain: 'facebook.com', password: 'pass1234', minutes: 5 });
  assert.equal(res.error, 'locked_out', 'correct password is refused during lockout');
});

test('daily limit caps unlock length and blocks when used up', async () => {
  const env = createEnv();
  await configured(env, [{ domain: 'youtube.com', dailyLimitMin: 10 }]);
  const ok = await env.send({ type: 'unlock', domain: 'youtube.com', password: 'pass1234', minutes: 30 });
  assert.equal(Math.round((ok.expiresAt - Date.now()) / 60000), 10);
  // Pretend the whole allowance was spent.
  const s = env.store().state;
  s.unlocks['youtube.com'].start = Date.now() - 10 * 60000;
  s.unlocks['youtube.com'].expiresAt = Date.now() - 1;
  env.listeners.alarm({ name: 'tick' });
  await settle();
  const res = await env.send({ type: 'unlock', domain: 'youtube.com', password: 'pass1234', minutes: 5 });
  assert.equal(res.error, 'daily_limit');
});

test('manual lock re-blocks immediately', async () => {
  const env = createEnv();
  await configured(env);
  await env.send({ type: 'unlock', domain: 'facebook.com', password: 'pass1234', minutes: 15 });
  env.tabs.set(3, 'https://www.facebook.com/');
  await env.send({ type: 'lock', domain: 'facebook.com' });
  assert.match(env.tabs.get(3), /blocked\.html/);
});

test('settings changes require the password; adding a site does not', async () => {
  const env = createEnv();
  await configured(env);
  const denied = await env.send({ type: 'saveSettings', password: 'wrong', settings: { sites: [] } });
  assert.equal(denied.error, 'wrong_password');
  const add = await env.send({ type: 'addSite', domain: 'https://www.tiktok.com/@x' });
  assert.deepEqual(add, { ok: true, domain: 'tiktok.com' });
  const v = await env.send({ type: 'verify', password: 'pass1234' });
  assert.deepEqual(v.settings.sites.map((s) => s.domain), ['facebook.com', 'tiktok.com']);
  assert.equal(JSON.stringify(v).includes('passwordHash'), false);
});

test('setup cannot overwrite an existing password', async () => {
  const env = createEnv();
  await configured(env);
  const res = await env.send({ type: 'setup', password: 'hijack' });
  assert.equal(res.error, 'already_configured');
});

test('changePassword', async () => {
  const env = createEnv();
  await configured(env);
  assert.equal((await env.send({ type: 'changePassword', oldPassword: 'pass1234', newPassword: 'newpass' })).ok, true);
  assert.equal((await env.send({ type: 'verify', password: 'pass1234' })).error, 'wrong_password');
  assert.equal((await env.send({ type: 'verify', password: 'newpass' })).ok, true);
});

/* Schedule windows relative to "now", every day so midnight doesn't matter. */
function windowAround(offsetStartMin, offsetEndMin) {
  const t = (off) => BL_fmt(Date.now() + off * 60000);
  return { days: [0, 1, 2, 3, 4, 5, 6], start: t(offsetStartMin), end: t(offsetEndMin) };
}
function BL_fmt(ts) {
  const d = new Date(ts);
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

async function withSchedule(env, schedules) {
  assert.equal((await env.send({ type: 'setup', password: 'pass1234' })).ok, true);
  const res = await env.send({
    type: 'saveSettings',
    password: 'pass1234',
    settings: { sites: [{ domain: 'youtube.com', mode: 'schedule' }, { domain: 'facebook.com' }], schedules },
  });
  assert.equal(res.ok, true);
  return res;
}

test('schedule: blocked inside the window, free outside', async () => {
  const inside = createEnv();
  const saved = await withSchedule(inside, [windowAround(-60, 60)]);
  assert.equal(saved.settings.sites[0].mode, 'schedule');
  assert.equal(saved.settings.sites[1].mode, 'always');
  assert.equal((await inside.send({ type: 'status', url: 'https://youtube.com/' })).blocked, true);

  const outside = createEnv();
  await withSchedule(outside, [windowAround(120, 180)]);
  const st = await outside.send({ type: 'status', url: 'https://www.youtube.com/' });
  assert.equal(st.blocked, false);
  assert.ok(st.blockAt > Date.now(), 'tells the page when blocking starts');
  // Always-mode sites are unaffected by the schedule.
  assert.equal((await outside.send({ type: 'status', url: 'https://facebook.com/' })).blocked, true);
  const info = await outside.send({ type: 'blockedInfo', domain: 'youtube.com' });
  assert.equal(info.blockedNow, false);
});

test('schedule: blockedInfo reports when the window ends', async () => {
  const env = createEnv();
  await withSchedule(env, [windowAround(-30, 45)]);
  const info = await env.send({ type: 'blockedInfo', domain: 'youtube.com' });
  assert.equal(info.blockedNow, true);
  const mins = Math.round((info.scheduleEndsAt - Date.now()) / 60000);
  assert.ok(mins >= 44 && mins <= 45, 'ends in ~45 min, got ' + mins);
});

test('schedule: a schedule-mode site with no windows is never blocked', async () => {
  const env = createEnv();
  await withSchedule(env, []);
  assert.equal((await env.send({ type: 'status', url: 'https://youtube.com/' })).blocked, false);
});

test('schedule: invalid entries are dropped on save', async () => {
  const env = createEnv();
  const res = await withSchedule(env, [
    { days: [], start: '08:00', end: '17:00' },
    { days: [1, 9], start: '8:00', end: '17:00' },
    { days: [2], start: 'xx', end: '17:00' },
  ]);
  assert.deepEqual(res.settings.schedules, [{ days: [1], start: '08:00', end: '17:00' }]);
});

test('schedule: tabs on a schedule site get blocked when the window starts', async () => {
  const env = createEnv();
  await withSchedule(env, [windowAround(120, 180)]);
  env.tabs.set(5, 'https://youtube.com/watch');
  env.listeners.alarm({ name: 'schedule' });
  await settle();
  assert.equal(env.tabs.get(5), 'https://youtube.com/watch');
  // Move the window to cover now, as if the clock reached it.
  await env.send({
    type: 'saveSettings',
    password: 'pass1234',
    settings: { sites: [{ domain: 'youtube.com', mode: 'schedule' }], schedules: [windowAround(-1, 60)] },
  });
  await settle();
  assert.match(env.tabs.get(5), /blocked\.html\?domain=youtube\.com/);
});

test('guard: extension manager needs the password, then opens for a while', async () => {
  const env = createEnv();
  // Not configured yet: never guarded (so the user can't lock themselves out of setup).
  env.tabs.set(1, 'chrome://extensions/');
  env.listeners.tabUpdated(1, { url: 'chrome://extensions/' });
  await settle();
  assert.equal(env.tabs.get(1), 'chrome://extensions/');

  await configured(env);
  env.listeners.tabUpdated(1, { url: 'chrome://extensions/?id=x' });
  await settle();
  assert.match(env.tabs.get(1), /^chrome-extension:\/\/self\/guard\.html\?url=chrome%3A%2F%2Fextensions/);

  assert.equal((await env.send({ type: 'adminUnlock', password: 'bad' })).error, 'wrong_password');
  const ok = await env.send({ type: 'adminUnlock', password: 'pass1234' });
  assert.equal(ok.ok, true);
  assert.equal(Math.round((ok.until - Date.now()) / 60000), 5);
  env.tabs.set(2, 'chrome://extensions/');
  env.listeners.tabUpdated(2, { url: 'chrome://extensions/' });
  await settle();
  assert.equal(env.tabs.get(2), 'chrome://extensions/', 'open during the admin window');

  await env.send({ type: 'adminLock' });
  assert.match(env.tabs.get(2), /guard\.html/, 're-guarded when the window is closed');
});

test('guard: can be turned off in settings', async () => {
  const env = createEnv();
  await configured(env);
  const res = await env.send({ type: 'saveSettings', password: 'pass1234', settings: { sites: [], guardManagement: false } });
  assert.equal(res.settings.guardManagement, false);
  env.tabs.set(1, 'about:addons');
  env.listeners.tabUpdated(1, { url: 'about:addons' });
  await settle();
  assert.equal(env.tabs.get(1), 'about:addons');
});

/* ------------------------------------------------------------ allowlist */
async function allowlist(env, extra = {}) {
  assert.equal((await env.send({ type: 'setup', password: 'pass1234' })).ok, true);
  const res = await env.send({
    type: 'saveSettings',
    password: 'pass1234',
    settings: Object.assign(
      { sites: [{ domain: 'm.wikipedia.org' }], allowlistEnabled: true, allowed: ['https://www.Wikipedia.org/wiki', 'google.com', 'bad domain'] },
      extra
    ),
  });
  assert.equal(res.ok, true);
  return res;
}

test('allowlist: everything except allowed sites is blocked', async () => {
  const env = createEnv();
  const res = await allowlist(env);
  assert.deepEqual(res.settings.allowed, ['wikipedia.org', 'google.com']);
  assert.equal(res.settings.allowlistEnabled, true);
  const st = (u) => env.send({ type: 'status', url: u });
  assert.equal((await st('https://en.wikipedia.org/wiki/Hanoi')).blocked, false);
  assert.equal((await st('https://www.google.com/search?q=x')).blocked, false);
  assert.equal((await st('https://example.com/')).blocked, true);
  assert.equal((await st('https://www.youtube.com/')).domain, 'youtube.com');
  // The blocklist still applies inside allowed sites.
  assert.equal((await st('https://m.wikipedia.org/')).blocked, true);
  // Non-web pages are never touched.
  assert.equal((await st('chrome://newtab/')).blocked, false);

  env.tabs.set(4, 'https://news.example.com/a');
  env.listeners.beforeNav({ tabId: 4, frameId: 0, url: 'https://news.example.com/a' });
  await settle();
  assert.match(env.tabs.get(4), /blocked\.html\?domain=example\.com&/);
  const info = await env.send({ type: 'blockedInfo', domain: 'example.com' });
  assert.equal(info.via, 'allowlist');
  assert.equal(info.blockedNow, true);
});

test('allowlist: other sites can be unlocked with the password for a while', async () => {
  const env = createEnv();
  await allowlist(env);
  const ok = await env.send({ type: 'unlock', domain: 'youtube.com', password: 'pass1234', minutes: 10, url: 'https://www.youtube.com/watch?v=1' });
  assert.equal(ok.ok, true);
  assert.equal(ok.url, 'https://www.youtube.com/watch?v=1');
  assert.equal((await env.send({ type: 'status', url: 'https://m.youtube.com/' })).blocked, false);
  assert.equal((await env.send({ type: 'status', url: 'https://example.com/' })).blocked, true);
});

test('allowlist: schedule mode only applies inside windows', async () => {
  const outside = createEnv();
  await allowlist(outside, { allowlistMode: 'schedule', schedules: [windowAround(120, 180)] });
  const st = await outside.send({ type: 'status', url: 'https://example.com/' });
  assert.equal(st.blocked, false);
  assert.ok(st.blockAt > Date.now(), 'page learns when allowlist mode starts');

  const inside = createEnv();
  await allowlist(inside, { allowlistMode: 'schedule', schedules: [windowAround(-60, 60)] });
  assert.equal((await inside.send({ type: 'status', url: 'https://example.com/' })).blocked, true);
  const info = await inside.send({ type: 'blockedInfo', domain: 'example.com' });
  assert.ok(info.scheduleEndsAt > Date.now());
});

test('allowlist: disabled means normal blocklist behaviour', async () => {
  const env = createEnv();
  await allowlist(env, { allowlistEnabled: false });
  assert.equal((await env.send({ type: 'status', url: 'https://example.com/' })).blocked, false);
  assert.equal((await env.send({ type: 'status', url: 'https://m.wikipedia.org/' })).blocked, true);
});

test('allowlist: popup reports the current tab', async () => {
  const env = createEnv();
  await allowlist(env);
  const a = await env.send({ type: 'popupState', url: 'https://en.wikipedia.org/' });
  assert.equal(a.current.allowed, true);
  assert.equal(a.current.rule, null);
  assert.deepEqual(a.allowlist, { active: true, count: 2 });
  const b = await env.send({ type: 'popupState', url: 'https://example.com/' });
  assert.equal(b.current.rule.via, 'allowlist');
  assert.equal(b.current.rule.restricted, true);
});

/* ------------------------------------------- allow permanently from lock screen */
test('allowSite: adds a non-allowed site to the allowlist (domain or host scope)', async () => {
  const env = createEnv();
  await allowlist(env);
  const bad = await env.send({ type: 'allowSite', domain: 'google.org', url: 'https://x.google.org/', password: 'nope' });
  assert.equal(bad.error, 'wrong_password');

  const host = await env.send({
    type: 'allowSite', domain: 'example.com', url: 'https://accounts.example.com/login', scope: 'host', password: 'pass1234',
  });
  assert.equal(host.ok, true);
  assert.equal(host.added, 'accounts.example.com');
  assert.equal(host.url, 'https://accounts.example.com/login');
  assert.equal((await env.send({ type: 'status', url: 'https://accounts.example.com/x' })).blocked, false);
  assert.equal((await env.send({ type: 'status', url: 'https://www.example.com/' })).blocked, true, 'host scope only');

  const dom = await env.send({ type: 'allowSite', domain: 'example.com', url: 'https://www.example.com/', scope: 'domain', password: 'pass1234' });
  assert.equal(dom.added, 'example.com');
  assert.equal((await env.send({ type: 'status', url: 'https://shop.example.com/' })).blocked, false);
  const v = await env.send({ type: 'verify', password: 'pass1234' });
  assert.deepEqual(v.settings.allowed, ['wikipedia.org', 'google.com', 'accounts.example.com', 'example.com']);
});

test('allowSite: removes a blocklisted site; scope cannot escape the blocked domain', async () => {
  const env = createEnv();
  await configured(env, [{ domain: 'facebook.com' }, { domain: 'youtube.com' }]);
  const res = await env.send({ type: 'allowSite', domain: 'facebook.com', url: 'https://m.facebook.com/', password: 'pass1234' });
  assert.equal(res.ok, true);
  assert.equal(res.removed, 'facebook.com');
  assert.equal((await env.send({ type: 'status', url: 'https://m.facebook.com/' })).blocked, false);
  assert.equal((await env.send({ type: 'status', url: 'https://youtube.com/' })).blocked, true);

  // A forged URL for another host must not whitelist that host.
  const env2 = createEnv();
  await allowlist(env2);
  const forged = await env2.send({ type: 'allowSite', domain: 'example.com', url: 'https://evil.test/', scope: 'host', password: 'pass1234' });
  assert.equal(forged.added, 'example.com');
  assert.equal((await env2.send({ type: 'status', url: 'https://evil.test/' })).blocked, true);
});

/* --------------------------------------------------------------- history */
const tabSender = (id) => ({ id: 'self', tab: { id, incognito: id >= 100, url: '' } });

test('history: time, visits, blocked attempts and events are recorded', async () => {
  const env = createEnv();
  await configured(env, [{ domain: 'facebook.com' }]);

  await env.send({ type: 'heartbeat', url: 'https://www.youtube.com/watch', ms: 15000 }, tabSender(1));
  await env.send({ type: 'heartbeat', url: 'https://m.youtube.com/', ms: 10000 }, tabSender(1));
  await env.send({ type: 'heartbeat', url: 'https://example.com/', ms: 999999 }, tabSender(1)); // capped at 60s
  await env.send({ type: 'heartbeat', url: 'chrome://newtab/', ms: 5000 }, tabSender(1)); // ignored

  await env.send({ type: 'pageview', url: 'https://en.wiki.org/a', title: 'A', visitId: 'v1' }, tabSender(2));
  await env.send({ type: 'pageview', url: 'https://en.wiki.org/a', title: 'A', visitId: 'v2', reload: true }, tabSender(2));

  env.tabs.set(3, 'https://facebook.com/');
  env.listeners.beforeNav({ tabId: 3, frameId: 0, url: 'https://facebook.com/' });
  env.listeners.tabUpdated(3, { url: 'https://facebook.com/' }); // same attempt, counted once
  await settle();

  await env.send({ type: 'unlock', domain: 'facebook.com', password: 'wrong', minutes: 5 });
  await env.send({ type: 'unlock', domain: 'facebook.com', password: 'pass1234', minutes: 5 });
  await settle();

  const h = await env.send({ type: 'getHistory', password: 'pass1234' });
  assert.equal(h.ok, true);
  const today = h.days[Object.keys(h.days)[0]];
  assert.equal(today['youtube.com'].ms, 25000, 'subdomains merged');
  assert.equal(today['example.com'].ms, 60000);
  assert.equal(today['wiki.org'].visits, 1, 'reloads not counted');
  assert.equal(today['facebook.com'].blocked, 1);
  assert.equal(today['facebook.com'].visits || 0, 0, 'blocked navigations are not visits');
  const types = h.events.map((e) => e.type);
  assert.ok(types.includes('wrong_password'));
  assert.ok(types.includes('unlock'));
  assert.equal(h.events.find((e) => e.type === 'unlock').detail, '5 phút');
  assert.equal(JSON.stringify(h).includes('passwordHash'), false);

  const popup = await env.send({ type: 'popupState', url: '' });
  assert.equal(popup.today.totalMs, 85000);
  assert.equal(popup.today.top[0].domain, 'example.com');
});

test('history: viewing and clearing need the password', async () => {
  const env = createEnv();
  await configured(env);
  await env.send({ type: 'heartbeat', url: 'https://a.com/', ms: 5000 }, tabSender(1));
  assert.equal((await env.send({ type: 'getHistory', password: 'x' })).error, 'wrong_password');
  assert.equal((await env.send({ type: 'clearHistory', password: 'x' })).error, 'wrong_password');
  assert.equal((await env.send({ type: 'clearHistory', password: 'pass1234' })).ok, true);
  await settle();
  const h = await env.send({ type: 'getHistory', password: 'pass1234' });
  assert.deepEqual(h.days, {});
  assert.deepEqual(h.events.map((e) => e.type), ['history_cleared']);
});

test('history: can be turned off, or skip incognito', async () => {
  const env = createEnv();
  await configured(env);
  await env.send({ type: 'saveSettings', password: 'pass1234', settings: { sites: [], historyIncognito: false } });
  await env.send({ type: 'heartbeat', url: 'https://private.com/', ms: 5000 }, tabSender(100));
  await env.send({ type: 'heartbeat', url: 'https://normal.com/', ms: 5000 }, tabSender(1));
  let h = await env.send({ type: 'getHistory', password: 'pass1234' });
  let today = Object.values(h.days)[0];
  assert.ok(today['normal.com']);
  assert.equal(today['private.com'], undefined);

  await env.send({ type: 'clearHistory', password: 'pass1234' });
  await env.send({ type: 'saveSettings', password: 'pass1234', settings: { sites: [], historyEnabled: false } });
  await env.send({ type: 'heartbeat', url: 'https://normal.com/', ms: 5000 }, tabSender(1));
  h = await env.send({ type: 'getHistory', password: 'pass1234' });
  assert.deepEqual(h.days, {});
  assert.equal(h.settings.historyEnabled, false);
});

test('history: old days are pruned by retention', async () => {
  const env = createEnv();
  await configured(env);
  await env.send({ type: 'saveSettings', password: 'pass1234', settings: { sites: [], historyDays: 7 } });
  env.store().history = {
    days: { '2000-01-01': { 'old.com': { ms: 1000, visits: 1, blocked: 0 } } },
    events: [{ t: 1000, type: 'unlock', domain: 'old.com', detail: '' }],
  };
  await env.send({ type: 'heartbeat', url: 'https://new.com/', ms: 5000 }, tabSender(1));
  const h = await env.send({ type: 'getHistory', password: 'pass1234' });
  assert.equal(h.days['2000-01-01'], undefined);
  assert.equal(h.events.some((e) => e.domain === 'old.com'), false);
});

test('history: every URL is logged per visit, with time spent and blocked attempts', async () => {
  const env = createEnv();
  await configured(env, [{ domain: 'facebook.com' }]);
  await env.send({ type: 'pageview', url: 'https://www.youtube.com/watch?v=AAA#t=10', title: '', visitId: 'a' }, tabSender(1));
  await env.send({ type: 'heartbeat', url: 'https://www.youtube.com/watch?v=AAA', ms: 15000, visitId: 'a', title: 'Video A - YouTube' }, tabSender(1));
  await env.send({ type: 'pageview', url: 'https://www.youtube.com/watch?v=BBB', title: 'Video B', visitId: 'b' }, tabSender(1));
  await env.send({ type: 'heartbeat', url: 'https://www.youtube.com/watch?v=BBB', ms: 5000, visitId: 'b' }, tabSender(1));
  await env.send({ type: 'pageview', url: 'https://example.com/', title: 'Ex', visitId: 'c' }, tabSender(1));
  await env.send({ type: 'pageview', url: 'chrome://settings', visitId: 'd' }, tabSender(1));
  env.tabs.set(3, 'https://facebook.com/x');
  env.listeners.beforeNav({ tabId: 3, frameId: 0, url: 'https://facebook.com/x' });
  await settle();
  await settle();

  assert.equal((await env.send({ type: 'getVisits', password: 'bad', domain: 'youtube.com' })).error, 'wrong_password');
  const yt = await env.send({ type: 'getVisits', password: 'pass1234', domain: 'youtube.com', days: 7 });
  assert.equal(yt.ok, true);
  assert.deepEqual(yt.visits.map((v) => v.url), ['https://www.youtube.com/watch?v=BBB', 'https://www.youtube.com/watch?v=AAA']);
  const a = yt.visits[1];
  assert.equal(a.ms, 15000);
  assert.equal(a.title, 'Video A - YouTube', 'title filled in from heartbeat');
  assert.equal(yt.visits[0].ms, 5000);

  const fb = await env.send({ type: 'getVisits', password: 'pass1234', domain: 'facebook.com' });
  assert.equal(fb.visits.length, 1);
  assert.equal(fb.visits[0].blocked, true);
  assert.equal(fb.visits[0].url, 'https://facebook.com/x');

  const all = await env.send({ type: 'getVisits', password: 'pass1234', domain: '' });
  assert.equal(all.total, 4);
});

test('history: URL logging can be switched off and is wiped with the history', async () => {
  const env = createEnv();
  await configured(env);
  await env.send({ type: 'pageview', url: 'https://a.com/1', visitId: 'x' }, tabSender(1));
  assert.equal((await env.send({ type: 'getVisits', password: 'pass1234', domain: 'a.com' })).total, 1);
  await env.send({ type: 'clearHistory', password: 'pass1234' });
  assert.equal((await env.send({ type: 'getVisits', password: 'pass1234', domain: 'a.com' })).total, 0);

  await env.send({ type: 'saveSettings', password: 'pass1234', settings: { sites: [], historyUrls: false } });
  await env.send({ type: 'pageview', url: 'https://a.com/2', visitId: 'y' }, tabSender(1));
  const res = await env.send({ type: 'getVisits', password: 'pass1234', domain: 'a.com' });
  assert.equal(res.total, 0);
  assert.equal(res.enabled, false);
  // Per-domain totals are still kept.
  const h = await env.send({ type: 'getHistory', password: 'pass1234' });
  assert.equal(Object.values(h.days)[0]['a.com'].visits, 1);
});

test('history: visit titles can be updated after the page view', async () => {
  const env = createEnv();
  await configured(env);
  await env.send({ type: 'pageview', url: 'https://spa.com/a', title: '', visitId: 'q' }, tabSender(1));
  await env.send({ type: 'visitTitle', visitId: 'q', title: '  Real   title ' }, tabSender(1));
  const r = await env.send({ type: 'getVisits', password: 'pass1234', domain: 'spa.com' });
  assert.equal(r.visits[0].title, 'Real title');
});

/* ---------------------------------------------------------- 2FA (TOTP) */

const BLN = require('../extension/lib.js');
const codeFor = (secret, offset = 0) => BLN.hotp(secret, BLN.totpStep(Date.now()) + offset, 6);

async function withTotp(env) {
  await configured(env);
  const v = await env.send({ type: 'verify', password: 'pass1234' });
  assert.equal(v.ok, true);
  assert.ok(v.token);
  const begin = await env.send({ type: 'totpBegin', token: v.token });
  assert.equal(begin.ok, true);
  assert.match(begin.uri, /^otpauth:\/\/totp\//);
  assert.equal((await env.send({ type: 'totpConfirm', token: v.token, code: '000000' })).error, 'wrong_code');
  const conf = await env.send({ type: 'totpConfirm', token: v.token, code: await codeFor(begin.secret) });
  assert.equal(conf.ok, true);
  assert.equal(conf.backupCodes.length, 8);
  return { token: v.token, secret: begin.secret, backup: conf.backupCodes };
}

test('2fa: password alone is not enough once enabled', async () => {
  const env = createEnv();
  const { secret } = await withTotp(env);
  assert.equal(env.store().config.totpEnabled, true);
  const info = await env.send({ type: 'blockedInfo', domain: 'facebook.com' });
  assert.equal(info.totp, true);

  const r1 = await env.send({ type: 'unlock', domain: 'facebook.com', password: 'pass1234', minutes: 5 });
  assert.equal(r1.error, 'code_required');
  const r2 = await env.send({ type: 'unlock', domain: 'facebook.com', password: 'pass1234', code: '123456', minutes: 5 });
  assert.equal(r2.error, 'wrong_code');
  assert.equal(r2.attemptsLeft, 4);
  const r3 = await env.send({ type: 'unlock', domain: 'facebook.com', password: 'nope', code: await codeFor(secret), minutes: 5 });
  assert.equal(r3.error, 'wrong_password');
  // Next step's code (clock drift) is accepted.
  const ok = await env.send({ type: 'unlock', domain: 'facebook.com', password: 'pass1234', code: await codeFor(secret, 1), minutes: 5 });
  assert.equal(ok.ok, true);
});

test('2fa: a code cannot be replayed', async () => {
  const env = createEnv();
  const { secret } = await withTotp(env);
  const code = await codeFor(secret, 1);
  assert.equal((await env.send({ type: 'unlock', domain: 'facebook.com', password: 'pass1234', code, minutes: 5 })).ok, true);
  const again = await env.send({ type: 'verify', password: 'pass1234', code });
  assert.equal(again.error, 'wrong_code');
});

test('2fa: backup codes work once each', async () => {
  const env = createEnv();
  const { backup } = await withTotp(env);
  const ok = await env.send({ type: 'verify', password: 'pass1234', code: backup[0].toUpperCase() });
  assert.equal(ok.ok, true);
  assert.equal(ok.settings.backupCodesLeft, 7);
  const again = await env.send({ type: 'verify', password: 'pass1234', code: backup[0] });
  assert.equal(again.error, 'wrong_code');
});

test('2fa: sessions expire, and disabling needs a fresh code', async () => {
  const env = createEnv();
  const { token, secret } = await withTotp(env);
  const s = await env.send({ type: 'saveSettings', token, settings: { sites: [] } });
  assert.equal(s.ok, true);
  assert.equal((await env.send({ type: 'totpDisable', token, code: '' })).error, 'code_required');
  assert.equal((await env.send({ type: 'totpDisable', token: 'forged', code: await codeFor(secret) })).error, 'session_expired');
  assert.equal((await env.send({ type: 'totpDisable', token, code: await codeFor(secret, 1) })).ok, true);
  assert.equal(env.store().config.totpEnabled, false);
  assert.equal(env.store().config.totpSecret, null);

  for (const k of Object.keys(env.store().state.sessions)) env.store().state.sessions[k] = Date.now() - 1;
  assert.equal((await env.send({ type: 'getHistory', token })).error, 'session_expired');
  await env.send({ type: 'logout', token });
});

test('2fa: secret is never exposed to pages', async () => {
  const env = createEnv();
  const { token, secret } = await withTotp(env);
  const v = await env.send({ type: 'verify', token });
  assert.ok(!JSON.stringify(v).includes(secret));
  assert.equal(v.settings.totpEnabled, true);
});

/* ---------------------------------------------------------- Telegram */

const TOKEN = '123456789:AAHfakeTokenFakeTokenFakeTokenFake1';

async function withTelegram(env, extra = {}) {
  if (!env.store().config) await configured(env);
  const settings = Object.assign(
    { sites: [{ domain: 'facebook.com' }], telegramEnabled: true, telegramToken: TOKEN, telegramChatId: '987654321', reportTime: '21:00', deviceName: 'Laptop' },
    extra
  );
  const r = await env.send({ type: 'saveSettings', password: 'pass1234', settings });
  assert.equal(r.ok, true, JSON.stringify(r));
  await settle();
  return r;
}

test('telegram: invalid token / chat are rejected, token never sent back', async () => {
  const env = createEnv();
  await configured(env);
  const bad = await env.send({ type: 'saveSettings', password: 'pass1234', settings: { telegramEnabled: true, telegramToken: 'abc', telegramChatId: '1234' } });
  assert.equal(bad.error, 'telegram_token');
  const badChat = await env.send({ type: 'saveSettings', password: 'pass1234', settings: { telegramEnabled: true, telegramToken: TOKEN, telegramChatId: 'x' } });
  assert.equal(badChat.error, 'telegram_chat');
  const r = await withTelegram(env);
  assert.ok(!JSON.stringify(r).includes(TOKEN));
  assert.equal(r.settings.telegramTokenHint, '123456789:…ake1');
  // Saving with an empty token field keeps the stored token.
  const again = await env.send({ type: 'saveSettings', password: 'pass1234', settings: { telegramEnabled: true, telegramToken: '', telegramChatId: '987654321' } });
  assert.equal(again.ok, true);
  assert.equal(env.store().config.telegramToken, TOKEN);
  assert.match(env.net.uninstallUrl, /sendMessage\?chat_id=987654321&text=/);
});

test('telegram: instant alert on unlock', async () => {
  const env = createEnv();
  await withTelegram(env);
  env.net.sent.length = 0;
  await env.send({ type: 'unlock', domain: 'facebook.com', password: 'pass1234', minutes: 5 });
  await settle();
  const msg = env.net.sent.find((m) => m.body.text.includes('Mở khoá'));
  assert.ok(msg);
  assert.equal(msg.url, 'https://api.telegram.org/bot' + TOKEN + '/sendMessage');
  assert.equal(msg.body.chat_id, '987654321');
  assert.equal(msg.body.parse_mode, 'HTML');
  assert.match(msg.body.text, /facebook\.com/);
  assert.match(msg.body.text, /Laptop/);
});

test('telegram: turning it off warns the old chat first', async () => {
  const env = createEnv();
  await withTelegram(env);
  env.net.sent.length = 0;
  await env.send({ type: 'saveSettings', password: 'pass1234', settings: { telegramEnabled: false } });
  await settle();
  assert.ok(env.net.sent.some((m) => m.body.chat_id === '987654321' && /TẮT báo cáo Telegram/.test(m.body.text)));
  assert.equal(env.net.uninstallUrl, '');
});

test('telegram: daily report is sent once after report time, with retry on failure', async () => {
  const env = createEnv();
  // Report time = start of today, so a report for today is "due"; but enabling skips the current one.
  await withTelegram(env, { reportTime: '00:00' });
  await env.send({ type: 'pageview', url: 'https://youtube.com/watch?v=1', visitId: 'a' }, tabSender(1));
  await env.send({ type: 'heartbeat', url: 'https://youtube.com/watch?v=1', ms: 30000, visitId: 'a' }, tabSender(1));
  env.net.sent.length = 0;
  env.listeners.alarm({ name: 'tick' });
  await settle();
  assert.equal(env.net.sent.length, 0, 'no catch-up of the day it was enabled');

  // Pretend the last report was yesterday -> today's report goes out, once.
  const y = BLN.dayKey(BLN.startOfDay(Date.now()) - 43200000);
  env.store().telegram = { lastReportDay: y, retryAt: 0 };
  env.net.fail = true;
  env.listeners.alarm({ name: 'tick' });
  await settle();
  assert.equal(env.net.sent.length, 1);
  assert.equal(env.store().telegram.lastReportDay, y);
  assert.match(env.store().telegram.lastError, /Unauthorized/);
  env.listeners.alarm({ name: 'tick' });
  await settle();
  assert.equal(env.net.sent.length, 1, 'waits before retrying');

  env.net.fail = false;
  env.store().telegram.retryAt = 0;
  env.listeners.alarm({ name: 'tick' });
  await settle();
  assert.equal(env.net.sent.length, 2);
  const report = env.net.sent[1].body.text;
  assert.match(report, /báo cáo/);
  assert.match(report, /youtube\.com/);
  assert.equal(env.store().telegram.lastReportDay, BLN.dayKey(Date.now()));
  env.listeners.alarm({ name: 'tick' });
  await settle();
  assert.equal(env.net.sent.length, 2);
});

test('telegram: test message uses draft values and needs a session', async () => {
  const env = createEnv();
  await configured(env);
  assert.equal((await env.send({ type: 'telegramTest', token: 'nope', telegramToken: TOKEN, telegramChatId: '42424' })).error, 'session_expired');
  const v = await env.send({ type: 'verify', password: 'pass1234' });
  env.net.sent.length = 0;
  const r = await env.send({ type: 'telegramTest', token: v.token, telegramToken: TOKEN, telegramChatId: '42424' });
  assert.equal(r.ok, true);
  assert.equal(env.net.sent[0].body.chat_id, '42424');
  assert.match(env.net.sent[0].body.text, /Kết nối Telegram thành công/);
  env.net.fail = true;
  const f = await env.send({ type: 'telegramTest', token: v.token, telegramToken: TOKEN, telegramChatId: '42424' });
  assert.equal(f.error, 'telegram_send');
  assert.equal(f.detail, 'Unauthorized');
});
