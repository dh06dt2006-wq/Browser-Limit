const test = require('node:test');
const assert = require('node:assert/strict');
const BL = require('../extension/lib.js');

test('normalizeDomain', () => {
  assert.equal(BL.normalizeDomain('https://www.Facebook.com/abc?x=1'), 'facebook.com');
  assert.equal(BL.normalizeDomain('youtube.com'), 'youtube.com');
  assert.equal(BL.normalizeDomain('  m.youtube.com:443/watch '), 'm.youtube.com');
  assert.equal(BL.normalizeDomain('*.tiktok.com'), 'tiktok.com');
  assert.equal(BL.normalizeDomain('localhost'), 'localhost');
  assert.equal(BL.normalizeDomain('notadomain'), '');
  assert.equal(BL.normalizeDomain(''), '');
  assert.equal(BL.normalizeDomain('bad domain.com'), '');
});

test('hostFromUrl only accepts http(s)', () => {
  assert.equal(BL.hostFromUrl('https://M.Facebook.com/x'), 'm.facebook.com');
  assert.equal(BL.hostFromUrl('chrome://extensions'), '');
  assert.equal(BL.hostFromUrl('not a url'), '');
});

test('matchDomain covers subdomains, picks most specific', () => {
  const list = ['facebook.com', 'news.example.com', 'example.com'];
  assert.equal(BL.matchDomain('facebook.com', list), 'facebook.com');
  assert.equal(BL.matchDomain('m.facebook.com', list), 'facebook.com');
  assert.equal(BL.matchDomain('notfacebook.com', list), null);
  assert.equal(BL.matchDomain('a.news.example.com', list), 'news.example.com');
  assert.equal(BL.matchDomain('', list), null);
});

test('formatClock / formatMinutes', () => {
  assert.equal(BL.formatClock(754000), '12:34');
  assert.equal(BL.formatClock(3723000), '1:02:03');
  assert.equal(BL.formatClock(-5), '00:00');
  assert.equal(BL.formatMinutes(90), '1 giờ 30 phút');
  assert.equal(BL.formatMinutes(60), '1 giờ');
  assert.equal(BL.formatMinutes(5), '5 phút');
});

test('safeReturnUrl refuses other hosts', () => {
  assert.equal(BL.safeReturnUrl('https://m.facebook.com/x', 'facebook.com'), 'https://m.facebook.com/x');
  assert.equal(BL.safeReturnUrl('https://evil.com/', 'facebook.com'), 'https://facebook.com/');
  assert.equal(BL.safeReturnUrl('javascript:alert(1)', 'facebook.com'), 'https://facebook.com/');
});

test('hashPassword is deterministic per salt', async () => {
  const salt = BL.randomSalt();
  const a = await BL.hashPassword('secret', salt, 1000);
  const b = await BL.hashPassword('secret', salt, 1000);
  const c = await BL.hashPassword('Secret', salt, 1000);
  assert.ok(BL.safeEqual(a, b));
  assert.ok(!BL.safeEqual(a, c));
});
