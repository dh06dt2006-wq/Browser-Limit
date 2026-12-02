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
    const tab = await ext.tabs.getCurrent();
    ext.tabs.update(tab.id, { url: target });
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
    const res = await ext.runtime.sendMessage({ type: 'adminUnlock', password: $('password').value });
    $('password').value = '';
    if (res && res.ok) return go();
    if (res && res.error === 'wrong_password') $('error').textContent = 'Sai mật khẩu. Còn ' + res.attemptsLeft + ' lần thử.';
    else if (res && res.error === 'locked_out') lockedOut(res.until);
    else $('error').textContent = 'Có lỗi xảy ra (' + (res ? res.error : 'internal') + ').';
  });

  (async () => {
    const info = await ext.runtime.sendMessage({ type: 'guardInfo' });
    if (!info) return;
    $('mins').textContent = info.adminMinutes;
    if (!info.guarded) return go();
    if (info.lockedOutUntil) lockedOut(info.lockedOutUntil);
  })();
})();
