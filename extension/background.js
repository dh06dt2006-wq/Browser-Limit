/*
 * Browser Limit — background script.
 * Chrome/Edge/Safari run this as a service worker (importScripts loads lib.js);
 * Firefox runs it as an event page with lib.js listed before it.
 */
'use strict';

if (typeof importScripts === 'function' && typeof self.BL === 'undefined') {
  importScripts('lib.js');
}

const ext = globalThis.browser || globalThis.chrome;

const DEFAULT_CONFIG = {
  passwordHash: null,
  salt: null,
  iterations: 150000,
  sites: [], // [{ domain: 'facebook.com', dailyLimitMin: 0, mode: 'always' | 'schedule' }]  0 = no daily cap
  schedules: [], // [{ days: [1,2,3,4,5], start: '08:00', end: '17:00' }]  0 = Sunday
  // Allowlist mode: block every website except `allowed` (always, or only inside schedule windows).
  allowlistEnabled: false,
  allowlistMode: 'always', // 'always' | 'schedule'
  allowed: [], // ['google.com', 'wikipedia.org']
  maxSessionMin: 60,
  presets: [5, 15, 30, 60],
  showTimer: true,
  guardManagement: true, // password-protect the browser's extension manager pages
  adminMinutes: 5,
  maxAttempts: 5,
  lockoutMin: 5,
  historyEnabled: true, // record time spent, visits and events
  historyDays: 30, // retention
  historyIncognito: true, // also record incognito/private windows
  historyUrls: true, // keep every visited URL (not just per-domain totals)
};

const DEFAULT_STATE = {
  unlocks: {}, // domain -> { start, expiresAt }
  usage: { date: '', used: {} }, // used: domain -> ms used today
  failed: { count: 0, until: 0 },
  adminUntil: 0, // extension manager pages are open until this time
};

const TICK_ALARM = 'tick';
const EXPIRE_PREFIX = 'expire:';
const SCHEDULE_ALARM = 'schedule';
const ADMIN_ALARM = 'admin';

/* ------------------------------------------------------------------ storage */

