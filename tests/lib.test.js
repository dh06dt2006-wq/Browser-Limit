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

/* ----------------------------------------------------------- schedules */
// 2026-12-07 is a Monday. Dates are local time.
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();
const WORK = [{ days: [1, 2, 3, 4, 5], start: '08:00', end: '17:00' }];
const NIGHT = [{ days: [0, 1, 2, 3, 4, 5, 6], start: '22:00', end: '06:00' }];

test('parseTime', () => {
  assert.equal(BL.parseTime('08:30'), 510);
  assert.equal(BL.parseTime('8:05'), 485);
  assert.equal(BL.parseTime('24:00'), null);
  assert.equal(BL.parseTime('abc'), null);
});

test('inSchedule: work hours', () => {
  assert.equal(BL.inSchedule(WORK, at(7, 8, 0)), true); // Mon 08:00
  assert.equal(BL.inSchedule(WORK, at(7, 16, 59)), true);
  assert.equal(BL.inSchedule(WORK, at(7, 17, 0)), false); // end is exclusive
  assert.equal(BL.inSchedule(WORK, at(7, 7, 59)), false);
  assert.equal(BL.inSchedule(WORK, at(6, 10)), false); // Sunday
  assert.equal(BL.inSchedule([], at(7, 10)), false);
});

test('inSchedule: overnight windows belong to their start day', () => {
  assert.equal(BL.inSchedule(NIGHT, at(7, 23)), true);
  assert.equal(BL.inSchedule(NIGHT, at(8, 3)), true);
  assert.equal(BL.inSchedule(NIGHT, at(8, 6)), false);
  assert.equal(BL.inSchedule(NIGHT, at(8, 12)), false);
  // Friday-only overnight still covers early Saturday.
  const fri = [{ days: [5], start: '22:00', end: '02:00' }];
  assert.equal(BL.inSchedule(fri, at(12, 1)), true); // Sat 01:00
  assert.equal(BL.inSchedule(fri, at(13, 1)), false); // Sun 01:00
});

test('nextScheduleStart / scheduleEnd / nextScheduleChange', () => {
  assert.equal(BL.nextScheduleStart(WORK, at(7, 18)), at(8, 8)); // Mon evening -> Tue 08:00
  assert.equal(BL.nextScheduleStart(WORK, at(11, 18)), at(14, 8)); // Fri evening -> next Mon
  assert.equal(BL.scheduleEnd(WORK, at(7, 10)), at(7, 17));
  assert.equal(BL.scheduleEnd(WORK, at(7, 18)), 0);
  assert.equal(BL.nextScheduleChange(WORK, at(7, 10)), at(7, 17));
  assert.equal(BL.nextScheduleChange(WORK, at(7, 18)), at(8, 8));
  // Back-to-back windows merge.
  const both = WORK.concat([{ days: [1, 2, 3, 4, 5], start: '17:00', end: '20:00' }]);
  assert.equal(BL.scheduleEnd(both, at(7, 10)), at(7, 20));
  assert.equal(BL.nextScheduleStart([], at(7, 10)), 0);
});

test('formatWhen', () => {
  assert.equal(BL.formatWhen(at(7, 17), at(7, 10)), '17:00');
  assert.equal(BL.formatWhen(at(8, 8), at(7, 18)), '08:00 ngày mai');
  assert.equal(BL.formatWhen(at(14, 8), at(11, 18)), '08:00 T2');
});

test('incognitoHelp per browser', () => {
  const chromeUA = 'Mozilla/5.0 ... Chrome/131.0 Safari/537.36';
  assert.equal(BL.incognitoHelp('abc', 'chrome-extension://abc/', chromeUA).url, 'chrome://extensions/?id=abc');
  assert.equal(BL.incognitoHelp('abc', 'chrome-extension://abc/', chromeUA + ' Edg/131.0').url, 'edge://extensions/?id=abc');
  assert.equal(BL.incognitoHelp('abc', 'chrome-extension://abc/', chromeUA + ' OPR/115.0').url, 'opera://extensions/?id=abc');
  const ff = BL.incognitoHelp('x', 'moz-extension://uuid/', 'Firefox/133.0');
  assert.equal(ff.browser, 'Firefox');
  assert.equal(ff.url, '');
  assert.equal(BL.incognitoHelp('x', 'safari-web-extension://uuid/', 'Safari').browser, 'Safari');
});

test('isManagementPage', () => {
  for (const u of ['chrome://extensions/', 'chrome://extensions/?id=abc', 'edge://extensions', 'brave://extensions',
    'opera://extensions', 'chrome://inspect/#extensions', 'about:addons', 'about:debugging#/runtime/this-firefox',
    'CHROME://EXTENSIONS']) {
    assert.equal(BL.isManagementPage(u), true, u);
  }
  for (const u of ['chrome://settings', 'https://chrome.google.com/extensions', 'about:blank', '', null]) {
    assert.equal(BL.isManagementPage(u), false, String(u));
  }
});

test('baseDomain', () => {
  assert.equal(BL.baseDomain('m.youtube.com'), 'youtube.com');
  assert.equal(BL.baseDomain('youtube.com'), 'youtube.com');
  assert.equal(BL.baseDomain('a.b.vnexpress.net'), 'vnexpress.net');
  assert.equal(BL.baseDomain('shop.abc.com.vn'), 'abc.com.vn');
  assert.equal(BL.baseDomain('news.bbc.co.uk'), 'bbc.co.uk');
  assert.equal(BL.baseDomain('www.tuoitre.vn'), 'tuoitre.vn');
  assert.equal(BL.baseDomain('127.0.0.1'), '127.0.0.1');
  assert.equal(BL.baseDomain('localhost'), 'localhost');
});
