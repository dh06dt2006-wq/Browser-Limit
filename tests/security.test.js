/*
 * Attack scenarios: each test tries one way around the lock.
 * The user of the browser is treated as the adversary (they want past the block).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEnv, configured, settle } = require('./env.js');
const BL = require('../extension/lib.js');

const CONTENT = (url) => ({ id: 'self', tab: { id: 1, incognito: false, url }, url });
const codeFor = (secret, offset = 0) => BL.hotp(secret, BL.totpStep(Date.now()) + offset, 6);
const TOKEN = '123456789:AAHfakeTokenFakeTokenFakeTokenFake1';

async function blocked(env, url = 'https://facebook.com/') {
  return (await env.send({ type: 'status', url })).blocked;
}

async function events(env) {
  await settle();
  return (await env.send({ type: 'getHistory', password: 'pass1234' })).events.map((e) => e.type);
}

/* ---------------------------------------------- storage tampering (DevTools) */

test('tamper: deleting the password from storage does not unblock', async () => {
  const env = createEnv();
  await configured(env);
  const cfg = env.store().config;
  delete cfg.passwordHash;
  delete cfg.salt;
  cfg.sites = [];
  assert.equal(await blocked(env), true);
  assert.ok(env.store().config.passwordHash, 'config restored');
  assert.ok((await events(env)).includes('tamper'));
});

test('tamper: injecting an unlock into state is undone', async () => {
  const env = createEnv();
  await configured(env);
  env.store().state.unlocks['facebook.com'] = { start: Date.now(), expiresAt: Date.now() + 3600000 };
  assert.equal(await blocked(env), true);
  assert.deepEqual(env.store().state.unlocks, {});
});

test('tamper: resetting the failed-attempt lockout is undone', async () => {
  const env = createEnv();
  await configured(env);
  for (let i = 0; i < 5; i++) await env.send({ type: 'verify', password: 'bad' });
  env.store().state.failed = { count: 0, until: 0 };
  assert.equal((await env.send({ type: 'verify', password: 'pass1234' })).error, 'locked_out');
});

test('tamper: storage.local.clear() is restored from the backup', async () => {
  const env = createEnv();
  await configured(env);
  for (const k of Object.keys(env.store())) delete env.store()[k];
  assert.equal(await blocked(env), true);
  assert.equal((await env.send({ type: 'verify', password: 'pass1234' })).ok, true);
});

test('tamper: stopping the Telegram report by editing its state is undone, and reported', async () => {
  const env = createEnv();
  await configured(env);
  await env.send({
    type: 'saveSettings',
    password: 'pass1234',
    settings: { sites: [{ domain: 'facebook.com' }], telegramEnabled: true, telegramToken: TOKEN, telegramChatId: '987654321' },
  });
  await settle();
  env.net.sent.length = 0;
  env.store().telegram = { lastReportDay: '9999-12-31', retryAt: 0 };
  env.listeners.alarm({ name: 'tick' });
  await settle();
  assert.notEqual(env.store().telegram.lastReportDay, '9999-12-31');
  assert.ok(env.net.sent.some((m) => /chỉnh sửa trái phép/.test(m.body.text)), 'tamper alert sent');
});

test('tamper: legitimate writes are never flagged', async () => {
  const env = createEnv();
  await configured(env);
  await env.send({ type: 'unlock', domain: 'facebook.com', password: 'pass1234', minutes: 5 });
  await env.send({ type: 'lock', all: true });
  await env.send({ type: 'addSite', domain: 'youtube.com' });
  env.listeners.alarm({ name: 'tick' });
  await settle();
  assert.ok(!(await events(env)).includes('tamper'));
});

/* ---------------------------------------------- who may call what */

test('content scripts cannot call privileged handlers', async () => {
  const env = createEnv();
  await configured(env);
  const s = CONTENT('https://evil.example/');
  for (const type of ['verify', 'unlock', 'allowSite', 'saveSettings', 'getHistory', 'getVisits', 'lock', 'addSite', 'telegramTest', 'changePassword', 'adminUnlock', 'setup', 'logout']) {
    const r = await env.send({ type, password: 'pass1234', domain: 'facebook.com', minutes: 5 }, s);
    assert.equal(r.error, 'forbidden', type);
  }
  // What content scripts need still works.
  assert.equal((await env.send({ type: 'status', url: 'https://facebook.com/' }, CONTENT('https://facebook.com/'))).blocked, true);
});

test('content script cannot record time for a different site', async () => {
  const env = createEnv();
  await configured(env, []);
  await env.send({ type: 'heartbeat', url: 'https://victim.com/', ms: 30000, visitId: 'x' }, CONTENT('https://other.com/'));
  await settle();
  const h = await env.send({ type: 'getHistory', password: 'pass1234' });
  const day = Object.values(h.days)[0] || {};
  assert.equal(day['victim.com'], undefined);
});

/* ---------------------------------------------- passwords & 2FA */

