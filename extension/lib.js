/*
 * Shared pure helpers. Loaded by the background script (importScripts or
 * background.scripts), by extension pages (<script>), and by Node tests.
 */
(function (root) {
  'use strict';

  /** Turn user input ("https://www.Facebook.com/abc") into "facebook.com". */
  function normalizeDomain(input) {
    let s = String(input == null ? '' : input).trim().toLowerCase();
    if (!s) return '';
    s = s.replace(/^\*\./, '');
    if (!/^[a-z][a-z0-9+.-]*:\/\//.test(s)) s = 'http://' + s;
    let host;
    try {
      host = new URL(s).hostname;
    } catch (e) {
      return '';
    }
    host = host.replace(/\.$/, '').replace(/^www\./, '');
    if (!host) return '';
    if (host !== 'localhost' && !host.includes('.')) return '';
    if (!/^[a-z0-9.\-\[\]:]+$/.test(host)) return '';
    return host;
  }

  // Second-level labels that act as public suffixes under a 2-letter country TLD (co.uk, com.vn, ac.jp...).
  const SLD = new Set(['co', 'com', 'net', 'org', 'edu', 'gov', 'ac', 'or', 'ne', 'go', 'gob', 'mil', 'info', 'biz', 'name', 'health', 'int']);

  /** Registrable domain, approximately: m.youtube.com -> youtube.com, a.b.com.vn -> b.com.vn. */
  function baseDomain(host) {
    host = String(host || '').toLowerCase().replace(/\.$/, '');
    if (!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':')) return host;
    const parts = host.split('.');
    if (parts.length <= 2) return host;
    const tld = parts[parts.length - 1];
    const sld = parts[parts.length - 2];
    const keep = tld.length === 2 && SLD.has(sld) ? 3 : 2;
    return parts.slice(-keep).join('.');
  }

  /** Hostname of an http(s) URL, or '' for anything else. */
  function hostFromUrl(url) {
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
      return u.hostname.toLowerCase().replace(/\.$/, '');
    } catch (e) {
      return '';
    }
  }

  /** Most specific blocked domain that covers `host` (subdomains included). */
  function matchDomain(host, domains) {
    if (!host) return null;
    let best = null;
    for (const d of domains) {
      if (host === d || host.endsWith('.' + d)) {
        if (!best || d.length > best.length) best = d;
      }
    }
    return best;
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  /** Local-date key, e.g. "2026-12-02". */
  function dayKey(date) {
    const d = date instanceof Date ? date : new Date(date);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function startOfDay(ts) {
    const d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  /** 754000 -> "12:34", 3723000 -> "1:02:03". */
  function formatClock(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s);
  }

  /** Human friendly minutes, e.g. 90 -> "1 giờ 30 phút". */
  function formatMinutes(min) {
    min = Math.max(0, Math.floor(min));
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (h && m) return h + ' giờ ' + m + ' phút';
    if (h) return h + ' giờ';
    return m + ' phút';
  }

  function clampInt(value, min, max, fallback) {
    const n = Math.floor(Number(value));
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function bytesToB64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function randomSalt() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return bytesToB64(bytes);
  }

  /** PBKDF2-SHA256 hash, base64. */
  async function hashPassword(password, saltB64, iterations) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: b64ToBytes(saltB64), iterations: iterations, hash: 'SHA-256' },
      key,
      256
    );
    return bytesToB64(new Uint8Array(bits));
  }

  /** Constant-time-ish string compare. */
  function safeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  }

  /** Where to send the user after unlocking: original URL if it belongs to the domain. */
  function safeReturnUrl(url, domain) {
    const host = hostFromUrl(url);
    if (host && matchDomain(host, [domain])) return url;
    return 'https://' + domain + '/';
  }

  /** "08:30" -> 510 (minutes after midnight), or null when invalid. */
  function parseTime(str) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(str || '').trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
  }

  /**
   * Concrete [start, end) timestamps of every schedule window that starts
   * between `fromDay` and `toDay` days relative to `now`'s local date.
   * Windows whose end <= start run past midnight; start === end means 24h.
   * `days` uses JS numbering: 0 = Sunday ... 6 = Saturday, and refers to the start day.
   */
  function scheduleWindows(schedules, now, fromDay, toDay) {
    const out = [];
    for (let off = fromDay; off <= toDay; off++) {
      const day = new Date(now);
      day.setHours(0, 0, 0, 0);
      day.setDate(day.getDate() + off);
      const weekday = day.getDay();
      for (const sc of schedules || []) {
        if (!sc || !Array.isArray(sc.days) || !sc.days.includes(weekday)) continue;
        const a = parseTime(sc.start);
        const b = parseTime(sc.end);
        if (a === null || b === null) continue;
        const start = new Date(day);
        start.setHours(Math.floor(a / 60), a % 60, 0, 0);
        const end = new Date(day);
        if (b <= a) end.setDate(end.getDate() + 1);
        end.setHours(Math.floor(b / 60), b % 60, 0, 0);
        out.push([start.getTime(), end.getTime()]);
      }
    }
    return out;
  }

  /** Is `now` inside any schedule window? */
  function inSchedule(schedules, now) {
    return scheduleWindows(schedules, now, -1, 0).some(([a, b]) => a <= now && now < b);
  }

  /** Next time a window starts (blocking begins), or 0 if none within a week. */
  function nextScheduleStart(schedules, now) {
    let best = 0;
    for (const [a] of scheduleWindows(schedules, now, 0, 7)) if (a > now && (!best || a < best)) best = a;
    return best;
  }

  /**
   * When does the current blocked stretch end? Follows back-to-back or
   * overlapping windows. 0 if `now` is not inside a window.
   */
  function scheduleEnd(schedules, now) {
    const wins = scheduleWindows(schedules, now, -1, 8);
    let end = 0;
    for (const [a, b] of wins) if (a <= now && now < b && b > end) end = b;
    if (!end) return 0;
    let extended = true;
    while (extended) {
      extended = false;
      for (const [a, b] of wins) {
        if (a <= end && b > end) {
          end = b;
          extended = true;
        }
      }
    }
    return end;
  }

  /** Next instant the schedule flips between on and off (for alarms). */
  function nextScheduleChange(schedules, now) {
    let best = 0;
    for (const [a, b] of scheduleWindows(schedules, now, -1, 7)) {
      for (const t of [a, b]) if (t > now && (!best || t < best)) best = t;
    }
    return best;
  }

  /** "HH:MM" for a timestamp. */
  function formatTime(ts) {
    const d = new Date(ts);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  /** "17:00", "17:00 ngày mai" or "17:00 T2" relative to `now`. */
  function formatWhen(ts, now) {
    const t = formatTime(ts);
    const diffDays = Math.round((startOfDay(ts) - startOfDay(now)) / 86400000);
    if (diffDays === 0) return t;
    if (diffDays === 1) return t + ' ngày mai';
    return t + ' ' + DAY_NAMES[new Date(ts).getDay()];
  }

  /**
   * Browser pages that can disable/remove extensions or tamper with them
   * (extension manager, debugging/inspect pages).
   */
  const MANAGEMENT_PAGE =
    /^(?:(?:chrome|edge|brave|opera|vivaldi|coccoc|browser):\/\/(?:extensions|inspect|serviceworker-internals|settings\/(?:reset|triggeredResetProfileSettings))|about:(?:addons|debugging|serviceworkers|support|config|profiles))/i;

  function isManagementPage(url) {
    return MANAGEMENT_PAGE.test(String(url || ''));
  }

  const DAY_NAMES = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

  /**
   * How to enable private/incognito mode for this browser.
   * `url` is a settings page the extension may open itself (Chromium only).
   */
  function incognitoHelp(extensionId, extUrl, userAgent) {
    const ua = userAgent || '';
    if (/^moz-extension:/.test(extUrl)) {
      return {
        browser: 'Firefox',
        url: '',
        steps: 'Mở about:addons → Browser Limit → mục “Run in Private Windows” chọn Allow.',
      };
    }
    if (/^safari-web-extension:/.test(extUrl)) {
      return {
        browser: 'Safari',
        url: '',
        steps: 'Safari → Settings → Extensions → Browser Limit → bật “Allow in Private Browsing”.',
      };
    }
    let scheme = 'chrome';
    let name = 'Chrome';
    if (/Edg\//.test(ua)) {
      scheme = 'edge';
      name = 'Edge';
    } else if (/OPR\//.test(ua)) {
      scheme = 'opera';
      name = 'Opera';
    } else if (/coc_coc_browser/i.test(ua)) {
      name = 'Cốc Cốc';
    }
    const option = scheme === 'edge' ? '“Allow in InPrivate” (Cho phép ở chế độ InPrivate)' : '“Allow in Incognito” (Cho phép ở chế độ ẩn danh)';
    return {
      browser: name,
      url: scheme + '://extensions/?id=' + extensionId,
      steps: 'Trong trang chi tiết extension, bật ' + option + '.',
    };
  }

  /* ------------------------------------------------ TOTP (RFC 6238, Google Authenticator) */

  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

  function base32Encode(bytes) {
    let bits = 0;
    let value = 0;
    let out = '';
    for (const b of bytes) {
      value = (value << 8) | b;
      bits += 8;
      while (bits >= 5) {
        out += B32[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) out += B32[(value << (5 - bits)) & 31];
    return out;
  }

  function base32Decode(str) {
    const clean = String(str || '').toUpperCase().replace(/[\s=-]/g, '');
    let bits = 0;
    let value = 0;
    const out = [];
    for (const ch of clean) {
      const idx = B32.indexOf(ch);
      if (idx < 0) throw new Error('invalid base32');
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        out.push((value >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    return new Uint8Array(out);
  }

  function randomBase32(byteLength) {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    return base32Encode(bytes);
  }

  /** HOTP code for a counter (RFC 4226). */
  async function hotp(secretB32, counter, digits) {
    const key = await crypto.subtle.importKey('raw', base32Decode(secretB32), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const msg = new Uint8Array(8);
    let c = counter;
    for (let i = 7; i >= 0; i--) {
      msg[i] = c & 255;
      c = Math.floor(c / 256);
    }
    const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
    const off = h[h.length - 1] & 15;
    const bin = ((h[off] & 127) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
    return String(bin % Math.pow(10, digits || 6)).padStart(digits || 6, '0');
  }

  function totpStep(now) {
    return Math.floor(now / 1000 / 30);
  }

  /**
   * Check a 6-digit code, allowing one 30 s step of clock drift either way.
   * Returns the matched step, or -1. Steps <= `lastStep` are refused (no replay).
   */
  async function verifyTotp(secretB32, code, now, lastStep) {
    const c = String(code || '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(c)) return -1;
    const step = totpStep(now);
    for (const s of [step, step - 1, step + 1]) {
      if (lastStep != null && s <= lastStep) continue;
      if ((await hotp(secretB32, s, 6)) === c) return s;
    }
    return -1;
  }

  function otpauthUri(secretB32, label, issuer) {
    return (
      'otpauth://totp/' + encodeURIComponent(issuer) + ':' + encodeURIComponent(label) +
      '?secret=' + secretB32 + '&issuer=' + encodeURIComponent(issuer) + '&algorithm=SHA1&digits=6&period=30'
    );
  }

  /** One-time recovery codes like "k7m2-9xqa". */
  function backupCodes(n) {
    const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
    const out = [];
    for (let i = 0; i < n; i++) {
      const bytes = new Uint8Array(8);
      crypto.getRandomValues(bytes);
      let s = '';
      for (const b of bytes) s += alphabet[b % alphabet.length];
      out.push(s.slice(0, 4) + '-' + s.slice(4));
    }
    return out;
  }

  function normalizeBackupCode(code) {
    return String(code || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  async function sha256Hex(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  }


  /** Message for a failed password/2FA check, or '' when the page handles it itself. */
  function authError(res) {
    const err = res ? res.error : 'internal';
    const left = res && res.attemptsLeft != null ? ' Còn ' + res.attemptsLeft + ' lần thử.' : '';
    if (err === 'wrong_password') return 'Sai mật khẩu.' + left;
    if (err === 'wrong_code') return 'Mã xác thực sai hoặc đã dùng rồi.' + left;
    if (err === 'code_required') return 'Nhập mã 6 số trong Google Authenticator (hoặc một mã dự phòng).';
    if (err === 'session_expired') return 'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.';
    if (err === 'locked_out') return 'Nhập sai quá nhiều lần. Thử lại sau ' + formatClock((res.until || 0) - Date.now()) + '.';
    return 'Có lỗi xảy ra (' + err + ').';
  }

  /** One quoted CSV cell; text starting like a formula is prefixed so Excel shows it as text. */
  function csvCell(v) {
    let t = String(v == null ? '' : v);
    if (typeof v === 'string' && /^[=+@\t\r]/.test(t)) t = "'" + t;
    if (typeof v === 'string' && /^-/.test(t) && !/^-\d+(\.\d+)?$/.test(t)) t = "'" + t;
    return '"' + t.replace(/"/g, '""') + '"';
  }

  /* ------------------------------------------------------------ Telegram */

  function escapeHtml(text) {
    return String(text == null ? '' : text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  }

  /** Bot token from @BotFather, e.g. 123456789:AAH...  */
  function validTelegramToken(token) {
    return typeof token === 'string' && /^\d{5,15}:[A-Za-z0-9_-]{30,64}$/.test(token.trim());
  }

  /** Numeric chat id (negative for groups) or @channelname. */
  function validTelegramChat(chat) {
    return typeof chat === 'string' && /^(-?\d{3,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/.test(chat.trim());
  }

  function formatDuration(ms) {
    const min = Math.round(ms / 60000);
    if (ms > 0 && min === 0) return '< 1 phút';
    return formatMinutes(min);
  }

  function formatDay(key) {
    const [y, m, d] = key.split('-');
    const wd = DAY_NAMES[new Date(Number(y), Number(m) - 1, Number(d)).getDay()];
    return wd + ', ' + d + '/' + m + '/' + y;
  }

  /**
   * Daily summary as Telegram HTML.
   * sites: { domain: { ms, visits, blocked } } for the day; events: that day's events.
   */
  function dailyReport(day, sites, events, opts) {
    opts = opts || {};
    const list = Object.entries(sites || {}).map(([domain, r]) => ({ domain, ms: r.ms || 0, visits: r.visits || 0, blocked: r.blocked || 0 }));
    const total = list.reduce((a, r) => a + r.ms, 0);
    const visits = list.reduce((a, r) => a + r.visits, 0);
    const blocked = list.reduce((a, r) => a + r.blocked, 0);
    const count = (t) => events.filter((e) => e.type === t).length;
    const lines = [];
    lines.push('📊 <b>Browser Limit — ' + (opts.partial ? 'tạm tính ' : 'báo cáo ') + escapeHtml(formatDay(day)) + '</b>');
    if (opts.device) lines.push('💻 ' + escapeHtml(opts.device));
    lines.push('');
    if (opts.historyOff) {
      lines.push('⚠️ Đang <b>tắt</b> ghi lịch sử nên không có số liệu thời gian.');
    } else if (!list.length) {
      lines.push('Không có hoạt động nào được ghi nhận.');
    } else {
      lines.push('⏱ Tổng thời gian: <b>' + escapeHtml(formatDuration(total)) + '</b>');
      lines.push('🌐 ' + list.filter((r) => r.ms > 0 || r.visits > 0).length + ' trang · ' + visits + ' lượt truy cập');
      const top = list.filter((r) => r.ms > 0).sort((a, b) => b.ms - a.ms).slice(0, opts.top || 8);
      if (top.length) {
        lines.push('');
        lines.push('<b>Dùng nhiều nhất</b>');
        top.forEach((r, i) => {
          const pct = total ? Math.round((r.ms / total) * 100) : 0;
          lines.push(i + 1 + '. ' + escapeHtml(r.domain) + ' — ' + escapeHtml(formatDuration(r.ms)) + ' (' + pct + '%)');
        });
      }
    }
    const unlocks = events.filter((e) => e.type === 'unlock');
    const wrong = count('wrong_password') + count('wrong_code');
    const lockouts = count('lockout');
    const changes = events.filter((e) => ['allowlist_add', 'blocklist_remove', 'settings_saved', 'password_changed', 'history_cleared', 'totp_disabled', 'admin_unlock', 'telegram_changed'].includes(e.type));
    lines.push('');
    lines.push('<b>Kiểm soát</b>');
    const topBlocked = list.filter((r) => r.blocked > 0).sort((a, b) => b.blocked - a.blocked).slice(0, 3);
    lines.push('🚫 Bị chặn: <b>' + blocked + '</b> lần' + (topBlocked.length ? ' (' + topBlocked.map((r) => escapeHtml(r.domain) + ' ' + r.blocked).join(', ') + ')' : ''));
    lines.push('🔓 Mở khoá: <b>' + unlocks.length + '</b> lần' + (unlocks.length ? ' (' + unlocks.slice(0, 5).map((e) => escapeHtml(e.domain) + ' ' + escapeHtml(e.detail)).join(', ') + (unlocks.length > 5 ? ', …' : '') + ')' : ''));
    lines.push((wrong || lockouts ? '⚠️' : '✅') + ' Nhập sai mật khẩu/mã: <b>' + wrong + '</b>' + (lockouts ? ' · bị khoá nhập ' + lockouts + ' lần' : ''));
    if (changes.length) lines.push('⚙️ Thay đổi cài đặt/danh sách: <b>' + changes.length + '</b>');
    return lines.join('\n');
  }

  const BL = {
    csvCell,
    authError,
    escapeHtml,
    validTelegramToken,
    validTelegramChat,
    formatDuration,
    formatDay,
    dailyReport,
    base32Encode,
    base32Decode,
    randomBase32,
    hotp,
    totpStep,
    verifyTotp,
    otpauthUri,
    backupCodes,
    normalizeBackupCode,
    sha256Hex,
    baseDomain,
    parseTime,
    scheduleWindows,
    inSchedule,
    nextScheduleStart,
    scheduleEnd,
    nextScheduleChange,
    formatTime,
    formatWhen,
    DAY_NAMES,
    incognitoHelp,
    isManagementPage,
    normalizeDomain,
    hostFromUrl,
    matchDomain,
    dayKey,
    startOfDay,
    formatClock,
    formatMinutes,
    clampInt,
    randomSalt,
    hashPassword,
    safeEqual,
    safeReturnUrl,
  };

  root.BL = BL;
  if (typeof module !== 'undefined' && module.exports) module.exports = BL;
})(typeof globalThis !== 'undefined' ? globalThis : this);
