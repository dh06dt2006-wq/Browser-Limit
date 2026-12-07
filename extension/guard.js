'use strict';
(function () {
  const ext = globalThis.browser || globalThis.chrome;
  const $ = (id) => document.getElementById(id);
  const requested = new URLSearchParams(location.search).get('url') || '';
  // Only ever send the user on to a browser management page.
  const target = BL.isManagementPage(requested) ? requested : '';
  let lockoutTimer = null;

  $('target').textContent = target;

  async function go() {
    if (!target) return;
    try {
      const tab = await ext.tabs.getCurrent();
      await ext.tabs.update(tab.id, { url: target });
    } catch (e) {
      // Firefox does not let extensions open privileged pages (about:addons...).
      $('form').classList.add('hidden');
      $('opened').classList.remove('hidden');
      $('openedUrl').textContent = target;
    }
  }

  function lockedOut(until) {
    clearInterval(lockoutTimer);
    $('form').classList.add('hidden');
    $('lockedOut').classList.remove('hidden');
    const tick = () => {
      const left = until - Date.now();
      if (left <= 0) {
        clearInterval(lockoutTimer);
        $('form').classList.remove('hidden');
        $('lockedOut').classList.add('hidden');
        return;
      }
      $('lockoutClock').textContent = BL.formatClock(left);
    };
    tick();
    lockoutTimer = setInterval(tick, 1000);
  }

  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('error').textContent = '';
    const res = await ext.runtime.sendMessage({ type: 'adminUnlock', password: $('password').value, code: $('code').value.trim() });
    $('code').value = '';
    if (res && res.ok) return go();
    if (!(res && res.error === 'code_required')) $('password').value = '';
    if (res && res.error === 'locked_out') return lockedOut(res.until);
    $('error').textContent = BL.authError(res);
    if (res && res.error === 'code_required') {
      $('codeBox').classList.remove('hidden');
      $('code').focus();
    }
  });

  (async () => {
    const info = await ext.runtime.sendMessage({ type: 'guardInfo' });
    if (!info) return;
    $('mins').textContent = info.adminMinutes;
    $('codeBox').classList.toggle('hidden', !info.totp);
    if (!info.guarded) return go();
    if (info.lockedOutUntil) lockedOut(info.lockedOutUntil);
  })();
})();