let queue = Promise.resolve();
/** Serialize read-modify-write cycles so concurrent events don't clobber state. */
function exclusive(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

async function load() {
  const data = await ext.storage.local.get(['config', 'state']);
  const config = Object.assign({}, DEFAULT_CONFIG, data.config || {});
  const raw = data.state || {};
  const state = {
    unlocks: Object.assign({}, raw.unlocks || {}),
    usage: raw.usage && raw.usage.used ? raw.usage : { date: '', used: {} },
    failed: Object.assign({ count: 0, until: 0 }, raw.failed || {}),
    adminUntil: raw.adminUntil || 0,
  };
  const today = BL.dayKey(Date.now());
  if (state.usage.date !== today) state.usage = { date: today, used: {} };
  return { config, state };
}

function saveState(state) {
  return ext.storage.local.set({ state });
}

function saveConfig(config) {
  return ext.storage.local.set({ config });
}

/* ------------------------------------------------------------------- logic */

function isConfigured(config) {
  return !!(config.passwordHash && config.salt);
}

function siteFor(config, domain) {
  return config.sites.find((s) => s.domain === domain) || null;
}

function usesSchedule(site) {
  return !!site && site.mode === 'schedule';
}

/** Is this site restricted right now (always-on, or inside a schedule window)? */
function restrictedNow(config, site, now) {
  if (!site) return false;
  return !usesSchedule(site) || BL.inSchedule(config.schedules, now);
}

/** Elapsed time of an active session that falls within today. */
function activeTodayMs(unlock, now) {
  if (!unlock) return 0;
  const from = Math.max(unlock.start, BL.startOfDay(now));
  const to = Math.min(now, unlock.expiresAt);
  return Math.max(0, to - from);
}

function usedTodayMs(state, domain, now) {
  return (state.usage.used[domain] || 0) + activeTodayMs(state.unlocks[domain], now);
}

/** Remaining daily allowance in ms, or null when the site has no daily cap. */
function remainingTodayMs(config, state, domain, now) {
  const site = siteFor(config, domain);
  if (!site || !site.dailyLimitMin) return null;
  return Math.max(0, site.dailyLimitMin * 60000 - usedTodayMs(state, domain, now));
}

/** End a session and book its time into today's usage. */
function finishUnlock(state, domain, now) {
  const unlock = state.unlocks[domain];
  if (!unlock) return;
  const spent = activeTodayMs(unlock, now);
  state.usage.used[domain] = (state.usage.used[domain] || 0) + spent;
  delete state.unlocks[domain];
  ext.alarms.clear(EXPIRE_PREFIX + domain);
}

/** Drop expired sessions. Returns true if anything changed. */
function cleanupExpired(state, now) {
  let changed = false;
  for (const domain of Object.keys(state.unlocks)) {
    if (state.unlocks[domain].expiresAt <= now) {
      finishUnlock(state, domain, now);
      changed = true;
    }
  }
  return changed;
}

function allowlistScheduled(config) {
  return config.allowlistMode === 'schedule';
}

function allowlistActive(config, now) {
  return !!config.allowlistEnabled && (!allowlistScheduled(config) || BL.inSchedule(config.schedules, now));
}

/** Key used to unlock a site that isn't in the allowlist: its registrable domain. */
function allowlistKey(host) {
  return BL.baseDomain(host);
}

/**
 * Which rule covers `host` right now, or null if it is simply free.
 *   { domain, via: 'allowlist' | 'blocklist', site, restricted, scheduled }
 * `restricted: false` means "free for now but a schedule will restrict it later".
 */
function ruleFor(config, host, now) {
  if (!host || !isConfigured(config)) return null;
  const allowedHere = !!BL.matchDomain(host, config.allowed || []);
  if (allowlistActive(config, now) && !allowedHere) {
    return { domain: allowlistKey(host), via: 'allowlist', site: null, restricted: true, scheduled: allowlistScheduled(config) };
  }
  const domain = BL.matchDomain(host, config.sites.map((s) => s.domain));
  if (domain) {
    const site = siteFor(config, domain);
    return { domain, via: 'blocklist', site, restricted: restrictedNow(config, site, now), scheduled: usesSchedule(site) };
  }
  if (config.allowlistEnabled && allowlistScheduled(config) && !allowedHere) {
    return { domain: allowlistKey(host), via: 'allowlist', site: null, restricted: false, scheduled: true };
  }
  return null;
}

function statusFor(config, state, url, now) {
  const host = BL.hostFromUrl(url);
  const rule = ruleFor(config, host, now);
  if (!rule) return { blocked: false };
  const domain = rule.domain;
  if (!rule.restricted) {
    // Free time: tell the page when blocking starts so it can lock itself on time.
    return { blocked: false, domain, blockAt: BL.nextScheduleStart(config.schedules, now) };
  }
  const unlock = state.unlocks[domain];
  if (unlock && unlock.expiresAt > now) {
    return { blocked: false, domain, expiresAt: unlock.expiresAt, showTimer: config.showTimer };
  }
  return { blocked: true, domain };
}

function blockedPageUrl(url, domain) {
  return (
    ext.runtime.getURL('blocked.html') +
    '?domain=' + encodeURIComponent(domain) +
    '&url=' + encodeURIComponent(url)
  );
}

function guardedNow(config, state, now) {
  return isConfigured(config) && config.guardManagement && !(state.adminUntil > now);
}

function guardPageUrl(url) {
  return ext.runtime.getURL('guard.html') + '?url=' + encodeURIComponent(url);
}

async function enforceTab(tabId, url, ctx) {
  if (tabId == null || tabId < 0 || !url) return;
  const { config, state } = ctx || (await load());
  if (BL.isManagementPage(url)) {
    if (guardedNow(config, state, Date.now())) {
      try {
        await ext.tabs.update(tabId, { url: guardPageUrl(url) });
      } catch (e) {
        // Some browsers refuse to navigate away from internal pages; close it instead.
        Promise.resolve(ext.tabs.remove(tabId)).catch(() => {});
      }
    }
    return;
  }
  const st = statusFor(config, state, url, Date.now());
  if (st.blocked) {
    if (firstBlock(tabId, url)) {
      tabIncognito(tabId).then((incognito) => {
        updateHistory((h) => bumpSite(h, st.domain, 'blocked', 1), { incognito });
        const clean = cleanUrl(url);
        if (clean) {
          updateVisits(BL.dayKey(Date.now()), (list) => {
            list.push({ id: '', t: Date.now(), url: clean, title: '', domain: st.domain, ms: 0, blocked: true });
          }, { incognito });
        }
      });
    }
    try {
      await ext.tabs.update(tabId, { url: blockedPageUrl(url, st.domain) });
    } catch (e) {
      // Tab may have been closed in the meantime.
    }
  }
}

async function enforceAll() {
  const ctx = await load();
  const tabs = await ext.tabs.query({});
  await Promise.all(tabs.map((t) => enforceTab(t.id, t.url || t.pendingUrl, ctx)));
}

function scheduleExpiries(state, config) {
  for (const [domain, unlock] of Object.entries(state.unlocks)) {
    ext.alarms.create(EXPIRE_PREFIX + domain, { when: Math.max(Date.now() + 1000, unlock.expiresAt) });
  }
  if (state.adminUntil > Date.now()) ext.alarms.create(ADMIN_ALARM, { when: state.adminUntil + 200 });
  const next = config ? BL.nextScheduleChange(config.schedules, Date.now()) : 0;
  if (next) ext.alarms.create(SCHEDULE_ALARM, { when: next + 500 });
  else if (config) ext.alarms.clear(SCHEDULE_ALARM);
}

/** Expire due sessions, persist, and re-block tabs. */
function tick() {
  return exclusive(async () => {
    const { config, state } = await load();
    cleanupExpired(state, Date.now());
    await saveState(state); // also persists a day rollover
    scheduleExpiries(state, config);
    pruneVisits(config, false).catch(() => {});
  }).then(enforceAll);
}

/* ------------------------------------------------------------------- history */
/*
 * storage.local.history = {
 *   days:   { 'YYYY-MM-DD': { domain: { ms, visits, blocked } } },
 *   events: [{ t, type, domain, detail }]   // newest last
 * }
 * Kept under its own key so frequent writes don't wake listeners of config/state.
 */

const HISTORY_MAX_EVENTS = 2000;
const HEARTBEAT_MAX_MS = 60000;

let historyQueue = Promise.resolve();
function historyExclusive(fn) {
  const run = historyQueue.then(fn, fn);
  historyQueue = run.catch(() => {});
  return run;
}

async function loadHistory() {
  const data = await ext.storage.local.get(['history']);
  const h = data.history || {};
  return { days: h.days || {}, events: Array.isArray(h.events) ? h.events : [] };
}

function pruneHistory(history, config, now) {
  const cutoff = BL.dayKey(BL.startOfDay(now) - (config.historyDays - 1) * 86400000);
  for (const day of Object.keys(history.days)) if (day < cutoff) delete history.days[day];
  const oldest = BL.startOfDay(now) - (config.historyDays - 1) * 86400000;
  history.events = history.events.filter((e) => e.t >= oldest).slice(-HISTORY_MAX_EVENTS);
}

/** Apply `fn(history, config)` if history is on (and allowed for this window). */
function updateHistory(fn, opts) {
  return historyExclusive(async () => {
    const { config } = await load();
    if (!config.historyEnabled || !isConfigured(config)) return;
    if (opts && opts.incognito && !config.historyIncognito) return;
    const history = await loadHistory();
    fn(history, config);
    pruneHistory(history, config, Date.now());
    await ext.storage.local.set({ history });
  });
}

function bumpSite(history, domain, field, amount) {
  const day = BL.dayKey(Date.now());
  const sites = history.days[day] || (history.days[day] = {});
  const rec = sites[domain] || (sites[domain] = { ms: 0, visits: 0, blocked: 0 });
  rec[field] = (rec[field] || 0) + amount;
}

function logEvent(type, domain, detail, opts) {
  return updateHistory((h) => {
    h.events.push({ t: Date.now(), type, domain: domain || '', detail: detail || '' });
  }, opts);
}

function siteKey(url) {
  const host = BL.hostFromUrl(url);
  return host ? BL.baseDomain(host) : '';
}

async function tabIncognito(tabId) {
  try {
    const tab = await ext.tabs.get(tabId);
    return !!(tab && tab.incognito);
  } catch (e) {
    return false;
  }
}

/* ---- per-visit URL log: storage.local['visits:YYYY-MM-DD'] = [{ id, t, url, title, domain, ms, reload?, blocked? }] ---- */

const VISITS_PREFIX = 'visits:';
const MAX_VISITS_PER_DAY = 5000;

function cleanUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    u.hash = '';
    return u.href.slice(0, 2000);
  } catch (e) {
    return '';
  }
}

