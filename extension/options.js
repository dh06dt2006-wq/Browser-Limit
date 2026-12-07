'use strict';
(function () {
  const ext = globalThis.browser || globalThis.chrome;
  const $ = (id) => document.getElementById(id);

  // Kept in memory only for this page; needed to authorize each save.
  let password = '';
  let settings = null;
  let dirty = false;

  function send(msg) {
    return ext.runtime.sendMessage(msg);
  }

  function show(section) {
    ['setup', 'login', 'settings'].forEach((s) => $(s).classList.toggle('hidden', s !== section));
  }

  function errorText(res) {
    if (!res) return 'Có lỗi xảy ra.';
    switch (res.error) {
      case 'wrong_password':
        return 'Sai mật khẩu. Còn ' + res.attemptsLeft + ' lần thử.';
      case 'locked_out':
        return 'Nhập sai quá nhiều lần. Thử lại lúc ' + new Date(res.until).toLocaleTimeString() + '.';
      case 'weak_password':
        return 'Mật khẩu phải có ít nhất 4 ký tự.';
      default:
        return 'Có lỗi xảy ra (' + res.error + ').';
    }
  }

  function markDirty() {
    dirty = true;
    $('saveMsg').textContent = 'Có thay đổi chưa lưu.';
  }

  function renderSites() {
    const tbody = $('sites');
    tbody.textContent = '';
    $('emptySites').classList.toggle('hidden', settings.sites.length > 0);
    settings.sites.forEach((site, i) => {
      const tr = document.createElement('tr');

      const tdDomain = document.createElement('td');
      tdDomain.className = 'domain';
      tdDomain.textContent = site.domain;

      const tdMode = document.createElement('td');
      const sel = document.createElement('select');
      sel.innerHTML = '<option value="always">Luôn luôn</option><option value="schedule">Theo lịch</option>';
      sel.value = site.mode === 'schedule' ? 'schedule' : 'always';
      sel.addEventListener('change', () => {
        site.mode = sel.value;
        markDirty();
        updateScheduleWarn();
      });
      tdMode.appendChild(sel);

      const tdLimit = document.createElement('td');
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '0';
      input.max = '1440';
      input.value = site.dailyLimitMin || 0;
      input.addEventListener('input', () => {
        site.dailyLimitMin = BL.clampInt(input.value, 0, 1440, 0);
        markDirty();
      });
      tdLimit.appendChild(input);

      const tdUsed = document.createElement('td');
      tdUsed.className = 'muted mono';
      tdUsed.textContent = site.usedTodayMs ? BL.formatMinutes(Math.round(site.usedTodayMs / 60000)) : '—';

      const tdDel = document.createElement('td');
      const del = document.createElement('button');
      del.className = 'danger small';
      del.textContent = 'Xoá';
      del.addEventListener('click', () => {
        settings.sites.splice(i, 1);
        markDirty();
        renderSites();
      });
      tdDel.appendChild(del);

      tr.append(tdDomain, tdMode, tdLimit, tdUsed, tdDel);
      tbody.appendChild(tr);
    });
  }

  function updateScheduleWarn() {
    const needs =
      settings.sites.some((x) => x.mode === 'schedule') ||
      ($('allowlistEnabled').checked && $('allowlistMode').value === 'schedule');
    $('scheduleWarn').classList.toggle('hidden', !(needs && settings.schedules.length === 0));
  }

  // Monday-first display order; values are JS weekdays (0 = Sunday).
  const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

  function renderSchedules() {
    const box = $('schedules');
    box.textContent = '';
    $('emptySchedules').classList.toggle('hidden', settings.schedules.length > 0);
    settings.schedules.forEach((sc, i) => {
      const row = document.createElement('div');
      row.className = 'sched';

      const days = document.createElement('div');
      days.className = 'days';
      for (const d of DAY_ORDER) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'day' + (sc.days.includes(d) ? ' on' : '');
        b.textContent = BL.DAY_NAMES[d];
        b.addEventListener('click', () => {
          sc.days = sc.days.includes(d) ? sc.days.filter((x) => x !== d) : sc.days.concat(d);
          b.classList.toggle('on', sc.days.includes(d));
          markDirty();
        });
        days.appendChild(b);
      }

      const start = document.createElement('input');
      start.type = 'time';
      start.value = sc.start;
      start.addEventListener('input', () => {
        sc.start = start.value;
        markDirty();
      });
      const arrow = document.createElement('span');
      arrow.className = 'muted';
      arrow.textContent = '→';
      const end = document.createElement('input');
      end.type = 'time';
      end.value = sc.end;
      end.addEventListener('input', () => {
        sc.end = end.value;
        markDirty();
      });

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'danger small';
      del.textContent = 'Xoá';
      del.style.marginLeft = 'auto';
      del.addEventListener('click', () => {
        settings.schedules.splice(i, 1);
        markDirty();
        renderSchedules();
      });

      row.append(days, start, arrow, end, del);
      box.appendChild(row);
    });
    updateScheduleWarn();
  }

  function addSchedule(sc) {
    settings.schedules.push(sc);
    markDirty();
    renderSchedules();
  }

  $('addWork').addEventListener('click', () => addSchedule({ days: [1, 2, 3, 4, 5], start: '08:00', end: '17:00' }));
  $('addNight').addEventListener('click', () => addSchedule({ days: [0, 1, 2, 3, 4, 5, 6], start: '22:00', end: '06:00' }));
  $('addSchedule').addEventListener('click', () => addSchedule({ days: [1, 2, 3, 4, 5], start: '09:00', end: '12:00' }));

  ['allowlistEnabled', 'allowlistMode', 'historyEnabled', 'historyIncognito', 'historyUrls', 'historyDays'].forEach((id) =>
    $(id).addEventListener('change', () => settings && updateScheduleWarn())
  );

  function renderAllowed() {
    const box = $('allowed');
    box.textContent = '';
    $('emptyAllowed').classList.toggle('hidden', settings.allowed.length > 0);
    settings.allowed.forEach((d, i) => {
      const chip = document.createElement('span');
      chip.className = 'chip-del';
      chip.append(document.createTextNode(d));
      const del = document.createElement('button');
      del.type = 'button';
      del.title = 'Xoá';
      del.textContent = '×';
      del.addEventListener('click', () => {
        settings.allowed.splice(i, 1);
        markDirty();
        renderAllowed();
      });
      chip.appendChild(del);
      box.appendChild(chip);
    });
  }

  $('allowForm').addEventListener('submit', (e) => {
    e.preventDefault();
    $('allowErr').textContent = '';
    const bad = [];
    for (const p of $('newAllowed').value.split(/[,\s]+/).filter(Boolean)) {
      const d = BL.normalizeDomain(p);
      if (!d) bad.push(p);
      else if (!settings.allowed.includes(d)) settings.allowed.push(d);
    }
    if (bad.length) $('allowErr').textContent = 'Tên miền không hợp lệ: ' + bad.join(', ');
    $('newAllowed').value = bad.join(', ');
    markDirty();
    renderAllowed();
  });

  function renderSettings() {
    settings.allowed = (settings.allowed || []).slice();
    $('allowlistEnabled').checked = !!settings.allowlistEnabled;
    $('allowlistMode').value = settings.allowlistMode || 'always';
    renderAllowed();
    settings.schedules = (settings.schedules || []).map((x) => ({ days: x.days.slice(), start: x.start, end: x.end }));
    renderSites();
    renderSchedules();
    $('maxSession').value = settings.maxSessionMin;
    $('presets').value = settings.presets.join(', ');
    $('showTimer').checked = settings.showTimer;
    $('maxAttempts').value = settings.maxAttempts;
    $('lockoutMin').value = settings.lockoutMin;
    $('guardManagement').checked = settings.guardManagement;
    $('historyEnabled').checked = settings.historyEnabled !== false;
    $('historyIncognito').checked = settings.historyIncognito !== false;
    $('historyUrls').checked = settings.historyUrls !== false;
    $('historyDays').value = settings.historyDays || 30;
    $('adminMinutes').value = settings.adminMinutes;
    dirty = false;
    $('saveMsg').textContent = '';
  }

  function collect() {
    return {
      sites: settings.sites.map((s) => ({ domain: s.domain, dailyLimitMin: s.dailyLimitMin, mode: s.mode })),
      schedules: settings.schedules,
      allowlistEnabled: $('allowlistEnabled').checked,
      allowlistMode: $('allowlistMode').value,
      allowed: settings.allowed,
      maxSessionMin: $('maxSession').value,
      presets: $('presets').value.split(/[,;\s]+/).filter(Boolean),
      showTimer: $('showTimer').checked,
      maxAttempts: $('maxAttempts').value,
      lockoutMin: $('lockoutMin').value,
      guardManagement: $('guardManagement').checked,
      historyEnabled: $('historyEnabled').checked,
      historyIncognito: $('historyIncognito').checked,
      historyUrls: $('historyUrls').checked,
      historyDays: $('historyDays').value,
      adminMinutes: $('adminMinutes').value,
    };
  }

  $('setupForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const a = $('setupPw').value;
    if (a !== $('setupPw2').value) {
      $('setupErr').textContent = 'Hai mật khẩu không khớp.';
      return;
    }
    const res = await send({ type: 'setup', password: a });
    if (!res || !res.ok) {
      $('setupErr').textContent = errorText(res);
      return;
    }
    const v = await send({ type: 'verify', password: a });
    password = a;
    settings = v.settings;
    show('settings');
    renderSettings();
    $('newDomain').focus();
  });

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pw = $('loginPw').value;
    const res = await send({ type: 'verify', password: pw });
    $('loginPw').value = '';
    if (!res || !res.ok) {
      $('loginErr').textContent = errorText(res);
      return;
    }
    $('loginErr').textContent = '';
    password = pw;
    settings = res.settings;
    show('settings');
    renderSettings();
  });

  $('addForm').addEventListener('submit', (e) => {
    e.preventDefault();
    $('addErr').textContent = '';
    const parts = $('newDomain').value.split(/[,\s]+/).filter(Boolean);
    const bad = [];
    for (const p of parts) {
      const d = BL.normalizeDomain(p);
      if (!d) bad.push(p);
      else if (!settings.sites.some((s) => s.domain === d)) settings.sites.push({ domain: d, dailyLimitMin: 0, mode: 'always', usedTodayMs: 0 });
    }
    if (bad.length) $('addErr').textContent = 'Tên miền không hợp lệ: ' + bad.join(', ');
    $('newDomain').value = bad.join(', ');
    markDirty();
    renderSites();
  });

  ['maxSession', 'presets', 'showTimer', 'maxAttempts', 'lockoutMin', 'guardManagement', 'adminMinutes', 'allowlistEnabled', 'allowlistMode'].forEach((id) =>
    $(id).addEventListener('input', markDirty)
  );

  $('save').addEventListener('click', async () => {
    $('save').disabled = true;
    const res = await send({ type: 'saveSettings', password, settings: collect() });
    $('save').disabled = false;
    if (!res || !res.ok) {
      $('saveMsg').textContent = errorText(res);
      return;
    }
    settings = res.settings;
    renderSettings();
    $('saveMsg').textContent = 'Đã lưu ✓';
  });

  $('pwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('pwErr').textContent = '';
    $('pwOk').classList.add('hidden');
    const a = $('newPw').value;
    if (a !== $('newPw2').value) {
      $('pwErr').textContent = 'Hai mật khẩu không khớp.';
      return;
    }
    const res = await send({ type: 'changePassword', oldPassword: password, newPassword: a });
    if (!res || !res.ok) {
      $('pwErr').textContent = errorText(res);
      return;
    }
    password = a;
    $('newPw').value = $('newPw2').value = '';
    $('pwOk').classList.remove('hidden');
  });

  $('openHistory').addEventListener('click', () => ext.tabs.create({ url: ext.runtime.getURL('history.html') }));

  $('logout').addEventListener('click', () => {
    if (dirty && !confirm('Bạn có thay đổi chưa lưu. Vẫn khoá cài đặt?')) return;
    password = '';
    settings = null;
    show('login');
    $('loginPw').focus();
  });

  window.addEventListener('beforeunload', (e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  (async () => {
    const st = await send({ type: 'popupState' });
    show(st && st.configured ? 'login' : 'setup');
  })();
})();
