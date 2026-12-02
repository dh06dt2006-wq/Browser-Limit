'use strict';
(function () {
  const ext = globalThis.browser || globalThis.chrome;
  const $ = (id) => document.getElementById(id);
  let data = null;
  let tabHost = '';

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
    if (!tabHost || !data.configured) {
      $('current').classList.add('hidden');
      return;
    }
    $('current').classList.remove('hidden');
    $('curHost').textContent = tabHost;
    const domain = BL.matchDomain(tabHost, data.domains);
    const unlock = domain && data.unlocks.find((u) => u.domain === domain);
    if (!domain) {
      $('curStatus').textContent = 'Không bị chặn.';
      $('blockCurrent').classList.remove('hidden');
    } else if (unlock) {
      $('curStatus').textContent = 'Đang mở khoá (' + domain + ').';
      $('blockCurrent').classList.add('hidden');
    } else {
      const site = data.sites.find((x) => x.domain === domain) || {};
      const when = site.until ? BL.formatWhen(site.until, Date.now()) : '';
      let text;
      if (!site.scheduled) text = 'Đang bị chặn (' + domain + ').';
      else if (site.active) text = 'Đang trong giờ chặn' + (when ? ' đến ' + when : '') + '.';
      else text = 'Theo lịch: đang được dùng tự do' + (when ? ', chặn lúc ' + when : '') + '.';
      $('curStatus').textContent = text;
      $('blockCurrent').classList.add('hidden');
    }
  }

  async function load() {
    data = await ext.runtime.sendMessage({ type: 'popupState' });
    if (!data) return;
    $('notConfigured').classList.toggle('hidden', data.configured);
    $('count').textContent = data.configured ? data.domains.length + ' trang trong danh sách chặn' : '';
    renderCurrent();
    renderUnlocks();
    renderAdmin();
  }

  $('openOptions').addEventListener('click', () => {
    ext.runtime.openOptionsPage();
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
    tabHost = tab ? BL.normalizeDomain(BL.hostFromUrl(tab.url || '')) : '';
    await load();
    setInterval(() => {
      if (!data) return;
      renderUnlocks();
      renderAdmin();
    }, 1000);
  })();
})();
