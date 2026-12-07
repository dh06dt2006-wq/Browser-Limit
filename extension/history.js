'use strict';
(function () {
  const ext = globalThis.browser || globalThis.chrome;
  const $ = (id) => document.getElementById(id);

  let token = ''; // login session (the password is not kept)
  let data = null; // { days, events, settings }
  let range = 7;

  const RANGES = [
    { days: 1, label: 'Hôm nay' },
    { days: 7, label: '7 ngày' },
    { days: 30, label: '30 ngày' },
    { days: 0, label: 'Tất cả' },
  ];

  const EVENT_LABELS = {
    unlock: 'Mở khoá',
    lock: 'Khoá thủ công',
    wrong_password: 'Sai mật khẩu',
    lockout: 'Bị khoá nhập',
    allowlist_add: 'Thêm vào danh sách cho phép',
    blocklist_remove: 'Bỏ khỏi danh sách chặn',
    admin_unlock: 'Mở trang quản lý extension',
    settings_saved: 'Lưu cài đặt',
    password_changed: 'Đổi mật khẩu',
    history_cleared: 'Xoá lịch sử',
    wrong_code: 'Sai mã xác thực 2 lớp',
    backup_code_used: 'Dùng mã dự phòng 2 lớp',
    backup_codes_renewed: 'Tạo mã dự phòng mới',
    totp_enabled: 'Bật xác thực 2 lớp',
    totp_disabled: 'Tắt xác thực 2 lớp',
    telegram_changed: 'Đổi/tắt báo cáo Telegram',
  };
  const CONTEXT_LABELS = { admin: 'Trang quản lý extension', settings: 'Cài đặt', history: 'Lịch sử' };
  const CHANGE_EVENTS = [
    'allowlist_add', 'blocklist_remove', 'settings_saved', 'password_changed', 'history_cleared', 'admin_unlock',
    'totp_enabled', 'totp_disabled', 'backup_code_used', 'backup_codes_renewed', 'telegram_changed',
  ];
  const BAD_EVENTS = ['wrong_password', 'wrong_code', 'lockout'];

  /* ------------------------------------------------------------ helpers */

  function fmtDuration(ms) {
    const min = Math.round(ms / 60000);
    if (ms > 0 && min === 0) return '< 1 phút';
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (h && m) return h + ' giờ ' + m + ' ph';
    if (h) return h + ' giờ';
    return m + ' phút';
  }

  function shortDuration(ms) {
    const min = Math.round(ms / 60000);
    return min >= 60 ? (min / 60).toFixed(min % 60 ? 1 : 0).replace('.', ',') + ' giờ' : min + ' ph';
  }

  function fmtDay(key) {
    const [, m, d] = key.split('-');
    return d + '/' + m;
  }

  function dayKeys(n) {
    const out = [];
    const today = BL.startOfDay(Date.now());
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      out.push(BL.dayKey(d));
    }
    return out;
  }

  function selectedDays() {
    if (range) return dayKeys(range);
    return Object.keys(data.days).sort();
  }

  function cell(tr, text, cls) {
    const td = document.createElement('td');
    if (cls) td.className = cls;
    td.textContent = text;
    tr.appendChild(td);
    return td;
  }

  function download(name, rows) {
    const csv = '﻿' + rows.map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1000);
  }

  /* ------------------------------------------------------------ tooltip */

  function bindTooltip(el, text) {
    el.setAttribute('aria-label', text);
    el.addEventListener('mousemove', (e) => {
      const tip = $('tooltip');
      tip.textContent = text;
      tip.classList.remove('hidden');
      const x = Math.min(e.clientX + 12, window.innerWidth - tip.offsetWidth - 8);
      tip.style.left = x + 'px';
      tip.style.top = e.clientY - tip.offsetHeight - 10 + 'px';
    });
    el.addEventListener('mouseleave', () => $('tooltip').classList.add('hidden'));
  }

  /* ------------------------------------------------------------ render */

  function aggregate(days) {
    const sites = {};
    const perDay = {};
    for (const day of days) {
      const recs = data.days[day] || {};
      let total = 0;
      for (const [domain, r] of Object.entries(recs)) {
        const s = sites[domain] || (sites[domain] = { domain, ms: 0, visits: 0, blocked: 0 });
        s.ms += r.ms || 0;
        s.visits += r.visits || 0;
        s.blocked += r.blocked || 0;
        total += r.ms || 0;
      }
      perDay[day] = total;
    }
    return { sites: Object.values(sites), perDay };
  }

  function eventsInRange(days) {
    if (!range) return data.events.slice();
    const from = BL.startOfDay(Date.now()) - (days.length - 1) * 86400000;
    return data.events.filter((e) => e.t >= from);
  }

  function renderRanges() {
    const box = $('ranges');
    box.textContent = '';
    for (const r of RANGES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip small' + (r.days === range ? ' active' : '');
      b.textContent = r.label;
      b.addEventListener('click', () => {
        range = r.days;
        render();
        loadDetail();
      });
      box.appendChild(b);
    }
  }

  function renderChart(days, perDay) {
    const chart = $('chart');
    const xl = $('xlabels');
    chart.textContent = '';
    xl.textContent = '';
    $('chartCard').classList.toggle('hidden', days.length < 2);
    if (days.length < 2) return;

    const max = Math.max(...days.map((d) => perDay[d] || 0), 60000);
    // A couple of recessive gridlines at round values.
    const stepMin = [15, 30, 60, 120, 180, 240, 360, 480].find((m) => (max / 60000) / m <= 3) || 600;
    for (let v = stepMin; v * 60000 <= max; v += stepMin) {
      const g = document.createElement('div');
      g.className = 'grid';
      g.style.bottom = (v * 60000 / max) * 100 + '%';
      const lab = document.createElement('span');
      lab.textContent = shortDuration(v * 60000);
      g.appendChild(lab);
      chart.appendChild(g);
    }

    const every = Math.ceil(days.length / 8);
    days.forEach((d, i) => {
      const col = document.createElement('div');
      col.className = 'col';
      const bar = document.createElement('div');
      bar.className = 'bar';
      const ms = perDay[d] || 0;
      bar.style.height = (ms / max) * 100 + '%';
      col.appendChild(bar);
      bindTooltip(col, fmtDay(d) + ': ' + (ms ? fmtDuration(ms) : 'không dùng'));
      chart.appendChild(col);
      const last = days.length - 1;
      if (i === last || (i % every === 0 && last - i >= Math.ceil(every / 2) + 1)) {
        const x = document.createElement('span');
        x.textContent = fmtDay(d);
        x.style.left = ((i + 0.5) / days.length) * 100 + '%';
        xl.appendChild(x);
      }
    });
    chart.setAttribute(
      'aria-label',
      'Thời gian sử dụng mỗi ngày: ' + days.map((d) => fmtDay(d) + ' ' + fmtDuration(perDay[d] || 0)).join(', ')
    );
  }

  function renderSites(sites) {
    const tbody = $('sites');
    tbody.textContent = '';
    const list = sites
      .filter((s) => s.ms >= 1000 || s.visits || s.blocked)
      .sort((a, b) => b.ms - a.ms || b.visits - a.visits || b.blocked - a.blocked);
    $('noSites').classList.toggle('hidden', list.length > 0);
    const max = Math.max(1, ...list.map((s) => s.ms));
    for (const s of list) {
      const tr = document.createElement('tr');
      if (s.domain === detailDomain) tr.className = 'selected';
      const tdName = cell(tr, '', 'domain');
      const btn = document.createElement('button');
      btn.className = 'link';
      btn.textContent = s.domain;
      btn.title = 'Xem các URL đã truy cập';
      btn.addEventListener('click', () => openDetail(s.domain));
      tdName.appendChild(btn);
      const td = cell(tr, s.ms ? fmtDuration(s.ms) : '—', 'mono');
      td.style.width = '40%';
      if (s.ms) {
        const bar = document.createElement('div');
        bar.className = 'hbar';
        bar.style.width = Math.max(2, (s.ms / max) * 100) + '%';
        td.appendChild(bar);
      }
      cell(tr, s.visits || '—', 'num');
      cell(tr, s.blocked || '—', 'num');
      tbody.appendChild(tr);
    }
  }

  function renderEvents(events) {
    const tbody = $('events');
    tbody.textContent = '';
    const f = $('evFilter').value;
    const list = events
      .filter((e) => {
        if (!f) return true;
        if (f === 'wrong_password') return BAD_EVENTS.includes(e.type);
        if (f === 'changes') return CHANGE_EVENTS.includes(e.type);
        return e.type === f;
      })
      .slice()
      .reverse();
    $('noEvents').classList.toggle('hidden', list.length > 0);
    for (const e of list.slice(0, 500)) {
      const tr = document.createElement('tr');
      cell(tr, new Date(e.t).toLocaleString('vi-VN'), 'mono');
      const bad = BAD_EVENTS.includes(e.type);
      cell(tr, (bad ? '⚠️ ' : '') + (EVENT_LABELS[e.type] || e.type), bad ? 'ev-bad' : '');
      cell(tr, CONTEXT_LABELS[e.domain] || e.domain || '—', 'domain');
      cell(tr, e.detail || '');
      tbody.appendChild(tr);
    }
  }

  function render() {
    renderRanges();
    $('disabledNote').classList.toggle('hidden', data.settings.historyEnabled);
    const days = selectedDays();
    const { sites, perDay } = aggregate(days);
    const events = eventsInRange(days);
    const total = sites.reduce((a, s) => a + s.ms, 0);
    $('tTime').textContent = fmtDuration(total);
    $('tSites').textContent = sites.filter((s) => s.ms >= 1000 || s.visits).length;
    $('tVisits').textContent = sites.reduce((a, s) => a + s.visits, 0);
    $('tBlocked').textContent = sites.reduce((a, s) => a + s.blocked, 0);
    $('tUnlocks').textContent = events.filter((e) => e.type === 'unlock').length;
    renderChart(days, perDay);
    renderSites(sites);
    renderEvents(events);
  }

  /* ------------------------------------------------------------ per-URL detail */

  let detailDomain = '';
  let detailVisits = [];

  function rangeDays() {
    return range || (data && data.settings.historyDays) || 30;
  }

  async function openDetail(domain) {
    detailDomain = domain;
    $('detail').classList.remove('hidden');
    $('dDomain').textContent = domain;
    $('dSearch').value = '';
    $('dSummary').textContent = 'Đang tải…';
    $('dRows').textContent = '';
    render();
    $('detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
    await loadDetail();
  }

  async function loadDetail() {
    if (!detailDomain) return;
    const res = await ext.runtime.sendMessage({ type: 'getVisits', token, domain: detailDomain, days: rangeDays() });
    if (handleExpired(res)) return;
    if (!res || !res.ok) {
      $('dSummary').textContent = errorText(res);
      return;
    }
    detailVisits = res.visits;
    const note = res.enabled ? '' : ' Đang tắt ghi URL (bật lại trong Cài đặt → Lịch sử).';
    const more = res.total > res.visits.length ? ' (hiện ' + res.visits.length + ' lượt mới nhất)' : '';
    $('dSummary').textContent =
      res.total + ' lượt truy cập trong ' + (range === 1 ? 'hôm nay' : rangeDays() + ' ngày gần nhất') + more + '.' + note;
    renderDetail();
  }

  function renderDetail() {
    const q = $('dSearch').value.trim().toLowerCase();
    const list = q
      ? detailVisits.filter((v) => v.url.toLowerCase().includes(q) || (v.title || '').toLowerCase().includes(q))
      : detailVisits;
    const tbody = $('dRows');
    tbody.textContent = '';
    $('dEmpty').textContent = list.length ? '' : q ? 'Không có URL nào khớp.' : 'Chưa có URL nào được ghi trong khoảng này.';
    for (const v of list.slice(0, 1000)) {
      const tr = document.createElement('tr');
      cell(tr, new Date(v.t).toLocaleString('vi-VN'), 'mono');
      const td = cell(tr, '');
      const title = document.createElement('div');
      title.className = 'visit-title';
      title.textContent = v.title || v.url.replace(/^https?:\/\//, '');
      if (v.blocked || v.reload) {
        const tag = document.createElement('span');
        tag.className = 'tag' + (v.blocked ? ' blocked' : '');
        tag.textContent = v.blocked ? 'Bị chặn' : 'Tải lại';
        tag.style.marginLeft = '6px';
        title.appendChild(tag);
      }
      const a = document.createElement('a');
      a.className = 'visit-url';
      a.href = v.url;
      a.target = '_blank';
      a.rel = 'noreferrer noopener';
      a.textContent = v.url;
      td.append(title, a);
      cell(tr, v.ms >= 60000 ? fmtDuration(v.ms) : v.ms >= 1000 ? Math.round(v.ms / 1000) + ' giây' : '—', 'num');
      tbody.appendChild(tr);
    }
  }

  $('dSearch').addEventListener('input', renderDetail);
  $('dClose').addEventListener('click', () => {
    detailDomain = '';
    detailVisits = [];
    $('detail').classList.add('hidden');
    render();
  });
  $('dExport').addEventListener('click', () => {
    const rows = [['Thời điểm', 'Tên miền', 'URL', 'Tiêu đề', 'Số giây ở lại', 'Ghi chú']];
    for (const v of detailVisits) {
      rows.push([new Date(v.t).toISOString(), v.domain, v.url, v.title || '', Math.round((v.ms || 0) / 1000), v.blocked ? 'Bị chặn' : v.reload ? 'Tải lại' : '']);
    }
    download('browser-limit-' + detailDomain + '.csv', rows);
  });

  /* ------------------------------------------------------------ actions */

  function errorText(res) {
    if (!res) return 'Có lỗi xảy ra.';
    if (res.error === 'locked_out') return 'Nhập sai quá nhiều lần. Thử lại lúc ' + new Date(res.until).toLocaleTimeString() + '.';
    return BL.authError(res);
  }

  /** Session ran out (or the password changed): hide the data and ask again. */
  function handleExpired(res) {
    if (!res || res.error !== 'session_expired') return false;
    token = '';
    $('content').classList.add('hidden');
    $('login').classList.remove('hidden');
    $('loginErr').textContent = BL.authError(res);
    return true;
  }

  async function fetchData(creds) {
    const res = await ext.runtime.sendMessage(Object.assign({ type: 'getHistory' }, creds));
    if (!res || !res.ok) return res;
    data = res;
    return res;
  }

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await fetchData({ password: $('loginPw').value, code: $('loginCode').value.trim() });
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
    $('login').classList.add('hidden');
    $('content').classList.remove('hidden');
    render();
  });

  $('evFilter').addEventListener('change', () => data && render());

  $('exportUsage').addEventListener('click', () => {
    const rows = [['Ngày', 'Trang web', 'Số phút', 'Lượt truy cập', 'Lần bị chặn']];
    for (const day of Object.keys(data.days).sort()) {
      for (const [domain, r] of Object.entries(data.days[day])) {
        rows.push([day, domain, Math.round((r.ms || 0) / 6000) / 10, r.visits || 0, r.blocked || 0]);
      }
    }
    download('browser-limit-thoi-gian.csv', rows);
  });

  $('exportEvents').addEventListener('click', () => {
    const rows = [['Thời điểm', 'Sự kiện', 'Trang / nơi', 'Chi tiết']];
    for (const e of data.events) {
      rows.push([new Date(e.t).toISOString(), EVENT_LABELS[e.type] || e.type, CONTEXT_LABELS[e.domain] || e.domain, e.detail || '']);
    }
    download('browser-limit-nhat-ky.csv', rows);
  });

  $('clear').addEventListener('click', async () => {
    if (!confirm('Xoá toàn bộ lịch sử sử dụng và nhật ký? Không thể hoàn tác.')) return;
    const res = await ext.runtime.sendMessage({ type: 'clearHistory', token });
    if (handleExpired(res)) return;
    if (!res || !res.ok) {
      alert(errorText(res));
      return;
    }
    await fetchData({ token });
    render();
    loadDetail();
  });

  // Live refresh while the page is open (without re-asking the password).
  setInterval(async () => {
    if (!token || document.visibilityState !== 'visible') return;
    const res = await fetchData({ token });
    if (res && res.ok) return render();
    if (!handleExpired(res)) {
      token = '';
      $('content').classList.add('hidden');
      $('login').classList.remove('hidden');
    }
  }, 60000);

  ext.runtime.sendMessage({ type: 'popupState' }).then((st) => {
    $('loginCodeBox').classList.toggle('hidden', !(st && st.totp));
  });
})();