function clip(text, n) {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, n);
}

/** Apply `fn(list)` to one day's visit list, if URL logging is on for this window. */
function updateVisits(day, fn, opts) {
  return historyExclusive(async () => {
    const { config } = await load();
    if (!config.historyEnabled || !config.historyUrls || !isConfigured(config)) return;
    if (opts && opts.incognito && !config.historyIncognito) return;
    const key = VISITS_PREFIX + day;
    const data = await ext.storage.local.get([key]);
    const list = Array.isArray(data[key]) ? data[key] : [];
    if (fn(list) === false) return;
    if (list.length > MAX_VISITS_PER_DAY) list.splice(0, list.length - MAX_VISITS_PER_DAY);
    await ext.storage.local.set({ [key]: list });
  });
}

/** Day keys for the last `n` days, newest first. */
function lastDayKeys(n, now) {
  const out = [];
  const d = new Date(BL.startOfDay(now));
  for (let i = 0; i < n; i++) {
    out.push(BL.dayKey(d));
    d.setDate(d.getDate() - 1);
  }
  return out;
}

/** Drop visit lists older than the retention window (checks ~400 days back, no key listing needed). */
let lastVisitPrune = '';
async function pruneVisits(config, force) {
  const today = BL.dayKey(Date.now());
  if (!force && lastVisitPrune === today) return;
  lastVisitPrune = today;
  const keep = force ? 0 : config.historyDays;
  const stale = lastDayKeys(keep + 400, Date.now()).slice(keep).map((d) => VISITS_PREFIX + d);
  await ext.storage.local.remove(stale);
}

