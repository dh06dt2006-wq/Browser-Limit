/*
 * End-to-end run of every feature in a real Chromium-family browser
 * (Chrome, Edge, Chromium, Cốc Cốc, Brave...), using the packaged build.
 *
 *   npm run build
 *   BROWSER=edge BROWSER_PATH=/opt/microsoft/msedge/msedge npm run e2e -- <screenshot-dir>
 *
 * Env: BROWSER (label; 'edge' switches to edge:// pages), BROWSER_PATH (executable),
 *      EXT (extension dir, default dist/chromium), PORT (local test server).
 * Needs Playwright (npm i -D playwright). Sites *.test resolve to 127.0.0.1.
 * Set PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1 so Telegram calls are intercepted
 * (otherwise the Telegram checks would hit the real API).
 */
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const BL = require(path.join(__dirname, '..', '..', 'extension', 'lib.js'));

const EXT = path.resolve(process.env.EXT || path.join(__dirname, '..', '..', 'dist', 'chromium'));
const SHOTS = process.argv[2] || '.';
const BROWSER = process.env.BROWSER || 'chromium';
const EXE = process.env.BROWSER_PATH || undefined; // undefined = Playwright's own Chromium
const MGMT = BROWSER === 'edge' ? 'edge://extensions/' : 'chrome://extensions/';
const PORT = Number(process.env.PORT || 8150);
const PW = 'secret123';
const TG_TOKEN = '123456789:AAHfakeTokenFakeTokenFakeTokenFake1';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const code = (secret, off = 0) => BL.hotp(secret, BL.totpStep(Date.now()) + off, 6);
const site = (host, path = '/') => `http://${host}:${PORT}${path}`;

const results = [];
function check(name, ok, info = '') {
  results.push({ name, ok: !!ok, info: String(info || '') });
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (info ? '  — ' + String(info).slice(0, 140) : ''));
}
function section(t) {
  console.log('\n▶ ' + t);
}
async function waitUrl(p, re, ms = 6000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (re.test(p.url())) return true;
    await sleep(150);
  }
  return false;
}
async function step(name, fn) {
  try {
    await fn();
  } catch (e) {
    check(name + ' (lỗi khi chạy)', false, e.message.split('\n')[0]);
  }
}

