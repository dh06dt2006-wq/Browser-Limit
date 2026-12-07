'use strict';
(function () {
  const ext = globalThis.browser || globalThis.chrome;
  const $ = (id) => document.getElementById(id);
  let data = null;
  let tabHost = '';
  let tabUrl = '';

  function fmtMin(ms) {
    const m = Math.round(ms / 60000);
    if (m < 1) return '< 1 phút';
    return m >= 60 ? Math.floor(m / 60) + ' giờ ' + (m % 60) + ' ph' : m + ' phút';
  }

  function renderToday() {
    const t = data.today;
    $('today').classList.toggle('hidden', !t || !data.configured);
    if (!t) return;
    $('todayTotal').textContent = fmtMin(t.totalMs);
    const box = $('todayTop');
    box.textContent = '';
    for (const x of t.top) {
      const row = document.createElement('div');
      row.className = 'item';
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = x.domain;
      const v = document.createElement('span');
      v.className = 'muted mono';
      v.textContent = fmtMin(x.ms);
      row.append(name, v);
      box.appendChild(row);
    }
    if (!t.top.length) {
      const p = document.createElement('div');
      p.className = 'muted';
      p.textContent = 'Chưa có dữ liệu.';
      box.appendChild(p);
    }
  }

  function renderAdmin() {
    const left = (data.adminUntil || 0) - Date.now();
    $('admin').classList.toggle('hidden', left <= 0);
    if (left > 0) $('adminLeft').textContent = 'còn ' + BL.formatClock(left);
  }

  function renderUnlocks() {
    const box = $('unlocks');
    box.textContent = '';
    const now = Date.now();
    const active = data.unlocks.filter((u) => u.expiresAt > now);
    $('noUnlocks').classList.toggle('hidden', active.length > 0);
    $('lockAll').classList.toggle('hidden', active.length < 2);
    for (const u of active) {
      const row = document.createElement('div');
      row.className = 'item';
      const left = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'name';
      name.textContent = u.domain;
      const time = document.createElement('div');
      time.className = 'muted mono';
      time.textContent = 'còn ' + BL.formatClock(u.expiresAt - now);
      left.append(name, time);
      const btn = document.createElement('button');
      btn.className = 'danger small';
      btn.textContent = 'Khoá';
      btn.addEventListener('click', async () => {
        await ext.runtime.sendMessage({ type: 'lock', domain: u.domain });
        load();
      });
      row.append(left, btn);
      box.appendChild(row);
    }
  }

  function renderCurrent() {
    const cur = data.current;
    if (!cur || !data.configured) {
      $('current').classList.add('hidden');
      return;
    }
    $('current').classList.remove('hidden');
    $('curHost').textContent = cur.host;
    const rule = cur.rule;
    const unlock = rule && data.unlocks.find((u) => u.domain === rule.domain);
    const when = rule && rule.until ? BL.formatWhen(rule.until, Date.now()) : '';
    let text;
    let canBlock = false;
    if (unlock) {
      text = 'Đang mở khoá (' + rule.domain + ').';
    } else if (!rule) {
      text = cur.allowed && data.allowlist ? 'Được phép (nằm trong danh sách cho phép).' : 'Không bị chặn.';
      canBlock = true;
    } else if (rule.via === 'allowlist') {
      text = rule.restricted
        ? 'Bị chặn vì không có trong danh sách cho phép' + (when ? ' (đến ' + when + ')' : '') + '.'
        : 'Đang được dùng tự do; chế độ “Chỉ cho phép” bắt đầu lúc ' + when + '.';
      canBlock = !rule.restricted;
    } else if (!rule.until) {
      text = 'Đang bị chặn (' + rule.domain + ').';
    } else if (rule.restricted) {
      text = 'Đang trong giờ chặn đến ' + when + '.';
    } else {
      text = 'Theo lịch: đang được dùng tự do, chặn lúc ' + when + '.';
    }
    $('curStatus').textContent = text;
    $('blockCurrent').classList.toggle('hidden', !canBlock);
  }

  async function load() {
    data = await ext.runtime.sendMessage({ type: 'popupState', url: tabUrl });
    if (!data) return;
    $('notConfigured').classList.toggle('hidden', data.configured);
    $('count').textContent = !data.configured
      ? ''
      : data.allowlist && data.allowlist.active
        ? 'Chỉ cho phép ' + data.allowlist.count + ' trang'
        : data.domains.length + ' trang trong danh sách chặn';
    renderCurrent();
    renderUnlocks();
    renderAdmin();
    renderToday();
  }

  $('openOptions').addEventListener('click', () => {
    ext.runtime.openOptionsPage();
    window.close();
  });

  $('openHistory').addEventListener('click', () => {
    ext.tabs.create({ url: ext.runtime.getURL('history.html') });
    window.close();
  });

  $('adminLock').addEventListener('click', async () => {
    await ext.runtime.sendMessage({ type: 'adminLock' });
    load();
  });

  $('lockAll').addEventListener('click', async () => {
    await ext.runtime.sendMessage({ type: 'lock', all: true });
    load();
  });

  $('blockCurrent').addEventListener('click', async () => {
    const res = await ext.runtime.sendMessage({ type: 'addSite', domain: tabHost });
    $('curMsg').textContent = res && res.ok ? 'Đã thêm ' + res.domain + ' vào danh sách chặn.' : 'Không thêm được.';
    load();
  });

  (async () => {
    const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
    tabUrl = (tab && tab.url) || '';
    tabHost = BL.normalizeDomain(BL.hostFromUrl(tabUrl));
    await load();
    setInterval(() => {
      if (!data) return;
      renderUnlocks();
      renderAdmin();
    }, 1000);
  })();
})();