// The same blocked navigation can be reported by several events; count it once.
const recentBlocks = new Map();
function firstBlock(tabId, url) {
  const key = tabId + ' ' + url;
  const now = Date.now();
  for (const [k, t] of recentBlocks) if (now - t > 5000) recentBlocks.delete(k);
  if (recentBlocks.has(key)) return false;
  recentBlocks.set(key, now);
  return true;
}

/* ------------------------------------------------------------------ password */

/**
 * Verify a password, applying the failed-attempt lockout.
 * Mutates state.failed; caller must persist state.
 */
async function checkPassword(config, state, password, now, context) {
  if (!isConfigured(config)) return { ok: false, error: 'not_configured' };
  if (state.failed.until > now) return { ok: false, error: 'locked_out', until: state.failed.until };
  const hash = await BL.hashPassword(String(password || ''), config.salt, config.iterations);
  if (BL.safeEqual(hash, config.passwordHash)) {
    state.failed = { count: 0, until: 0 };
    return { ok: true };
  }
  state.failed.count += 1;
  logEvent('wrong_password', context);
  if (state.failed.count >= config.maxAttempts) {
    state.failed = { count: 0, until: now + config.lockoutMin * 60000 };
    logEvent('lockout', context, config.lockoutMin + ' phút');
    return { ok: false, error: 'locked_out', until: state.failed.until };
  }
  return { ok: false, error: 'wrong_password', attemptsLeft: config.maxAttempts - state.failed.count };
}

async function makePasswordFields(password) {
  const salt = BL.randomSalt();
  const iterations = DEFAULT_CONFIG.iterations;
  const passwordHash = await BL.hashPassword(password, salt, iterations);
  return { salt, iterations, passwordHash };
}

function validPassword(pw) {
  return typeof pw === 'string' && pw.length >= 4 && pw.length <= 256;
}

/** Settings without secrets, for the UI. */
function publicSettings(config, state, now) {
  return {
    configured: isConfigured(config),
    sites: config.sites.map((s) => ({
      domain: s.domain,
      dailyLimitMin: s.dailyLimitMin || 0,
      mode: usesSchedule(s) ? 'schedule' : 'always',
      usedTodayMs: usedTodayMs(state, s.domain, now),
    })),
    schedules: config.schedules,
    allowlistEnabled: !!config.allowlistEnabled,
    allowlistMode: allowlistScheduled(config) ? 'schedule' : 'always',
    allowed: (config.allowed || []).slice(),
    maxSessionMin: config.maxSessionMin,
    presets: config.presets,
    showTimer: config.showTimer,
    historyEnabled: config.historyEnabled,
    historyDays: config.historyDays,
    historyIncognito: config.historyIncognito,
    historyUrls: config.historyUrls,
    guardManagement: config.guardManagement,
    adminMinutes: config.adminMinutes,
    maxAttempts: config.maxAttempts,
    lockoutMin: config.lockoutMin,
  };
}

