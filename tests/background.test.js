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
  const chrome = {
    runtime: {
      id: 'self',
      getURL: (p) => 'chrome-extension://self/' + p,
      onMessage: on('message'),
      onStartup: on('startup'),
      onInstalled: on('installed'),
      openOptionsPage: () => {},
    },
    storage: {
      local: {
        get: async (keys) => {
          const out = {};
          for (const k of keys) if (k in store) out[k] = structuredClone(store[k]);
          return out;
        },
        set: async (obj) => {
          Object.assign(store, structuredClone(obj));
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
    Date,
  });
  ctx.self = ctx;
  ctx.globalThis = ctx;
  vm.runInContext(fs.readFileSync(path.join(EXT, 'lib.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(EXT, 'background.js'), 'utf8'), ctx);

  const send = (msg, sender = { id: 'self' }) =>
    new Promise((resolve) => listeners.message(msg, sender, (r) => resolve(JSON.parse(JSON.stringify(r)))));
  return { send, tabs, listeners, store: () => store, ctx };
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