(async () => {
  const srv = http
    .createServer((req, res) => {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      const host = (req.headers.host || '').split(':')[0];
      if (req.url.startsWith('/embed')) {
        return res.end(`<title>Blog</title><h1>Blog</h1><iframe src="${site('blocked.test', '/video')}" width="400" height="200"></iframe>`);
      }
      res.end(
        `<title>Trang ${host}${req.url}</title><h1 id="h">Hello ${host}${req.url}</h1>` +
          `<button id="spa" onclick="history.pushState({}, '', '/watch?v=' + Math.random().toString(36).slice(2,7)); document.title='Video ' + location.search">SPA</button>`
      );
    })
    .listen(PORT);

  const ctx = await chromium.launchPersistentContext('', {
    // Extensions need the full browser, not the headless shell.
    ...(EXE ? { executablePath: EXE } : { channel: 'chromium' }),
    headless: true,
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--host-resolver-rules=MAP *.test 127.0.0.1',
      '--no-first-run',
      `--remote-debugging-port=${PORT + 1000}`,
    ],
    viewport: { width: 900, height: 900 },
  });
  const version = ctx.browser() ? ctx.browser().version() : '';
  const errors = [];
  const watch = (p) => {
    p.on('pageerror', (e) => errors.push(p.url().split('?')[0] + ': ' + e.message));
    p.on('console', (m) => {
      if (m.type() === 'error' && /extension:\/\//.test(p.url())) errors.push(p.url().split('?')[0] + ': ' + m.text());
    });
  };
  ctx.on('page', watch);

  const telegram = [];
  await ctx.route('https://api.telegram.org/**', async (route) => {
    telegram.push(JSON.parse(route.request().postData() || '{}'));
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"result":{}}' });
  });

  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const id = sw.url().split('/')[2];
  const EXTURL = `chrome-extension://${id}/`;
  await sleep(800);
  const bg = (fn, arg) => sw.evaluate(fn, arg);

  console.log(`=== ${BROWSER} ${version} — extension ${id}`);

  const opt = await ctx.newPage();
  const msg = (m) => opt.evaluate((m) => chrome.runtime.sendMessage(m), m);
  const save = async (settings) => {
    const r = await msg({ type: 'saveSettings', password: PW, settings });
    if (!r || !r.ok) throw new Error('saveSettings ' + JSON.stringify(r));
    return r;
  };
  const base = { maxSessionMin: 60, presets: [1, 5, 15, 30] };

  /* ------------------------------------------------------------ manifest */
  section('Manifest');
  await step('manifest', async () => {
    const mp = await ctx.newPage();
    await mp.goto(MGMT);
    await sleep(800);
    const info = await mp.evaluate((id) => new Promise((r) => chrome.developerPrivate.getExtensionInfo(id, r)), id);
    const warns = (info.installWarnings || []).concat((info.manifestErrors || []).map((e) => e.message));
    check('Không có cảnh báo/lỗi manifest trên trang quản lý extension', warns.length === 0, warns.join(' | '));
    await mp.close();
  });

  /* ------------------------------------------------------------ setup */
  section('Cài đặt ban đầu');
  await step('setup', async () => {
    await opt.goto(EXTURL + 'options.html');
    check('Lần đầu mở: hiện form đặt mật khẩu', await opt.isVisible('#setupForm'));
    await opt.fill('#setupPw', 'short');
    await opt.fill('#setupPw2', 'short');
    await opt.click('#setupForm button[type=submit]');
    await sleep(300);
    check('Từ chối mật khẩu < 8 ký tự', !(await opt.isVisible('#settings')));
    await opt.fill('#setupPw', PW);
    await opt.fill('#setupPw2', PW);
    await opt.click('#setupForm button[type=submit]');
    await opt.waitForSelector('#settings:not(.hidden)');
    await opt.fill('#newDomain', 'blocked.test');
    await opt.click('#addForm button');
    await opt.click('#save');
    await opt.waitForFunction(() => document.getElementById('saveMsg').textContent.includes('Đã lưu'));
    check('Đặt mật khẩu + thêm trang chặn qua giao diện', true);
    await opt.screenshot({ path: `${SHOTS}/${BROWSER}-options.png` });
  });

  /* ------------------------------------------------------------ block / unlock */
  let p = await ctx.newPage();
  await p.bringToFront();
  // Leave the previous lock screen first, so a check can't pass on a stale page.
  const visit = async (url) => {
    await p.goto('about:blank');
    return p.goto(url);
  };
  section('Chặn và mở khoá');
  await step('block', async () => {
    await visit(site('blocked.test', '/a')).catch(() => {});
    check('Vào trang bị chặn → màn hình khoá', await waitUrl(p, /blocked\.html\?domain=blocked\.test/));
    await visit(site('www.blocked.test', '/b')).catch(() => {});
    check('Tên miền con cũng bị chặn', await waitUrl(p, /blocked\.html\?domain=blocked\.test/));
    await visit(site('free.test', '/')).catch(() => {});
    await sleep(500);
    check('Trang không có trong danh sách: vào bình thường', /free\.test/.test(p.url()));
    await visit(site('blocked.test', '/a')).catch(() => {});
    await waitUrl(p, /blocked\.html\?domain=blocked\.test/);
    await p.waitForSelector('#form:not(.hidden)');
    await p.screenshot({ path: `${SHOTS}/${BROWSER}-blocked.png` });
    await p.fill('#password', 'wrongpass');
    await p.click('#unlockBtn');
    await p.waitForFunction(() => document.getElementById('error').textContent);
    check('Sai mật khẩu → báo lỗi + số lần còn lại', /Còn 4 lần/.test(await p.textContent('#error')), await p.textContent('#error'));
    await p.fill('#password', PW);
    await p.click('#presets button:first-child');
    await p.click('#unlockBtn');
    check('Đúng mật khẩu → mở đúng URL ban đầu', await waitUrl(p, /blocked\.test:\d+\/a$/));
    await sleep(800);
    check('Hiện đồng hồ đếm ngược trên trang', (await p.$('browser-limit-timer')) !== null);
  });

  await step('manual lock', async () => {
    const pop = await ctx.newPage();
    await pop.goto(EXTURL + 'popup.html');
    await pop.waitForSelector('#unlocks button', { timeout: 5000 }).catch(() => {});
    check('Popup hiện danh sách trang đang mở khoá', /blocked\.test/.test(await pop.textContent('#unlocks')));
    await pop.screenshot({ path: `${SHOTS}/${BROWSER}-popup.png` });
    await pop.click('#unlocks button');
    await pop.close();
    check('Bấm "Khoá" trong popup → tab tự khoá lại', await waitUrl(p, /blocked\.html/));
  });

  await step('auto lock', async () => {
    await p.waitForSelector('#form:not(.hidden)');
    await p.fill('#password', PW);
    await p.click('#unlockBtn');
    await waitUrl(p, /blocked\.test:\d+\/a$/);
    await sleep(500);
    // Fast-forward: the unlock now ends in 2 s.
    await bg(() => mutateForTest((s) => { for (const d in s.unlocks) s.unlocks[d].expiresAt = Date.now() + 2000; }));
    check('Hết giờ → tự khoá (không cần tải lại trang)', await waitUrl(p, /blocked\.html/, 8000));
  });

  /* ------------------------------------------------------------ schedule */
  section('Lịch chặn theo giờ');
  await step('schedule', async () => {
    const now = new Date();
    const hm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    const inWin = { days: [0, 1, 2, 3, 4, 5, 6], start: hm(new Date(+now - 3600000)), end: hm(new Date(+now + 3600000)) };
    const outWin = { days: [0, 1, 2, 3, 4, 5, 6], start: hm(new Date(+now + 3 * 3600000)), end: hm(new Date(+now + 4 * 3600000)) };
    await save(Object.assign({}, base, { sites: [{ domain: 'blocked.test' }, { domain: 'sched.test', mode: 'schedule' }], schedules: [inWin] }));
    await visit(site('sched.test')).catch(() => {});
    check('Trong khung giờ chặn → bị chặn', await waitUrl(p, /blocked\.html\?domain=sched\.test/));
    await p.waitForFunction(() => document.getElementById('scheduleNote').textContent, null, { timeout: 5000 }).catch(() => {});
    check('Màn hình khoá ghi giờ hết chặn', /Chặn theo lịch đến/.test(await p.textContent('#scheduleNote')), await p.textContent('#scheduleNote'));
    await save(Object.assign({}, base, { sites: [{ domain: 'blocked.test' }, { domain: 'sched.test', mode: 'schedule' }], schedules: [outWin] }));
    check('Ngoài khung giờ → màn hình khoá tự mở lại trang', await waitUrl(p, /sched\.test/, 6000));
  });

  /* ------------------------------------------------------------ daily limit */
  section('Giới hạn mỗi ngày');
  await step('limit', async () => {
    await save(Object.assign({}, base, { sites: [{ domain: 'blocked.test' }, { domain: 'limit.test', dailyLimitMin: 2 }] }));
    await visit(site('limit.test')).catch(() => {});
    await waitUrl(p, /blocked\.html\?domain=limit\.test/);
    await p.waitForSelector('#form:not(.hidden)');
    check('Hiện quota còn lại', /Giới hạn 2 phút\/ngày/.test(await p.textContent('#quota')), await p.textContent('#quota'));
    check('Thời gian mở bị giới hạn theo quota', /tối đa 2 phút/.test(await p.textContent('#maxHint')));
    await bg(() => mutateForTest((s) => { s.usage.used['limit.test'] = 2 * 60000; }));
    await p.reload();
    await p.waitForSelector('#limitReached:not(.hidden)', { timeout: 5000 }).catch(() => {});
    check('Dùng hết quota → không mở được nữa hôm nay', await p.isVisible('#limitReached'));
  });

  /* ------------------------------------------------------------ allowlist */
  section('Chế độ chỉ cho phép (allowlist)');
  await step('allowlist', async () => {
    await save(Object.assign({}, base, { sites: [{ domain: 'blocked.test' }], allowlistEnabled: true, allowlistMode: 'always', allowed: ['ok.test'] }));
    await visit(site('ok.test')).catch(() => {});
    await sleep(600);
    check('Trang trong danh sách cho phép: vào được', /ok\.test/.test(p.url()));
    await visit(site('other.test', '/x')).catch(() => {});
    check('Trang ngoài danh sách: bị chặn', await waitUrl(p, /blocked\.html\?domain=other\.test/));
    await p.waitForSelector('#form:not(.hidden)');
    check('Màn hình khoá giải thích chế độ chỉ cho phép', /Chỉ cho phép/.test(await p.textContent('#scheduleNote')));
    await p.click('#allowSummary');
    await p.fill('#password', PW);
    await p.click('#allowBtn');
    check('"Thêm vào danh sách cho phép" từ màn hình khoá', await waitUrl(p, /other\.test:\d+\/x$/));
    const st = await msg({ type: 'verify', password: PW });
    check('…và trang đã nằm trong danh sách', st.settings.allowed.includes('other.test'), st.settings.allowed.join(','));
    await save(Object.assign({}, base, { sites: [{ domain: 'blocked.test' }], allowlistEnabled: false, allowed: [] }));
  });

  /* ------------------------------------------------------------ guard */
  section('Chốt chặn trang quản lý extension');
  await step('guard', async () => {
    const g = await ctx.newPage();
    await g.goto(MGMT).catch(() => {});
    check(`Mở ${MGMT} → trang yêu cầu mật khẩu`, await waitUrl(g, /guard\.html/));
    await g.fill('#password', 'wrongpass');
    await g.click('#btn');
    await g.waitForFunction(() => document.getElementById('error').textContent);
    await g.fill('#password', PW);
    await g.click('#btn');
    check('Đúng mật khẩu → vào được trang quản lý', await waitUrl(g, new RegExp('^' + MGMT.replace(/[/.]/g, '\\$&'))));
    await msg({ type: 'adminLock' });
    check('Khoá lại → trang quản lý bị chặn lại', await waitUrl(g, /guard\.html/));
    await g.close();
  });

  /* ------------------------------------------------------------ history */
  section('Lịch sử sử dụng + URL');
  await step('history', async () => {
    await visit(site('read.test', '/home')).catch(() => {});
    await p.bringToFront();
    await sleep(16500); // one heartbeat
    await p.click('#spa');
    await sleep(2000);
    await visit(site('read.test', '/article?id=7')).catch(() => {});
    await sleep(1500);
    const hp = await ctx.newPage();
    await hp.goto(EXTURL + 'history.html');
    await hp.fill('#loginPw', PW);
    await hp.click('#loginForm button');
    await hp.waitForSelector('#content:not(.hidden)');
    await hp.click('#ranges button:nth-child(1)');
    const domains = await hp.$$eval('#sites button.link', (b) => b.map((x) => x.textContent));
    check('Bảng các trang đã dùng', domains.includes('read.test'), domains.join(', '));
    check('Có tổng thời gian', !/^0 phút$/.test(await hp.textContent('#tTime')), await hp.textContent('#tTime'));
    await hp.click('#sites button.link >> text=read.test');
    await hp.waitForFunction(() => document.querySelectorAll('#dRows tr').length >= 3);
    const rows = await hp.$$eval('#dRows tr', (t) => t.map((r) => r.innerText.replace(/\s+/g, ' ')));
    check('Bấm tên miền → thấy từng URL (kể cả URL đổi kiểu SPA)', rows.some((r) => /watch\?v=/.test(r)) && rows.some((r) => /article\?id=7/.test(r)), rows.length + ' URL');
    const evs = await hp.$$eval('#events tr', (t) => t.map((r) => r.children[1].textContent));
    check('Nhật ký sự kiện (mở khoá, sai mật khẩu…)', evs.includes('Mở khoá') && evs.some((e) => /Sai mật khẩu/.test(e)), evs.slice(0, 6).join(' | '));
    const [dl] = await Promise.all([hp.waitForEvent('download'), hp.click('#exportUsage')]);
    const csv = fs.readFileSync(await dl.path(), 'utf8');
    check('Xuất CSV', /read\.test/.test(csv), dl.suggestedFilename());
    await hp.screenshot({ path: `${SHOTS}/${BROWSER}-history.png`, fullPage: true });
    await hp.close();
  });

  /* ------------------------------------------------------------ telegram */
  section('Báo cáo Telegram');
  await step('telegram', async () => {
    await opt.reload();
    await opt.fill('#loginPw', PW);
    await opt.click('#loginForm button');
    await opt.waitForSelector('#settings:not(.hidden)');
    await opt.fill('#telegramToken', TG_TOKEN);
    await opt.fill('#telegramChatId', '987654321');
    await opt.fill('#deviceName', 'Máy ' + BROWSER);
    await opt.click('#telegramTest');
    await opt.waitForFunction(() => !/Đang gửi/.test(document.getElementById('telegramMsg').textContent));
    check('Nút "Gửi thử"', /Đã gửi/.test(await opt.textContent('#telegramMsg')) && telegram.some((m) => /Kết nối Telegram thành công/.test(m.text)), await opt.textContent('#telegramMsg'));
    await opt.check('#telegramEnabled');
    await opt.click('#save');
    await opt.waitForFunction(() => document.getElementById('saveMsg').textContent.includes('Đã lưu'));
    const n = telegram.length;
    await msg({ type: 'unlock', domain: 'blocked.test', password: PW, minutes: 1 });
    await sleep(1500);
    check('Cảnh báo tức thì khi mở khoá', telegram.slice(n).some((m) => /Mở khoá/.test(m.text) && /blocked\.test/.test(m.text)));
    // Daily report: pretend yesterday's went out and the report time has passed.
    const y = BL.dayKey(BL.startOfDay(Date.now()) - 43200000);
    await save(Object.assign({}, base, { sites: [{ domain: 'blocked.test' }], telegramEnabled: true, telegramChatId: '987654321', reportTime: '00:00', deviceName: 'Máy ' + BROWSER }));
    await bg((y) => secureSet({ telegram: { lastReportDay: y, retryAt: 0 } }), y);
    const m = telegram.length;
    await bg(() => tick());
    await sleep(2000);
    const rep = telegram.slice(m).find((x) => /báo cáo/.test(x.text));
    check('Báo cáo hằng ngày gửi đúng giờ', !!rep, rep ? rep.text.split('\n').slice(0, 4).join(' / ') : 'không gửi');
    check('Báo cáo có trang đã dùng', rep && /read\.test/.test(rep.text));
  });

  /* ------------------------------------------------------------ 2FA */
  section('Xác thực 2 lớp (Google Authenticator)');
  let secret = '';
  await step('2fa', async () => {
    await opt.click('#totpStart');
    await opt.waitForSelector('#totpSetup:not(.hidden)');
    secret = (await opt.textContent('#totpSecret')).replace(/\s/g, '');
    const qrPainted = await opt.$eval('#totpQr', (c) => c.width > 50 && c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data.length === 4);
    check('Hiện mã QR + khoá thủ công', qrPainted && secret.length === 32);
    await opt.fill('#totpConfirmCode', await code(secret));
    await opt.click('#totpConfirmForm button[type=submit]');
    await opt.waitForSelector('#totpCodes:not(.hidden)');
    const backups = await opt.$$eval('#totpCodeList span', (s) => s.map((x) => x.textContent));
    check('Bật 2 lớp → 8 mã dự phòng', backups.length === 8);
    await opt.click('#totpCodesDone');

    await visit(site('blocked.test', '/c')).catch(() => {});
    await bg(() => mutateForTest((s) => { s.unlocks = {}; }));
    await visit(site('blocked.test', '/c')).catch(() => {});
    await waitUrl(p, /blocked\.html\?domain=blocked\.test/);
    await p.waitForSelector('#form:not(.hidden)');
    check('Màn hình khoá hiện ô nhập mã', await p.isVisible('#code'));
    await p.fill('#password', PW);
    await p.click('#unlockBtn');
    await p.waitForFunction(() => document.getElementById('error').textContent);
    check('Chỉ mật khẩu → đòi mã', /Nhập mã 6 số/.test(await p.textContent('#error')));
    await p.fill('#code', await code(secret, 1));
    await p.click('#unlockBtn');
    check('Mật khẩu + mã đúng → mở khoá', await waitUrl(p, /blocked\.test:\d+\/c$/));

    await opt.click('#logout');
    await opt.fill('#loginPw', PW);
    await opt.fill('#loginCode', backups[0]);
    await opt.click('#loginForm button');
    await opt.waitForSelector('#settings:not(.hidden)');
    check('Đăng nhập Cài đặt bằng mã dự phòng', true);
  });

  /* ------------------------------------------------------------ security */
  section('Bảo mật (tấn công thử)');
  await step('security', async () => {
    await bg(() => mutateForTest((s) => { s.unlocks = {}; }));
    await visit(site('blocked.test', '/z')).catch(() => {});
    await waitUrl(p, /blocked\.html\?domain=blocked\.test/);
    await p.waitForSelector('#form:not(.hidden)');
    await p.evaluate(async () => {
      const { config } = await chrome.storage.local.get('config');
      delete config.passwordHash;
      config.sites = [];
      await chrome.storage.local.set({ config });
    });
    await sleep(500);
    await visit(site('blocked.test', '/z')).catch(() => {});
    check('DevTools: xoá mật khẩu/danh sách → tự khôi phục, vẫn chặn', await waitUrl(p, /blocked\.html\?domain=blocked\.test/));
    await p.waitForSelector('#form:not(.hidden)');
    const urlsSeen = [];
    p.on('framenavigated', (f) => f === p.mainFrame() && urlsSeen.push(f.url()));
    await p.evaluate(() => chrome.storage.local.clear());
    await sleep(1500);
    check('…trang khoá không bị "lộ" trang thật trong lúc khôi phục', !urlsSeen.some((u) => /blocked\.test:\d+/.test(u)), urlsSeen.join(' , '));
    await sleep(500);
    await visit(site('blocked.test', '/z')).catch(() => {});
    check('DevTools: storage.local.clear() → tự khôi phục, vẫn chặn', await waitUrl(p, /blocked\.html\?domain=blocked\.test/));

    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    const contexts = [];
    cdp.on('Runtime.executionContextCreated', (e) => contexts.push(e.context));
    await cdp.send('Runtime.enable');
    await page.goto(site('free.test'));
    await sleep(800);
    const cs = contexts.find((c) => c.auxData && c.auxData.type === 'isolated' && c.origin.includes(id));
    if (cs) {
      const r = await cdp.send('Runtime.evaluate', {
        contextId: cs.id, awaitPromise: true, returnByValue: true,
        expression: `(async () => { try { await chrome.storage.local.get(null); return 'readable'; } catch (e) { return 'denied'; } })()`,
      });
      check('Content script không đọc được storage', r.result.value === 'denied', r.result.value);
      const r2 = await cdp.send('Runtime.evaluate', {
        contextId: cs.id, awaitPromise: true, returnByValue: true,
        expression: `chrome.runtime.sendMessage({ type: 'unlock', domain: 'blocked.test', password: 'x', minutes: 60 }).then(r => r.error)`,
      });
      check('Content script không gọi được lệnh mở khoá', r2.result.value === 'forbidden', r2.result.value);
    } else check('Tìm context content script', false);
    await page.goto(site('blog.test', '/embed'));
    await sleep(1500);
    const fr = page.frames().find((f) => f.url().includes('blocked.test'));
    const txt = fr ? await fr.evaluate(() => document.body && document.body.innerText) : '';
    check('Trang bị chặn nhúng trong iframe cũng bị chặn', /bị chặn/.test(txt), txt.trim());
    await page.close();
  });

  /* ------------------------------------------------------------ incognito */
  section('Chế độ ẩn danh / InPrivate');
  await step('incognito', async () => {
    await bg(() => mutateForTest((st) => { st.unlocks = {}; st.adminUntil = Date.now() + 60000; }));
    const mp = await ctx.newPage();
    await mp.goto(MGMT);
    await sleep(800);
    // Like a real "Load unpacked" user: developer mode is on.
    await mp.evaluate(() => new Promise((r) => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, r)));
    await mp.evaluate((id) => new Promise((r) => chrome.developerPrivate.updateExtensionConfiguration({ extensionId: id, incognitoAccess: true }, r)), id);
    await mp.close();
    // Changing incognito access reloads the extension (its open pages close).
    await sleep(3000);
    const ctl = await ctx.newPage();
    for (let i = 0; i < 10; i++) {
      try {
        await ctl.goto(EXTURL + 'popup.html');
        break;
      } catch (e) {
        await sleep(1000);
      }
    }
    check('Đã được phép chạy ẩn danh', await ctl.evaluate(() => chrome.extension.isAllowedIncognitoAccess()));
    await ctl.evaluate((u) => chrome.windows.create({ incognito: true, url: u }), site('blocked.test', '/private'));
    let target = null;
    for (let i = 0; i < 30 && !target; i++) {
      await sleep(300);
      const list = await (await fetch(`http://127.0.0.1:${PORT + 1000}/json/list`)).json();
      target = list.find((t) => t.type === 'page' && /blocked\.html/.test(t.url) && /private/.test(decodeURIComponent(t.url)));
    }
    check('Cửa sổ ẩn danh: trang bị chặn → màn hình khoá', !!target, target ? target.url.slice(0, 80) : 'không thấy');
    if (target) {
      const ws = new WebSocket(target.webSocketDebuggerUrl);
      await new Promise((r) => (ws.onopen = r));
      const res = await new Promise((r) => {
        ws.onmessage = (m) => r(JSON.parse(m.data));
        ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: "new Promise(r => setTimeout(() => r(!document.getElementById('form').classList.contains('hidden')), 800))", awaitPromise: true, returnByValue: true } }));
      });
      ws.close();
      check('Màn hình khoá hiển thị được trong tab ẩn danh', res.result && res.result.result && res.result.result.value === true);
    }
    await ctl.close();
  });

  /* ------------------------------------------------------------ lockout (last: it locks input) */
  section('Khoá nhập khi sai nhiều lần');
  await step('lockout', async () => {
    p = await ctx.newPage();
    await visit(site('blocked.test', '/q')).catch(() => {});
    await waitUrl(p, /blocked\.html\?domain=blocked\.test/);
    for (let i = 0; i < 5; i++) {
      await p.waitForSelector('#form:not(.hidden)', { timeout: 3000 }).catch(() => {});
      if (!(await p.isVisible('#form'))) break;
      await p.fill('#password', 'wrong' + i + 'xxx');
      await p.fill('#code', '000000');
      await p.click('#unlockBtn');
      await sleep(400);
    }
    check('Sai 5 lần → khoá nhập, có đồng hồ đếm', await p.isVisible('#lockedOut'), await p.textContent('#lockoutClock'));
  });

  section('Lỗi JavaScript trên các trang của extension');
  check('Không có lỗi JS / console error', errors.length === 0, errors.slice(0, 5).join(' || '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n=== ${BROWSER}: ${results.length - failed.length}/${results.length} đạt`);
  fs.writeFileSync(`${SHOTS}/${BROWSER}-results.json`, JSON.stringify({ browser: BROWSER, version, results }, null, 1));
  await ctx.close();
  srv.close();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
