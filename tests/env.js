/* Runs background.js against an in-memory fake of the WebExtension API. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const EXT = path.join(__dirname, '..', 'extension');
const PAGE = { id: 'self', url: 'chrome-extension://self/options.html' };

/**
 * flavor: 'chrome' (default) or 'firefox' — Firefox exposes `browser`, extension
 * pages live on moz-extension://, and there is no storage.setAccessLevel.
 */
function createEnv(flavor = process.env.BL_FLAVOR || 'chrome') {
  const origin = flavor === 'firefox' ? 'moz-extension://0b1c2d3e-uuid/' : 'chrome-extension://self/';
  let store = {};
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => (listeners[name] = fn) });
  const tabs = new Map();
  const alarms = new Map();
  const net = { sent: [], fail: false, uninstallUrl: null };
  const chrome = {
    runtime: {
      id: 'self',
      getURL: (p) => origin + p,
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
  if (flavor === 'chrome') chrome.storage.local.setAccessLevel = async () => {};
  const ctx = vm.createContext({
    [flavor === 'firefox' ? 'browser' : 'chrome']: chrome,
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

  // Default sender: one of our own pages. Content-script senders (with .tab) get the page URL.
  const page = { id: 'self', url: origin + 'options.html' };
  const send = (msg, sender = page) => {
    if (sender.tab && !sender.url) sender = Object.assign({}, sender, { url: msg.url || 'https://example.com/' });
    return new Promise((resolve) => listeners.message(msg, sender, (r) => resolve(JSON.parse(JSON.stringify(r)))));
  };
  return { send, tabs, listeners, store: () => store, ctx, net };
}

async function configured(env, sites = [{ domain: 'facebook.com', dailyLimitMin: 0 }]) {
  assert.deepEqual(await env.send({ type: 'setup', password: 'pass1234' }), { ok: true });
  const res = await env.send({ type: 'saveSettings', password: 'pass1234', settings: { sites, maxSessionMin: 60, presets: [5, 15] } });
  assert.equal(res.ok, true);
}

const settle = () => new Promise((r) => setTimeout(r, 20));

module.exports = { createEnv, configured, settle, PAGE };
