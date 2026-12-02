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

  const BL = {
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
