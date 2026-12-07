'use strict';
(function () {
  const ext = globalThis.browser || globalThis.chrome;
  const $ = (id) => document.getElementById(id);

  // Login session token (expires after 30 min idle); the password itself is not kept.
  let token = '';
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
      case 'locked_out':
        return 'Nhập sai quá nhiều lần. Thử lại lúc ' + new Date(res.until).toLocaleTimeString() + '.';
      case 'weak_password':
        return 'Mật khẩu phải có ít nhất 8 ký tự.';
      case 'telegram_token':
        return 'Bot token Telegram không hợp lệ (dạng 123456789:AA…).';
      case 'telegram_chat':
        return 'Chat ID Telegram không hợp lệ (số, vd. 987654321, hoặc @tenkenh).';
      case 'telegram_send':
        return 'Telegram từ chối: ' + (res.detail || 'lỗi không rõ');
      default:
        return BL.authError(res);
    }
  }

  /** The session ran out (15 min idle): back to the login form. */
  function handleExpired(res) {
    if (!res || res.error !== 'session_expired') return false;
    token = '';
    if (settings && settings.totpEnabled) $('loginCodeBox').classList.remove('hidden');
    settings = null;
    show('login');
    $('loginErr').textContent = BL.authError(res);
    $('loginPw').focus();
    return true;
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
    $('telegramEnabled').checked = !!settings.telegramEnabled;
    $('telegramToken').value = '';
    $('telegramToken').placeholder = settings.telegramTokenHint ? 'Đã lưu …' + settings.telegramTokenHint.slice(-4) + ' (trống = giữ nguyên)' : '123456789:AA...';
    $('telegramChatId').value = settings.telegramChatId || '';
    $('reportTime').value = settings.reportTime || '21:00';
    $('deviceName').value = settings.deviceName || '';
    $('telegramAlerts').checked = settings.telegramAlerts !== false;
    $('telegramUninstall').checked = settings.telegramUninstall !== false;
    renderTotp();
    document.querySelector('.pw-code').classList.toggle('hidden', !settings.totpEnabled);
    refreshTelegramStatus();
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
      telegramEnabled: $('telegramEnabled').checked,
      telegramToken: $('telegramToken').value.trim(),
      telegramChatId: $('telegramChatId').value.trim(),
      reportTime: $('reportTime').value,
      deviceName: $('deviceName').value,
      telegramAlerts: $('telegramAlerts').checked,
      telegramUninstall: $('telegramUninstall').checked,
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
    token = v.token;
    settings = v.settings;
    show('settings');
    renderSettings();
    $('newDomain').focus();
  });

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await send({ type: 'verify', password: $('loginPw').value, code: $('loginCode').value.trim() });
    $('loginCode').value = '';
    if (!res || !res.ok) {
      if (!(res && res.error === 'code_required')) $('loginPw').value = '';
      $('loginErr').textContent = errorText(res);
      if (res && res.error === 'code_required') {
        $('loginCodeBox').classList.remove('hidden');
        $('loginCode').focus();
      }
      return;
    }
    $('loginPw').value = '';
    $('loginErr').textContent = '';
    token = res.token;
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

  [
    'maxSession', 'presets', 'showTimer', 'maxAttempts', 'lockoutMin', 'guardManagement', 'adminMinutes', 'allowlistEnabled', 'allowlistMode',
    'historyEnabled', 'historyIncognito', 'historyUrls', 'historyDays',
    'telegramEnabled', 'telegramToken', 'telegramChatId', 'reportTime', 'deviceName', 'telegramAlerts', 'telegramUninstall',
  ].forEach((id) =>
    $(id).addEventListener('input', markDirty)
  );

  $('save').addEventListener('click', async () => {
    $('save').disabled = true;
    const res = await send({ type: 'saveSettings', token, settings: collect() });
    $('save').disabled = false;
    if (handleExpired(res)) return;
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
    const res = await send({ type: 'changePassword', token, oldPassword: $('curPw').value, code: $('pwCode').value.trim(), newPassword: a });
    $('curPw').value = '';
    $('pwCode').value = '';
    if (handleExpired(res)) return;
    if (!res || !res.ok) {
      $('pwErr').textContent = errorText(res);
      return;
    }
    $('newPw').value = $('newPw2').value = '';
    $('pwOk').classList.remove('hidden');
  });

  /* ---------------------------------------------------------- Telegram */

  async function refreshTelegramStatus() {
    const st = await send({ type: 'telegramStatus' });
    let text = '';
    if (st && st.ready) {
      text = st.lastSentAt ? 'Báo cáo gần nhất: ' + new Date(st.lastSentAt).toLocaleString() + '.' : 'Chưa gửi báo cáo nào.';
      if (st.lastError) text += ' Lần gửi gần nhất bị lỗi: ' + st.lastError + ' (sẽ thử lại sau 10 phút).';
    }
    $('telegramStatus').textContent = text;
  }

  $('telegramTest').addEventListener('click', async () => {
    $('telegramMsg').textContent = 'Đang gửi…';
    $('telegramTest').disabled = true;
    const res = await send({
      type: 'telegramTest',
      token,
      telegramToken: $('telegramToken').value.trim(),
      telegramChatId: $('telegramChatId').value.trim(),
      deviceName: $('deviceName').value,
    });
    $('telegramTest').disabled = false;
    if (handleExpired(res)) return;
    $('telegramMsg').textContent = res && res.ok ? 'Đã gửi ✓ Kiểm tra Telegram.' : errorText(res);
  });

  /* ---------------------------------------------------------- 2FA */

  function totpView(id) {
    ['totpOff', 'totpSetup', 'totpCodes', 'totpOn'].forEach((x) => $(x).classList.toggle('hidden', x !== id));
  }

  function renderTotp() {
    if ($('totpSetup').classList.contains('hidden') && $('totpCodes').classList.contains('hidden')) {
      totpView(settings.totpEnabled ? 'totpOn' : 'totpOff');
    }
    $('totpLeft').textContent = settings.backupCodesLeft || 0;
  }

  function drawQr(text) {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const canvas = $('totpQr');
    const scale = Math.max(2, Math.floor(208 / n));
    canvas.width = canvas.height = n * scale;
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect(c * scale, r * scale, scale, scale);
  }

  let backupCodes = [];
  function showCodes(codes) {
    backupCodes = codes;
    const box = $('totpCodeList');
    box.textContent = '';
    for (const c of codes) {
      const span = document.createElement('span');
      span.textContent = c;
      box.appendChild(span);
    }
    totpView('totpCodes');
  }

  $('totpStart').addEventListener('click', async () => {
    const res = await send({ type: 'totpBegin', token });
    if (handleExpired(res)) return;
    if (!res || !res.ok) return alert(errorText(res));
    drawQr(res.uri);
    $('totpSecret').textContent = res.secret.replace(/(.{4})/g, '$1 ').trim();
    $('totpSetupErr').textContent = '';
    $('totpConfirmCode').value = '';
    totpView('totpSetup');
    $('totpConfirmCode').focus();
  });

  $('totpCancel').addEventListener('click', () => totpView('totpOff'));

  $('totpConfirmForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await send({ type: 'totpConfirm', token, code: $('totpConfirmCode').value.trim() });
    if (handleExpired(res)) return;
    if (!res || !res.ok) {
      $('totpSetupErr').textContent =
        res && res.error === 'wrong_code' ? 'Mã chưa đúng. Kiểm tra giờ trên điện thoại đã tự động chưa, rồi nhập mã mới nhất.' : errorText(res);
      return;
    }
    settings.totpEnabled = true;
    settings.backupCodesLeft = res.backupCodes.length;
    document.querySelector('.pw-code').classList.remove('hidden');
    showCodes(res.backupCodes);
  });

  $('totpCopy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(backupCodes.join('\n'));
      $('totpCopy').textContent = 'Đã sao chép ✓';
    } catch (e) {
      $('totpCopy').textContent = 'Không sao chép được';
    }
  });

  $('totpDownload').addEventListener('click', () => {
    const text = 'Browser Limit - mã dự phòng xác thực 2 lớp\nMỗi mã dùng được một lần.\n\n' + backupCodes.join('\n') + '\n';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = 'browser-limit-ma-du-phong.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });

  $('totpCodesDone').addEventListener('click', () => {
    backupCodes = [];
    $('totpCodeList').textContent = '';
    $('totpCopy').textContent = 'Sao chép';
    totpView(settings.totpEnabled ? 'totpOn' : 'totpOff');
    renderTotp();
  });

  async function totpManage(type) {
    $('totpManageErr').textContent = '';
    const code = $('totpManageCode').value.trim();
    const pw = $('totpManagePw').value;
    if (!pw || !code) {
      $('totpManageErr').textContent = 'Nhập mật khẩu và mã 6 số hiện tại trước.';
      (pw ? $('totpManageCode') : $('totpManagePw')).focus();
      return;
    }
    if (type === 'totpDisable' && !confirm('Tắt xác thực 2 lớp? Khi đó chỉ cần mật khẩu.')) return;
    const res = await send({ type, token, password: pw, code });
    $('totpManageCode').value = '';
    $('totpManagePw').value = '';
    if (handleExpired(res)) return;
    if (!res || !res.ok) {
      $('totpManageErr').textContent = errorText(res);
      return;
    }
    if (type === 'totpDisable') {
      settings.totpEnabled = false;
      settings.backupCodesLeft = 0;
      document.querySelector('.pw-code').classList.add('hidden');
      totpView('totpOff');
    } else {
      settings.backupCodesLeft = res.backupCodes.length;
      showCodes(res.backupCodes);
    }
  }
  $('totpDisable').addEventListener('click', () => totpManage('totpDisable'));
  $('totpRenew').addEventListener('click', () => totpManage('totpNewBackupCodes'));
  $('totpManageForm').addEventListener('submit', (e) => e.preventDefault());

  $('openHistory').addEventListener('click', () => ext.tabs.create({ url: ext.runtime.getURL('history.html') }));

  $('logout').addEventListener('click', () => {
    if (dirty && !confirm('Bạn có thay đổi chưa lưu. Vẫn khoá cài đặt?')) return;
    send({ type: 'logout', token });
    $('loginCodeBox').classList.toggle('hidden', !(settings && settings.totpEnabled));
    token = '';
    dirty = false;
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
    $('loginCodeBox').classList.toggle('hidden', !(st && st.totp));
  })();
})();
