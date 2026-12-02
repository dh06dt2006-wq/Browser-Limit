/*
 * Shows a warning in extension pages when the browser hasn't allowed this
 * extension in incognito/private windows (only the user can switch that on).
 * Usage: <div id="incognitoBanner" class="hidden"></div> + this script after lib.js.
 */
'use strict';
(function () {
  const ext = globalThis.browser || globalThis.chrome;
  const box = document.getElementById('incognitoBanner');
  if (!box || !ext.extension || typeof ext.extension.isAllowedIncognitoAccess !== 'function') return;

  Promise.resolve(ext.extension.isAllowedIncognitoAccess()).then((allowed) => {
    if (allowed) return;
    const help = BL.incognitoHelp(ext.runtime.id, ext.runtime.getURL(''), navigator.userAgent);
    box.textContent = '';
    const title = document.createElement('div');
    title.className = 'banner-title';
    title.textContent = '⚠️ Chưa bật chạy ở chế độ ẩn danh';
    const text = document.createElement('div');
    text.textContent = 'Cửa sổ ẩn danh/riêng tư sẽ KHÔNG bị chặn. ' + help.steps;
    box.append(title, text);
    if (help.url) {
      const btn = document.createElement('button');
      btn.className = 'small';
      btn.textContent = 'Mở cài đặt ' + help.browser;
      btn.addEventListener('click', () => {
        ext.tabs.create({ url: help.url });
        if (document.body.dataset.popup) window.close();
      });
      box.appendChild(btn);
    }
    box.classList.remove('hidden');
  });
})();