function sanitizeSettings(input, current) {
  const seen = new Set();
  const sites = [];
  for (const s of Array.isArray(input.sites) ? input.sites : []) {
    const domain = BL.normalizeDomain(s && s.domain);
    if (!domain || seen.has(domain)) continue;
    seen.add(domain);
    sites.push({
      domain,
      dailyLimitMin: BL.clampInt(s.dailyLimitMin, 0, 1440, 0),
      mode: s.mode === 'schedule' ? 'schedule' : 'always',
    });
  }
  const schedules = [];
  for (const sc of Array.isArray(input.schedules) ? input.schedules : []) {
    if (!sc) continue;
    const days = Array.from(new Set((Array.isArray(sc.days) ? sc.days : []).map(Number)))
      .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      .sort();
    if (!days.length || BL.parseTime(sc.start) === null || BL.parseTime(sc.end) === null) continue;
    const norm = (t) => {
      const m = BL.parseTime(t);
      return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
    };
    schedules.push({ days, start: norm(sc.start), end: norm(sc.end) });
    if (schedules.length >= 20) break;
  }
  const maxSessionMin = BL.clampInt(input.maxSessionMin, 1, 1440, current.maxSessionMin);
  let presets = (Array.isArray(input.presets) ? input.presets : [])
    .map((p) => BL.clampInt(p, 1, 1440, 0))
    .filter((p) => p > 0);
  presets = Array.from(new Set(presets)).sort((a, b) => a - b).slice(0, 8);
  if (!presets.length) presets = DEFAULT_CONFIG.presets.slice();
  const allowed = [];
  for (const a of Array.isArray(input.allowed) ? input.allowed : []) {
    const d = BL.normalizeDomain(a);
    if (d && !allowed.includes(d)) allowed.push(d);
    if (allowed.length >= 500) break;
  }
  return {
    sites,
    schedules,
    allowlistEnabled: input.allowlistEnabled === true,
    allowlistMode: input.allowlistMode === 'schedule' ? 'schedule' : 'always',
    allowed,
    maxSessionMin,
    presets,
    showTimer: input.showTimer !== false,
    historyEnabled: input.historyEnabled !== false,
    historyDays: BL.clampInt(input.historyDays, 1, 365, current.historyDays),
    historyIncognito: input.historyIncognito !== false,
    historyUrls: input.historyUrls !== false,
    guardManagement: input.guardManagement !== false,
    adminMinutes: BL.clampInt(input.adminMinutes, 1, 60, current.adminMinutes),
    maxAttempts: BL.clampInt(input.maxAttempts, 1, 50, current.maxAttempts),
    lockoutMin: BL.clampInt(input.lockoutMin, 1, 1440, current.lockoutMin),
  };
}

/* ------------------------------------------------------------------ messages */