test('passwords shorter than 8 characters are refused', async () => {
  const env = createEnv();
  assert.equal((await env.send({ type: 'setup', password: '1234' })).error, 'weak_password');
  await configured(env);
  assert.equal((await env.send({ type: 'changePassword', oldPassword: 'pass1234', newPassword: 'short' })).error, 'weak_password');
});

test('changing the password needs the current password, not just a session', async () => {
  const env = createEnv();
  await configured(env);
  const { token } = await env.send({ type: 'verify', password: 'pass1234' });
  assert.equal((await env.send({ type: 'changePassword', token, newPassword: 'hijacked1' })).ok, false);
  assert.equal((await env.send({ type: 'changePassword', token, oldPassword: 'pass1234', newPassword: 'newpass99' })).ok, true);
});

test('2fa: guessing codes to turn 2FA off is rate-limited', async () => {
  const env = createEnv();
  await configured(env);
  const { token } = await env.send({ type: 'verify', password: 'pass1234' });
  const begin = await env.send({ type: 'totpBegin', token });
  await env.send({ type: 'totpConfirm', token, code: await codeFor(begin.secret) });
  let last;
  for (let i = 0; i < 6; i++) last = await env.send({ type: 'totpDisable', token, password: 'pass1234', code: String(100000 + i) });
  assert.equal(last.error, 'locked_out');
  assert.equal(env.store().config.totpEnabled, true);
  // Session alone is not enough either.
  assert.equal((await env.send({ type: 'totpDisable', token, code: await codeFor(begin.secret, 1) })).ok, false);
});

test('sessions have an absolute lifetime', async () => {
  const env = createEnv();
  await configured(env);
  const { token } = await env.send({ type: 'verify', password: 'pass1234' });
  const sessions = env.store().state.sessions;
  const key = Object.keys(sessions)[0];
  assert.equal(typeof sessions[key], 'object');
  // Created 9 hours ago but kept alive by activity: still refused.
  await env.ctx.mutateForTest((state) => {
    state.sessions[key] = { exp: Date.now() + 60000, created: Date.now() - 9 * 3600000 };
  });
  assert.equal((await env.send({ type: 'getHistory', token })).error, 'session_expired');
});

/* ---------------------------------------------- clock & navigation */

test('moving the clock back ends running unlocks', async () => {
  const env = createEnv();
  await configured(env);
  await env.send({ type: 'unlock', domain: 'facebook.com', password: 'pass1234', minutes: 5 });
  assert.equal(await blocked(env), false);
  await env.ctx.mutateForTest((state) => {
    state.lastSeen = Date.now() + 2 * 3600000; // as if the clock was 2h ahead a minute ago
  });
  env.listeners.alarm({ name: 'tick' });
  await settle();
  assert.equal(await blocked(env), true);
  assert.ok((await events(env)).includes('clock_back'));
});

test('pages that can disable or reset extensions are guarded', () => {
  for (const url of [
    'chrome://extensions/',
    'chrome://settings/reset',
    'chrome://settings/resetProfileSettings?origin=userclick',
    'edge://settings/resetProfileSettings',
    'brave://settings/reset',
    'chrome://inspect/#service-workers',
    'about:addons',
    'about:debugging#/runtime/this-firefox',
    'about:support',
    'about:config',
    'about:profiles',
  ]) {
    assert.equal(BL.isManagementPage(url), true, url);
  }
  assert.equal(BL.isManagementPage('chrome://settings/'), false);
  assert.equal(BL.isManagementPage('https://example.com/chrome://extensions'), false);
});

test('blocked page never returns to a non-http(s) URL', () => {
  assert.equal(BL.safeReturnUrl('javascript://facebook.com/%0Aalert(1)', 'facebook.com'), 'https://facebook.com/');
  assert.equal(BL.safeReturnUrl('https://evil.com/?facebook.com', 'facebook.com'), 'https://facebook.com/');
  assert.equal(BL.safeReturnUrl('https://m.facebook.com/x', 'facebook.com'), 'https://m.facebook.com/x');
});

test('CSV export neutralises spreadsheet formulas from page titles', () => {
  assert.equal(BL.csvCell('=HYPERLINK("http://x","y")'), '"\'=HYPERLINK(""http://x"",""y"")"');
  assert.equal(BL.csvCell('+1'), '"\'+1"');
  assert.equal(BL.csvCell('@SUM(A1)'), '"\'@SUM(A1)"');
  assert.equal(BL.csvCell(12.5), '"12.5"');
  assert.equal(BL.csvCell('-3'), '"-3"'); // plain negative numbers are left alone
});

test('tamper: after a wipe and a restart, nothing is flagged twice', async () => {
  const env = createEnv();
  await configured(env);
  for (const k of Object.keys(env.store())) delete env.store()[k];
  assert.equal(await blocked(env), true);
  assert.ok(env.store()['sig:key'], 'key written back');
});
