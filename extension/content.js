/*
 * Runs on every http(s) page. Shows a small countdown on unlocked sites and
 * asks the background to re-block the tab the moment the time runs out.
 */
(function () {
  'use strict';
  const ext = globalThis.browser || globalThis.chrome;

  function ask(msg) {
    try {
      return Promise.resolve(ext.runtime.sendMessage(msg)).catch(() => null);
    } catch (e) {
      return Promise.resolve(null);
    }
  }

  /*
   * Frames: a blocked site embedded in another page (YouTube player on a blog,
   * Facebook in an iframe...) must not play either. Replace the frame's content.
   */
  if (window.top !== window) {
    let frameTimer = null;
    const checkFrame = async () => {
      const st = await ask({ type: 'status', url: location.href });
      if (!st) return;
      // Sites on the block list are blocked inside frames too. In "allow only" mode,
      // third-party frames (captcha, payment, sign-in widgets) are left alone.
      if (st.blocked && st.via !== 'allowlist') {
        try {
          window.stop();
        } catch (e) {}
        const box = document.createElement('div');
        box.textContent = '🔒 ' + st.domain + ' đang bị chặn (Browser Limit)';
        box.setAttribute(
          'style',
          'all:initial;position:fixed;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:8px;' +
            'background:#f6f7fb;color:#111827;font:600 14px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;z-index:2147483647'
        );
        const html = document.createElement('html');
        const body = document.createElement('body');
        body.appendChild(box);
        html.appendChild(body);
        document.replaceChild(html, document.documentElement);
        return;
      }
      clearTimeout(frameTimer);
      const next = [st.expiresAt, st.blockAt].filter(Boolean).map((t) => t - Date.now() + 300);
      if (next.length) frameTimer = setTimeout(checkFrame, Math.min(Math.max(0, Math.min(...next)), 6 * 3600 * 1000));
    };
    checkFrame();
    try {
      ext.runtime.onMessage.addListener((msg) => {
        if (msg && msg.type === 'refresh') checkFrame();
      });
    } catch (e) {}
    return;
  }

  let host = null; // shadow host element
  let label = null;
  let expiresAt = 0;
  let hidden = false;
  let timer = null;
  let scheduleTimer = null;

  function send(msg) {
    try {
      return Promise.resolve(ext.runtime.sendMessage(msg)).catch(() => null);
    } catch (e) {
      return Promise.resolve(null); // extension reloaded / context invalidated
    }
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function clock(ms) {
    const t = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = t % 60;
    return h ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s);
  }

  function ensurePill(domain) {
    if (host) return;
    host = document.createElement('browser-limit-timer');
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML =
      '<style>' +
      ':host{all:initial}' +
      '.pill{position:fixed;z-index:2147483647;right:16px;bottom:16px;display:flex;align-items:center;gap:8px;' +
      'font:600 13px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#fff;' +
      'background:rgba(17,24,39,.88);padding:8px 10px 8px 12px;border-radius:999px;box-shadow:0 4px 14px rgba(0,0,0,.25);' +
      'backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);user-select:none}' +
      '.pill.warn{background:rgba(185,28,28,.92)}' +
      '.t{font-variant-numeric:tabular-nums}' +
      'button{all:unset;cursor:pointer;opacity:.7;padding:0 2px;font-size:15px}' +
      'button:hover{opacity:1}' +
      '</style>' +
      '<div class="pill" part="pill"><span>⏳</span><span class="d"></span><span class="t"></span>' +
      '<button title="Ẩn">×</button></div>';
    root.querySelector('.d').textContent = domain;
    label = root.querySelector('.t');
    root.querySelector('button').addEventListener('click', () => {
      hidden = true;
      removePill();
    });
    host._pill = root.querySelector('.pill');
    (document.body || document.documentElement).appendChild(host);
  }

  function removePill() {
    if (host) host.remove();
    host = null;
    label = null;
  }

  function stop() {
    clearInterval(timer);
    timer = null;
    expiresAt = 0;
    removePill();
  }

  function render(domain, showTimer) {
    const left = expiresAt - Date.now();
    if (left <= 0) {
      stop();
      send({ type: 'enforce', url: location.href });
      return;
    }
    if (!showTimer || hidden) return;
    if (!document.documentElement) return;
    ensurePill(domain);
    label.textContent = clock(left);
    host._pill.classList.toggle('warn', left <= 60000);
  }

  async function refresh() {
    const st = await send({ type: 'status', url: location.href });
    if (!st) return;
    clearTimeout(scheduleTimer);
    if (st.blockAt) {
      // Re-check when the next blocking window starts (capped to keep timers sane).
      const wait = Math.min(Math.max(0, st.blockAt - Date.now()) + 300, 6 * 3600 * 1000);
      scheduleTimer = setTimeout(refresh, wait);
    }
    if (st.blocked) {
      stop();
      send({ type: 'enforce', url: location.href });
      return;
    }
    if (!st.expiresAt) {
      stop();
      return;
    }
    expiresAt = st.expiresAt;
    clearInterval(timer);
    const tickFn = () => render(st.domain, st.showTimer);
    tickFn();
    timer = setInterval(tickFn, 1000);
  }

  refresh();

  /* ---- usage tracking: count time while the tab is visible and its window focused ---- */
  const BEAT_MS = 15000;
  let activeSince = 0;

  // One "visit" per page load and per in-page URL change (single-page apps like YouTube).
  let visitId = '';
  let visitUrl = '';
  let visitTitle = '';
  let staleTitle = ''; // previous visit's title: an SPA may not have updated it yet

  function pageUrl() {
    return location.href.split('#')[0];
  }

  function startVisit(reload, inPage) {
    staleTitle = inPage ? visitTitle : '';
    visitId = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    visitUrl = pageUrl();
    visitTitle = inPage && document.title === staleTitle ? '' : document.title;
    send({ type: 'pageview', url: visitUrl, title: visitTitle, visitId, reload: !!reload });
  }

  function checkUrlChange() {
    if (!visitId) return;
    if (pageUrl() !== visitUrl) {
      flush(); // time so far belongs to the previous URL
      startVisit(false, true);
      return;
    }
    const t = document.title;
    if (t && t !== visitTitle && t !== staleTitle) {
      visitTitle = t;
      send({ type: 'visitTitle', visitId, title: t });
    }
  }

  function firstVisit() {
    let reload = false;
    try {
      const nav = performance.getEntriesByType('navigation')[0];
      reload = !!nav && nav.type === 'reload';
    } catch (e) {
      /* old browser */
    }
    startVisit(reload);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', firstVisit, { once: true });
  else firstVisit();
  setInterval(checkUrlChange, 1000);
  window.addEventListener('popstate', checkUrlChange);

  function isActive() {
    return document.visibilityState === 'visible' && document.hasFocus();
  }

  function flush() {
    if (!activeSince) return;
    const now = Date.now();
    const ms = Math.min(now - activeSince, 60000);
    activeSince = isActive() ? now : 0;
    if (ms >= 1000) send({ type: 'heartbeat', url: visitUrl || pageUrl(), ms, visitId, title: visitTitle });
  }

  function onActivity() {
    if (isActive()) {
      if (!activeSince) activeSince = Date.now();
    } else {
      flush();
      activeSince = 0;
    }
  }

  setInterval(() => {
    if (isActive()) {
      if (!activeSince) activeSince = Date.now();
      else flush();
    } else if (activeSince) {
      flush();
      activeSince = 0;
    }
  }, BEAT_MS);
  window.addEventListener('focus', onActivity);
  window.addEventListener('blur', onActivity);
  document.addEventListener('visibilitychange', onActivity);
  window.addEventListener('pagehide', () => {
    flush();
    activeSince = 0;
  });
  onActivity();

  // Back/forward cache restores pages without a new navigation.
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    refresh();
    startVisit(false); // came back via the back/forward cache
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
  // Storage is not readable from content scripts; the background pings us when
  // an unlock/lock or a settings change happens.
  try {
    ext.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === 'refresh') refresh();
    });
  } catch (e) {}
})();
