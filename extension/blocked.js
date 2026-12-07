'use strict';
(function () {
  const ext = globalThis.browser || globalThis.chrome;
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const domain = BL.normalizeDomain(params.get('domain'));
  const targetUrl = BL.safeReturnUrl(params.get('url') || '', domain);

  let info = null;
  let chosen = 0;
  let lockoutTimer = null;
  let scheduleTimer = null;

  $('domain').textContent = domain || '(không rõ)';
  const fullHost = BL.hostFromUrl(targetUrl);
  if (fullHost && fullHost.replace(/^www\./, '') !== domain) {
    $('host').textContent = fullHost;
    $('host').classList.remove('hidden');
  }
  document.title = domain + ' bị chặn – Browser Limit';

  function show(id) {
    ['notConfigured', 'limitReached', 'lockedOut', 'form'].forEach((x) => $(x).classList.toggle('hidden', x !== id));
  }

  function maxMinutes() {
    let max = info.maxSessionMin;
    if (info.remainingTodayMs !== null) max = Math.min(max, Math.floor(info.remainingTodayMs / 60000));
    return Math.max(1, max);
  }

  function renderPresets() {
    const max = maxMinutes();
    const box = $('presets');
    box.textContent = '';
    let options = info.presets.filter((p) => p <= max);
    if (!options.length) options = [max];
    if (!options.includes(chosen)) chosen = options.includes(15) ? 15 : options[0];
    for (const p of options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (p === chosen ? ' active' : '');
      b.textContent = BL.formatMinutes(p);
      b.addEventListener('click', () => {
        chosen = p;
        $('custom').value = '';
        renderPresets();
      });
      box.appendChild(b);
    }
    $('custom').max = String(max);
    $('maxHint').textContent = 'tối đa ' + BL.formatMinutes(max);
  }

  function startLockoutClock(until) {
    clearInterval(lockoutTimer);
    show('lockedOut');
    const tick = () => {
      const left = until - Date.now();
      if (left <= 0) {
        clearInterval(lockoutTimer);
        refresh();
        return;
      }
      $('lockoutClock').textContent = BL.formatClock(left);
    };
    tick();
    lockoutTimer = setInterval(tick, 1000);
  }

  async function refresh() {
    info = await ext.runtime.sendMessage({ type: 'blockedInfo', domain });
    if (!info) return;
    if (info.unlockedUntil) {
      location.replace(targetUrl);
      return;
    }
    if (!info.configured) return show('notConfigured');
    if (!info.listed || !info.blockedNow) {
      // Removed from the list, or outside its blocking schedule.
      location.replace(targetUrl);
      return;
    }
    clearTimeout(scheduleTimer);
    const why = info.via === 'allowlist' ? 'Chế độ “Chỉ cho phép”: trang này không có trong danh sách được phép. ' : '';
    if (info.scheduleEndsAt) {
      $('scheduleNote').textContent = why + 'Chặn theo lịch đến ' + BL.formatWhen(info.scheduleEndsAt, Date.now()) + '.';
      scheduleTimer = setTimeout(refresh, Math.min(info.scheduleEndsAt - Date.now() + 500, 6 * 3600 * 1000));
    } else {
      $('scheduleNote').textContent = why;
    }
    if (info.remainingTodayMs !== null) {
      $('quota').textContent =
        'Giới hạn ' + BL.formatMinutes(info.dailyLimitMin) + '/ngày · còn lại ' +
        BL.formatMinutes(Math.floor(info.remainingTodayMs / 60000));
      if (info.remainingTodayMs < 60000) return show('limitReached');
    } else {
      $('quota').textContent = '';
    }
    if (info.lockedOutUntil) return startLockoutClock(info.lockedOutUntil);
    show('form');
    $('codeBox').classList.toggle('hidden', !info.totp);
    renderPresets();
    renderAllowBox();
  }

  $('openOptions').addEventListener('click', () => ext.runtime.openOptionsPage());

  function renderAllowBox() {
    const byAllowlist = info.via === 'allowlist';
    const hostDiffers = byAllowlist && fullHost && BL.normalizeDomain(fullHost) !== domain;
    $('allowSummary').textContent = byAllowlist ? 'Thêm vào danh sách cho phép' : 'Bỏ chặn trang này vĩnh viễn';
    $('allowHelp').textContent = byAllowlist
      ? 'Nhập mật khẩu ở trên. Trang sẽ được vào tự do, không giới hạn thời gian.'
      : 'Nhập mật khẩu ở trên. ' + domain + ' sẽ bị xoá khỏi danh sách chặn.';
    $('scopeBox').classList.toggle('hidden', !hostDiffers);
    if (hostDiffers) {
      $('scopeHost').textContent = BL.normalizeDomain(fullHost);
      $('scopeDomain').textContent = domain;
    }
    $('allowBtn').textContent = byAllowlist ? 'Thêm vào danh sách cho phép' : 'Xoá khỏi danh sách chặn';
  }

  function showError(res) {
    const err = res ? res.error : 'internal';
    if (err === 'locked_out') {
      startLockoutClock(res.until);
    } else if (err === 'daily_limit') {
      show('limitReached');
    } else {
      $('error').textContent = BL.authError(res);
      if (err === 'code_required') {
        $('codeBox').classList.remove('hidden');
        $('code').focus();
      }
    }
  }

  $('allowBtn').addEventListener('click', async () => {
    $('error').textContent = '';
    if (!$('password').value) {
      $('error').textContent = 'Nhập mật khẩu trước.';
      $('password').focus();
      return;
    }
    const scopeInput = document.querySelector('input[name="scope"]:checked');
    $('allowBtn').disabled = true;
    const res = await ext.runtime.sendMessage({
      type: 'allowSite',
      domain,
      url: targetUrl,
      scope: $('scopeBox').classList.contains('hidden') ? 'domain' : scopeInput.value,
      password: $('password').value,
      code: $('code').value.trim(),
    });
    $('allowBtn').disabled = false;
    $('password').value = '';
    $('code').value = '';
    if (res && res.ok) {
      location.replace(res.url);
      return;
    }
    showError(res);
  });

  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('error').textContent = '';
    const custom = parseInt($('custom').value, 10);
    const minutes = custom > 0 ? Math.min(custom, maxMinutes()) : chosen;
    $('unlockBtn').disabled = true;
    const res = await ext.runtime.sendMessage({
      type: 'unlock',
      domain,
      password: $('password').value,
      code: $('code').value.trim(),
      minutes,
      url: targetUrl,
    });
    $('unlockBtn').disabled = false;
    if (!(res && res.error === 'code_required')) $('password').value = '';
    $('code').value = '';
    if (res && res.ok) {
      location.replace(res.url);
      return;
    }
    showError(res);
  });

  // Another tab unlocked this site, or settings changed.
  ext.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.config || (changes.state && !$('form').contains(document.activeElement)))) {
      refresh();
    }
  });

  refresh();
})();