const handlers = {
  /** Content script: is this page allowed right now? */
  async status(msg) {
    const { config, state } = await load();
    return statusFor(config, state, msg.url, Date.now());
  },

  /** Content script: timer ran out or page restored from cache — re-check this tab. */
  async enforce(msg, sender) {
    await tick();
    if (sender.tab) await enforceTab(sender.tab.id, sender.tab.url || msg.url);
    return { ok: true };
  },

  /** Blocked page: everything needed to render the unlock form. */
  async blockedInfo(msg) {
    const { config, state } = await load();
    const now = Date.now();
    const domain = BL.normalizeDomain(msg.domain);
    const unlock = state.unlocks[domain];
    const rule = ruleFor(config, domain, now);
    return {
      configured: isConfigured(config),
      domain,
      listed: !!rule,
      via: rule ? rule.via : '',
      blockedNow: !!rule && rule.restricted,
      scheduleEndsAt: rule && rule.restricted && rule.scheduled ? BL.scheduleEnd(config.schedules, now) : 0,
      unlockedUntil: unlock && unlock.expiresAt > now ? unlock.expiresAt : 0,
      remainingTodayMs: remainingTodayMs(config, state, domain, now),
      dailyLimitMin: (siteFor(config, domain) || {}).dailyLimitMin || 0,
      maxSessionMin: config.maxSessionMin,
      presets: config.presets,
      lockedOutUntil: state.failed.until > now ? state.failed.until : 0,
    };
  },

  async unlock(msg) {
    return exclusive(async () => {
      const { config, state } = await load();
      const now = Date.now();
      const domain = BL.normalizeDomain(msg.domain);
      const rule = ruleFor(config, domain, now);
      if (!rule) return { ok: false, error: 'not_listed' };
      if (!rule.restricted) return { ok: true, expiresAt: 0, url: BL.safeReturnUrl(msg.url, domain) };

      const remaining = remainingTodayMs(config, state, domain, now);
      if (remaining !== null && remaining < 1000) return { ok: false, error: 'daily_limit' };

      const check = await checkPassword(config, state, msg.password, now, msg.domain);
      await saveState(state);
      if (!check.ok) return check;

      let ms = BL.clampInt(msg.minutes, 1, config.maxSessionMin, Math.min(15, config.maxSessionMin)) * 60000;
      finishUnlock(state, domain, now);
      const left = remainingTodayMs(config, state, domain, now);
      if (left !== null) ms = Math.min(ms, left);
      state.unlocks[domain] = { start: now, expiresAt: now + ms };
      await saveState(state);
      logEvent('unlock', domain, Math.round(ms / 60000) + ' phút');
      scheduleExpiries(state, config);
      return { ok: true, expiresAt: now + ms, url: BL.safeReturnUrl(msg.url, domain) };
    });
  },

  /**
   * Blocked page: permanently allow a site (password required).
   * Allowlist block -> add host or base domain to `allowed`;
   * blocklist block -> remove the blocklist entry.
   */
  async allowSite(msg) {
    const result = await exclusive(async () => {
      const { config, state } = await load();
      const now = Date.now();
      const domain = BL.normalizeDomain(msg.domain);
      const rawHost = BL.hostFromUrl(msg.url || '');
      // Only trust the URL's host if it belongs to the blocked domain.
      const host = rawHost && BL.matchDomain(rawHost, [domain]) ? rawHost : '';
      const rule = ruleFor(config, host || domain, now);
      if (!rule) return { ok: true, url: BL.safeReturnUrl(msg.url, domain) };

      const check = await checkPassword(config, state, msg.password, now, msg.domain);
      await saveState(state);
      if (!check.ok) return check;

      let added = '';
      let removed = '';
      if (rule.via === 'allowlist') {
        added = msg.scope === 'host' && host ? BL.normalizeDomain(host) : rule.domain;
        if (!added) return { ok: false, error: 'invalid_domain' };
        if (!config.allowed.includes(added)) config.allowed = config.allowed.concat(added);
      } else {
        removed = rule.domain;
        config.sites = config.sites.filter((s) => s.domain !== removed);
      }
      finishUnlock(state, rule.domain, now);
      await saveConfig(config);
      await saveState(state);
      if (added) logEvent('allowlist_add', added);
      if (removed) logEvent('blocklist_remove', removed);
      return { ok: true, added, removed, url: BL.safeReturnUrl(msg.url, domain) };
    });
    if (result.ok) await enforceAll();
    return result;
  },

  async lock(msg) {
    await exclusive(async () => {
      const { state } = await load();
      const now = Date.now();
      if (msg.all) Object.keys(state.unlocks).forEach((d) => finishUnlock(state, d, now));
      else finishUnlock(state, BL.normalizeDomain(msg.domain), now);
      logEvent('lock', msg.all ? '' : BL.normalizeDomain(msg.domain), msg.all ? 'tất cả' : '');
      await saveState(state);
    });
    await enforceAll();
    return { ok: true };
  },

  /** Popup: overview. */
  async popupState(msg) {
    const { config, state } = await load();
    const now = Date.now();
    cleanupExpired(state, now);
    const host = BL.hostFromUrl((msg && msg.url) || '');
    const rule = host ? ruleFor(config, host, now) : null;
    const history = config.historyEnabled ? await loadHistory() : null;
    const todaySites = (history && history.days[BL.dayKey(now)]) || {};
    const today = Object.entries(todaySites)
      .map(([domain, r]) => ({ domain, ms: r.ms || 0 }))
      .filter((x) => x.ms >= 1000)
      .sort((a, b) => b.ms - a.ms);
    return {
      configured: isConfigured(config),
      today: config.historyEnabled ? { totalMs: today.reduce((a, x) => a + x.ms, 0), top: today.slice(0, 3) } : null,
      allowlist: config.allowlistEnabled ? { active: allowlistActive(config, now), count: config.allowed.length } : null,
      current: host
        ? {
            host,
            allowed: !!BL.matchDomain(host, config.allowed || []),
            rule: rule && {
              domain: rule.domain,
              via: rule.via,
              restricted: rule.restricted,
              until: !rule.scheduled ? 0 : rule.restricted ? BL.scheduleEnd(config.schedules, now) : BL.nextScheduleStart(config.schedules, now),
            },
          }
        : null,
      adminUntil: state.adminUntil > now ? state.adminUntil : 0,
      domains: config.sites.map((s) => s.domain),
      sites: config.sites.map((s) => {
        const scheduled = usesSchedule(s);
        const active = restrictedNow(config, s, now);
        return {
          domain: s.domain,
          scheduled,
          active,
          // When the current state flips (end of block, or start of next block).
          until: !scheduled ? 0 : active ? BL.scheduleEnd(config.schedules, now) : BL.nextScheduleStart(config.schedules, now),
        };
      }),
      unlocks: Object.entries(state.unlocks).map(([domain, u]) => ({
        domain,
        expiresAt: u.expiresAt,
        remainingTodayMs: remainingTodayMs(config, state, domain, now),
      })),
    };
  },

  /** Adding a restriction never needs the password. */
  async addSite(msg) {
    const result = await exclusive(async () => {
      const { config } = await load();
      const domain = BL.normalizeDomain(msg.domain);
      if (!domain) return { ok: false, error: 'invalid_domain' };
      if (!isConfigured(config)) return { ok: false, error: 'not_configured' };
      if (!siteFor(config, domain)) {
        config.sites.push({ domain, dailyLimitMin: 0, mode: 'always' });
        await saveConfig(config);
      }
      return { ok: true, domain };
    });
    if (result.ok) await enforceAll();
    return result;
  },

  /** First run: set the password. Refused once a password exists. */
  async setup(msg) {
    return exclusive(async () => {
      const { config } = await load();
      if (isConfigured(config)) return { ok: false, error: 'already_configured' };
      if (!validPassword(msg.password)) return { ok: false, error: 'weak_password' };
      Object.assign(config, await makePasswordFields(msg.password));
      await saveConfig(config);
      return { ok: true };
    });
  },

  /** Guard page: open the extension manager for a few minutes. */
  async adminUnlock(msg) {
    return exclusive(async () => {
      const { config, state } = await load();
      const now = Date.now();
      const check = await checkPassword(config, state, msg.password, now, 'admin');
      if (check.ok) {
        state.adminUntil = now + config.adminMinutes * 60000;
        logEvent('admin_unlock', '', config.adminMinutes + ' phút');
      }
      await saveState(state);
      if (!check.ok) return check;
      scheduleExpiries(state, config);
      return { ok: true, until: state.adminUntil };
    });
  },

  async adminLock() {
    await exclusive(async () => {
      const { state } = await load();
      state.adminUntil = 0;
      await saveState(state);
    });
    await enforceAll();
    return { ok: true };
  },

  async guardInfo() {
    const { config, state } = await load();
    const now = Date.now();
    return {
      guarded: guardedNow(config, state, now),
      adminMinutes: config.adminMinutes,
      lockedOutUntil: state.failed.until > now ? state.failed.until : 0,
    };
  },

  /** Options page login: returns settings when the password is right. */
  async verify(msg) {
    return exclusive(async () => {
      const { config, state } = await load();
      const check = await checkPassword(config, state, msg.password, Date.now(), 'settings');
      await saveState(state);
      if (!check.ok) return check;
      return { ok: true, settings: publicSettings(config, state, Date.now()) };
    });
  },

  async saveSettings(msg) {
    const result = await exclusive(async () => {
      const { config, state } = await load();
      const now = Date.now();
      const check = await checkPassword(config, state, msg.password, now, 'settings');
      if (!check.ok) {
        await saveState(state);
        return check;
      }
      Object.assign(config, sanitizeSettings(msg.settings || {}, config));
      logEvent('settings_saved');
      for (const d of Object.keys(state.unlocks)) if (!ruleFor(config, d, now)) finishUnlock(state, d, now);
      await saveConfig(config);
      await saveState(state);
      scheduleExpiries(state, config);
      return { ok: true, settings: publicSettings(config, state, now) };
    });
    if (result.ok) await enforceAll();
    return result;
  },

  async changePassword(msg) {
    return exclusive(async () => {
      const { config, state } = await load();
      const check = await checkPassword(config, state, msg.oldPassword, Date.now(), 'settings');
      await saveState(state);
      if (!check.ok) return check;
      if (!validPassword(msg.newPassword)) return { ok: false, error: 'weak_password' };
      Object.assign(config, await makePasswordFields(msg.newPassword));
      await saveConfig(config);
      logEvent('password_changed');
      return { ok: true };
    });
  },

  /** Content script: the page was visible and focused for `ms`. */
  async heartbeat(msg, sender) {
    const domain = siteKey(msg.url);
    const ms = BL.clampInt(msg.ms, 0, HEARTBEAT_MAX_MS, 0);
    if (!domain || !ms || !sender.tab) return { ok: true };
    // Blocked pages never run the content script, but be safe: don't count them.
    const { config, state } = await load();
    if (statusFor(config, state, msg.url, Date.now()).blocked) return { ok: true };
    const opts = { incognito: !!sender.tab.incognito };
    await updateHistory((h) => bumpSite(h, domain, 'ms', ms), opts);
    if (msg.visitId) {
      const id = String(msg.visitId).slice(0, 40);
      const title = clip(msg.title, 200);
      await updateVisits(BL.dayKey(Date.now()), (list) => {
        for (let i = list.length - 1; i >= 0; i--) {
          if (list[i].id === id) {
            list[i].ms = (list[i].ms || 0) + ms;
            if (title) list[i].title = title;
            return true;
          }
        }
        return false; // visit started on another day: nothing to update
      }, opts);
    }
    return { ok: true };
  },

  /** Content script: the page title of a visit became known or changed. */
  async visitTitle(msg, sender) {
    const id = String(msg.visitId || '').slice(0, 40);
    const title = clip(msg.title, 200);
    if (!id || !title || !sender.tab) return { ok: true };
    await updateVisits(BL.dayKey(Date.now()), (list) => {
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].id === id) {
          if (list[i].title === title) return false;
          list[i].title = title;
          return true;
        }
      }
      return false;
    }, { incognito: !!sender.tab.incognito });
    return { ok: true };
  },

  /** Content script: a page (or an in-page URL change) was opened. */
  async pageview(msg, sender) {
    const url = cleanUrl(msg.url);
    const domain = siteKey(url);
    if (!domain || !sender.tab) return { ok: true };
    const { config, state } = await load();
    if (statusFor(config, state, url, Date.now()).blocked) return { ok: true };
    const opts = { incognito: !!sender.tab.incognito };
    if (!msg.reload) await updateHistory((h) => bumpSite(h, domain, 'visits', 1), opts);
    const entry = { id: String(msg.visitId || '').slice(0, 40), t: Date.now(), url, title: clip(msg.title, 200), domain, ms: 0 };
    if (msg.reload) entry.reload = true;
    await updateVisits(BL.dayKey(Date.now()), (list) => {
      list.push(entry);
    }, opts);
    return { ok: true };
  },

  /** History page: every recorded visit of one domain within the last `days` days. */
  async getVisits(msg) {
    const check = await exclusive(async () => {
      const { config, state } = await load();
      const res = await checkPassword(config, state, msg.password, Date.now(), 'history');
      await saveState(state);
      return res;
    });
    if (!check.ok) return check;
    const { config } = await load();
    const days = BL.clampInt(msg.days, 1, config.historyDays, config.historyDays);
    const keys = lastDayKeys(days, Date.now()).map((d) => VISITS_PREFIX + d);
    const data = await ext.storage.local.get(keys);
    const domain = String(msg.domain || '');
    const visits = [];
    // Keys are newest day first and each list is in recording order: walk backwards for newest-first.
    for (const k of keys) {
      const list = data[k] || [];
      for (let i = list.length - 1; i >= 0; i--) if (!domain || list[i].domain === domain) visits.push(list[i]);
    }
    return { ok: true, enabled: !!config.historyUrls, total: visits.length, visits: visits.slice(0, 3000) };
  },

  async getHistory(msg) {
    const check = await exclusive(async () => {
      const { config, state } = await load();
      const res = await checkPassword(config, state, msg.password, Date.now(), 'history');
      await saveState(state);
      return res;
    });
    if (!check.ok) return check;
    const { config } = await load();
    const history = await loadHistory();
    pruneHistory(history, config, Date.now());
    return {
      ok: true,
      days: history.days,
      events: history.events,
      settings: { historyEnabled: config.historyEnabled, historyDays: config.historyDays, historyIncognito: config.historyIncognito },
    };
  },

  async clearHistory(msg) {
    const check = await exclusive(async () => {
      const { config, state } = await load();
      const res = await checkPassword(config, state, msg.password, Date.now(), 'history');
      await saveState(state);
      return res;
    });
    if (!check.ok) return check;
    await historyExclusive(async () => {
      await ext.storage.local.set({ history: { days: {}, events: [] } });
      await pruneVisits(DEFAULT_CONFIG, true);
    });
    logEvent('history_cleared');
    return { ok: true };
  },
};

