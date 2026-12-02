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
    /^(?:(?:chrome|edge|brave|opera|vivaldi|coccoc|browser):\/\/(?:extensions|inspect|serviceworker-internals)|about:(?:addons|debugging|serviceworkers))/i;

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
    return {
      browser: name,
      url: scheme + '://extensions/?id=' + extensionId,
      steps: 'Trong trang chi tiết extension, bật “Allow in Incognito” (Cho phép ở chế độ ẩn danh).',
    };
  }

  const BL = {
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