ext.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = msg && handlers[msg.type];
  if (!handler) return false;
  // Only our own pages and content scripts can talk to us.
  if (sender.id && sender.id !== ext.runtime.id) return false;
  Promise.resolve()
    .then(() => handler(msg, sender))
    .then(sendResponse, (err) => sendResponse({ ok: false, error: 'internal', detail: String(err) }));
  return true;
});

/* -------------------------------------------------------------------- events */

ext.webNavigation.onBeforeNavigate.addListener((d) => {
  if (d.frameId === 0) enforceTab(d.tabId, d.url);
});

ext.webNavigation.onCommitted.addListener((d) => {
  if (d.frameId === 0) enforceTab(d.tabId, d.url);
});

ext.tabs.onUpdated.addListener((tabId, info) => {
  if (info.url) enforceTab(tabId, info.url);
});

ext.alarms.onAlarm.addListener(() => {
  tick();
});

// In "split" incognito mode a second copy of this script serves private windows.
// Both share storage, so react to the other copy's changes (unlock, lock, settings).
ext.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !(changes.state || changes.config)) return;
  load().then(({ config, state }) => scheduleExpiries(state, config));
  enforceAll();
});

function boot() {
  ext.alarms.create(TICK_ALARM, { periodInMinutes: 1 });
  tick();
}

ext.runtime.onStartup.addListener(boot);

ext.runtime.onInstalled.addListener(async (details) => {
  boot();
  if (details.reason === 'install') {
    const { config } = await load();
    if (!isConfigured(config)) ext.runtime.openOptionsPage();
  }
});

// Service workers can be restarted at any time; make sure the periodic tick exists.
Promise.resolve(ext.alarms.get(TICK_ALARM)).then((a) => {
  if (!a) ext.alarms.create(TICK_ALARM, { periodInMinutes: 1 });
});
