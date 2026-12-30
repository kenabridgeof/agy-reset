(function () {
  'use strict';

  const Core = window.AgyTimerCore;
  const STORAGE_KEY = 'agy_reset_accounts_v2';
  const PREFS_KEY = 'agy_reset_prefs_v2';

  let accounts = [];
  let prefs = {
    sortBySoonest: true,
    tz: '480', // Default to Beijing Time (UTC+8)
    notifyEnabled: false,
  };

  let activeModalMode = 'date';
  let lastNotifiedCycleById = {};
  let toastTimer = null;

  // DOM refs
  const clockText = document.getElementById('clockText');
  const tzSelect = document.getElementById('tzSelect');
  const sortToggleBtn = document.getElementById('sortToggleBtn');
  const nextResetName = document.getElementById('nextResetName');
  const nextResetCountdown = document.getElementById('nextResetCountdown');
  const nextResetAt = document.getElementById('nextResetAt');
  const readyCount = document.getElementById('readyCount');
  const readyHint = document.getElementById('readyHint');
  const timelineTzHint = document.getElementById('timelineTzHint');
  const weekDaysRow = document.getElementById('weekDaysRow');
  const weekTrack = document.getElementById('weekTrack');
  const weekNowLine = document.getElementById('weekNowLine');
  const cardsContainer = document.getElementById('cardsContainer');
  const addAccountBtn = document.getElementById('addAccountBtn');
  const copySyncBtn = document.getElementById('copySyncBtn');
  const exportIcsBtn = document.getElementById('exportIcsBtn');
  const notifyBtn = document.getElementById('notifyBtn');
  const resetDefaultsBtn = document.getElementById('resetDefaultsBtn');

  // Modal DOM
  const modalBackdrop = document.getElementById('modalBackdrop');
  const modalTitle = document.getElementById('modalTitle');
  const modalCloseBtn = document.getElementById('modalCloseBtn');
  const modalCancelBtn = document.getElementById('modalCancelBtn');
  const accountForm = document.getElementById('accountForm');
  const editId = document.getElementById('editId');
  const editName = document.getElementById('editName');
  const editTier = document.getElementById('editTier');
  const editNote = document.getElementById('editNote');
  const tabDate = document.getElementById('tabDate');
  const tabRemaining = document.getElementById('tabRemaining');
  const panelDate = document.getElementById('panelDate');
  const panelRemaining = document.getElementById('panelRemaining');
  const dateModeHint = document.getElementById('dateModeHint');
  const exactDateTimeInput = document.getElementById('exactDateTimeInput');
  const remDays = document.getElementById('remDays');
  const remHours = document.getElementById('remHours');
  const remMinutes = document.getElementById('remMinutes');
  const deleteAccountBtn = document.getElementById('deleteAccountBtn');
  const toastEl = document.getElementById('toast');

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.add('hidden');
    }, 2600);
  }

  function getSelectedTzOffsetMinutes() {
    if (prefs.tz === 'local') {
      return -new Date().getTimezoneOffset();
    }
    const parsed = Number(prefs.tz);
    return Number.isFinite(parsed) ? parsed : Core.BEIJING_OFFSET_MIN;
  }

  function getTzLabel() {
    if (prefs.tz === '480') return '北京时间 UTC+8';
    if (prefs.tz === '-480') return '太平洋 UTC-8';
    if (prefs.tz === '0') return 'UTC';
    const offsetMin = -new Date().getTimezoneOffset();
    const sign = offsetMin >= 0 ? '+' : '-';
    const hrs = Math.floor(Math.abs(offsetMin) / 60);
    const mins = Math.abs(offsetMin) % 60;
    return '设备时区 UTC' + sign + hrs + (mins ? ':' + String(mins).padStart(2, '0') : '');
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.sortBySoonest === 'boolean') prefs.sortBySoonest = parsed.sortBySoonest;
        if (typeof parsed.tz === 'string') prefs.tz = parsed.tz;
        if (typeof parsed.notifyEnabled === 'boolean') prefs.notifyEnabled = parsed.notifyEnabled;
      }
    } catch (_) {}
    tzSelect.value = prefs.tz;
    updateSortButton();
    updateNotifyButton();
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch (_) {}
  }

  function loadAccounts() {
    const fromHash = Core.decodeStateFromHash(window.location.hash);
    if (fromHash) {
      accounts = fromHash;
      saveAccounts();
      try {
        history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch (_) {}
      showToast('已从同步链接导入 ' + accounts.length + ' 个账号配置');
      return;
    }

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const sanitized = Core.sanitizeAccounts(JSON.parse(raw));
        if (sanitized) {
          accounts = sanitized;
          return;
        }
      }
    } catch (_) {}

    accounts = Core.cloneDefaultAccounts();
  }

  function saveAccounts() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(accounts));
    } catch (_) {}
  }

  function updateSortButton() {
    sortToggleBtn.textContent = prefs.sortBySoonest ? '最快重置优先' : '固定顺序';
  }

  function updateNotifyButton() {
    if (!('Notification' in window)) {
      notifyBtn.textContent = '此浏览器不支持弹窗';
      notifyBtn.disabled = true;
      return;
    }
    if (prefs.notifyEnabled && Notification.permission === 'granted') {
      notifyBtn.textContent = '已开启到点弹窗';
      notifyBtn.classList.add('primary');
    } else {
      notifyBtn.textContent = '开启到点弹窗';
      notifyBtn.classList.remove('primary');
    }
  }

  function tierDisplay(tier) {
    if (tier === 'ultra5x') return 'ULTRA 5X';
    if (tier === 'ultra') return 'ULTRA';
    if (tier === 'free') return 'FREE';
    return 'PRO';
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function shortTag(name) {
    const m = String(name || '').match(/^(AGY\d+)/i);
    if (m) return m[1].toUpperCase();
    return String(name || 'AGY').slice(0, 6);
  }

  function checkResetNotifications(enriched) {
    if (!prefs.notifyEnabled || !('Notification' in window) || Notification.permission !== 'granted') {
      return;
    }
    enriched.forEach(function (entry) {
      const id = entry.account.id;
      const cycleStart = entry.win.cycleStartMs;
      if (lastNotifiedCycleById[id] === undefined) {
        lastNotifiedCycleById[id] = cycleStart;
      } else if (lastNotifiedCycleById[id] !== cycleStart) {
        lastNotifiedCycleById[id] = cycleStart;
        try {
          new Notification(entry.account.name + ' 额度已重置', {
            body: '新周期额度已刷新，可以直接切号使用了。',
          });
        } catch (_) {}
      }
    });
  }

  function renderTimeline(enriched, nowMs, tzOffset) {
    const win7 = Core.getRolling7DayWindow(nowMs, tzOffset);
    timelineTzHint.textContent =
      win7.days[0].label + ' → ' + win7.days[6].label + ' · ' + getTzLabel();

    weekDaysRow.innerHTML = win7.days
      .map(function (d, idx) {
        return '<span>' + (idx === 0 ? '今天 ' + d.label : d.label) + '</span>';
      })
      .join('');

    const nowFrac = Core.getFractionInWindow(nowMs, win7);
    weekNowLine.style.left = (nowFrac * 100).toFixed(2) + '%';

    const oldPins = weekTrack.querySelectorAll('.week-pin');
    oldPins.forEach(function (el) {
      el.remove();
    });

    const positioned = enriched
      .map(function (entry) {
        return {
          entry: entry,
          frac: Core.getFractionInWindow(entry.win.nextResetMs, win7),
        };
      })
      .sort(function (a, b) {
        return a.frac - b.frac;
      });

    positioned.forEach(function (item, idx) {
      const pin = document.createElement('button');
      pin.type = 'button';
      const nearPrev = idx > 0 && Math.abs(item.frac - positioned[idx - 1].frac) < 0.1;
      const rowClass = nearPrev ? (idx % 2 === 0 ? 'row-top' : 'row-bottom') : '';
      pin.className = 'week-pin tier-' + item.entry.account.tier + (rowClass ? ' ' + rowClass : '');
      const pct = Math.min(94, Math.max(6, item.frac * 100));
      pin.style.left = pct.toFixed(2) + '%';
      pin.textContent =
        shortTag(item.entry.account.name) +
        ' ' +
        Core.formatShortDate(item.entry.win.nextResetMs, tzOffset);
      pin.title =
        item.entry.account.name +
        ' · ' +
        Core.formatFullDateTime(item.entry.win.nextResetMs, tzOffset);
      pin.addEventListener('click', function () {
        openEditModal(item.entry.account.id);
      });
      weekTrack.appendChild(pin);
    });
  }

  function render() {
    const nowMs = Date.now();
    const tzOffset = getSelectedTzOffsetMinutes();

    const nowParts = Core.getPartsInOffset(nowMs, tzOffset);
    clockText.textContent =
      nowParts.year +
      '-' +
      String(nowParts.month).padStart(2, '0') +
      '-' +
      String(nowParts.day).padStart(2, '0') +
      ' ' +
      String(nowParts.hour).padStart(2, '0') +
      ':' +
      String(nowParts.minute).padStart(2, '0') +
      ':' +
      String(nowParts.second).padStart(2, '0') +
      ' · ' +
      getTzLabel();

    const enriched = accounts
      .map(function (acc, index) {
        const win = Core.computeCycleWindow(acc.anchorResetIso, nowMs, acc.cycleDays);
        if (!win) return null;
        const depleted = Core.isDepletedInCurrentCycle(acc, win);
        return {
          account: acc,
          index: index,
          win: win,
          depleted: depleted,
        };
      })
      .filter(Boolean);

    checkResetNotifications(enriched);

    const sortedBySoonest = enriched.slice().sort(function (a, b) {
      return a.win.remainingMs - b.win.remainingMs;
    });

    if (sortedBySoonest.length > 0) {
      const soonest = sortedBySoonest[0];
      nextResetName.textContent = soonest.account.name;
      nextResetCountdown.textContent = Core.formatCountdownCompact(soonest.win.remainingMs);
      nextResetAt.textContent =
        '重置日期：' + Core.formatFullDateTime(soonest.win.nextResetMs, tzOffset);
    } else {
      nextResetName.textContent = '无账号';
      nextResetCountdown.textContent = '--';
      nextResetAt.textContent = '点击下方添加账号';
    }

    const readyTotal = enriched.filter(function (e) {
      return !e.depleted;
    }).length;
    readyCount.textContent = readyTotal + ' / ' + enriched.length;
    readyHint.textContent =
      readyTotal === 0 ? '全部已标记用空，等最近号回血' : '点卡片底部可标记本周期已用空';

    renderTimeline(enriched, nowMs, tzOffset);

    const displayList = prefs.sortBySoonest ? sortedBySoonest : enriched;

    cardsContainer.innerHTML = displayList
      .map(function (entry) {
        const acc = entry.account;
        const win = entry.win;
        const isSoon = win.remainingMs <= 12 * Core.HOUR_MS;
        const pct = (win.progress * 100).toFixed(1);
        const cardClass =
          'account-card' + (isSoon ? ' soon' : '') + (entry.depleted ? ' depleted' : '');
        const statusClass = entry.depleted ? 'status-chip depleted' : 'status-chip ready';
        const statusText = entry.depleted ? '● 本周期已用空' : '● 额度可用';

        return (
          '<article class="' +
          cardClass +
          '" data-id="' +
          escapeHtml(acc.id) +
          '">' +
          '  <div class="card-top">' +
          '    <div class="card-title-wrap">' +
          '      <div class="card-name-row">' +
          '        <h3 class="card-name">' +
          escapeHtml(acc.name) +
          '</h3>' +
          '        <span class="badge ' +
          escapeHtml(acc.tier) +
          '">' +
          tierDisplay(acc.tier) +
          '</span>' +
          '      </div>' +
          (acc.note ? '      <div class="card-note">' + escapeHtml(acc.note) + '</div>' : '') +
          '    </div>' +
          '    <button class="mini-btn" type="button" data-action="edit" data-id="' +
          escapeHtml(acc.id) +
          '">校准</button>' +
          '  </div>' +
          '  <div class="reset-date-banner">' +
          '    <span class="reset-date-label">重置日期</span>' +
          '    <strong class="reset-date-value mono">' +
          Core.formatFullDateTime(win.nextResetMs, tzOffset) +
          '</strong>' +
          '  </div>' +
          '  <div class="countdown-block">' +
          '    <div class="countdown-value mono">' +
          Core.formatCountdownCompact(win.remainingMs) +
          '</div>' +
          '    <span class="countdown-tag">' +
          (isSoon ? '即将重置' : '剩余倒计时') +
          '</span>' +
          '  </div>' +
          '  <div class="progress-track" title="本周期进度 ' +
          pct +
          '%">' +
          '    <div class="progress-fill" style="width:' +
          pct +
          '%"></div>' +
          '  </div>' +
          '  <div class="meta-row">' +
          '    <span>下轮日期：<span class="mono">' +
          Core.formatShortDateTime(win.followingResetMs, tzOffset) +
          '</span></span>' +
          '    <span>周期：' +
          acc.cycleDays +
          ' 天</span>' +
          '  </div>' +
          '  <div class="card-footer">' +
          '    <button class="' +
          statusClass +
          '" type="button" data-action="toggle-depleted" data-id="' +
          escapeHtml(acc.id) +
          '">' +
          statusText +
          '</button>' +
          '    <span class="cycle-label">' +
          getTzLabel() +
          '</span>' +
          '  </div>' +
          '</article>'
        );
      })
      .join('');
  }

  function setModalMode(mode) {
    activeModalMode = mode;
    const isDate = mode === 'date';
    tabDate.classList.toggle('active', isDate);
    tabRemaining.classList.toggle('active', !isDate);
    panelDate.classList.toggle('hidden', !isDate);
    panelRemaining.classList.toggle('hidden', isDate);
  }

  function openEditModal(accountId) {
    const nowMs = Date.now();
    const tzOffset = getSelectedTzOffsetMinutes();
    const acc = accountId
      ? accounts.find(function (a) {
          return a.id === accountId;
        })
      : null;

    dateModeHint.textContent =
      '直接填该账号下一次重置的具体日期与时间（' + getTzLabel() + '）：';

    if (acc) {
      modalTitle.textContent = '校准 · ' + acc.name;
      editId.value = acc.id;
      editName.value = acc.name;
      editTier.value = acc.tier;
      editNote.value = acc.note || '';
      deleteAccountBtn.classList.remove('hidden');

      const win = Core.computeCycleWindow(acc.anchorResetIso, nowMs, acc.cycleDays);
      if (win) {
        exactDateTimeInput.value = Core.formatDateTimeInput(win.nextResetMs, tzOffset);
        const split = Core.splitDuration(win.remainingMs);
        remDays.value = split.days;
        remHours.value = split.hours;
        remMinutes.value = split.minutes;
      }
    } else {
      modalTitle.textContent = '添加新账号';
      editId.value = '';
      editName.value = 'AGY' + (accounts.length + 1) + '-pro';
      editTier.value = 'pro';
      editNote.value = '';
      exactDateTimeInput.value = Core.formatDateTimeInput(nowMs + 7 * Core.DAY_MS, tzOffset);
      remDays.value = 6;
      remHours.value = 23;
      remMinutes.value = 0;
      deleteAccountBtn.classList.add('hidden');
    }

    setModalMode('date');
    modalBackdrop.classList.remove('hidden');
    editName.focus();
  }

  function closeModal() {
    modalBackdrop.classList.add('hidden');
  }

  cardsContainer.addEventListener('click', function (e) {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const id = btn.getAttribute('data-id');
    const action = btn.getAttribute('data-action');
    const acc = accounts.find(function (a) {
      return a.id === id;
    });
    if (!acc) return;

    if (action === 'edit') {
      openEditModal(id);
    } else if (action === 'toggle-depleted') {
      const win = Core.computeCycleWindow(acc.anchorResetIso, Date.now(), acc.cycleDays);
      if (!win) return;
      if (Core.isDepletedInCurrentCycle(acc, win)) {
        acc.depletedCycleStartMs = null;
        showToast(acc.name + ' 已恢复为可用状态');
      } else {
        acc.depletedCycleStartMs = win.cycleStartMs;
        showToast(acc.name + ' 已标记本周期用空，重置时自动翻绿');
      }
      saveAccounts();
      render();
    }
  });

  tzSelect.addEventListener('change', function () {
    prefs.tz = tzSelect.value;
    savePrefs();
    render();
  });

  sortToggleBtn.addEventListener('click', function () {
    prefs.sortBySoonest = !prefs.sortBySoonest;
    savePrefs();
    updateSortButton();
    render();
  });

  addAccountBtn.addEventListener('click', function () {
    openEditModal(null);
  });

  tabDate.addEventListener('click', function () {
    setModalMode('date');
  });

  tabRemaining.addEventListener('click', function () {
    setModalMode('remaining');
  });

  modalCloseBtn.addEventListener('click', closeModal);
  modalCancelBtn.addEventListener('click', closeModal);
  modalBackdrop.addEventListener('click', function (e) {
    if (e.target === modalBackdrop) closeModal();
  });

  accountForm.addEventListener('submit', function (e) {
    e.preventDefault();
    const nowMs = Date.now();
    const tzOffset = getSelectedTzOffsetMinutes();
    const name = editName.value.trim();
    if (!name) return;

    let newAnchorIso;
    if (activeModalMode === 'date') {
      newAnchorIso = Core.computeAnchorFromDateTimeLocal(exactDateTimeInput.value, tzOffset);
    } else {
      newAnchorIso = Core.computeAnchorFromRemaining(
        nowMs,
        remDays.value,
        remHours.value,
        remMinutes.value
      );
    }

    if (!newAnchorIso) {
      showToast('日期或时间输入无效，请检查');
      return;
    }

    const existingId = editId.value;
    if (existingId) {
      const acc = accounts.find(function (a) {
        return a.id === existingId;
      });
      if (acc) {
        acc.name = name;
        acc.tier = editTier.value;
        acc.note = editNote.value.trim();
        acc.anchorResetIso = newAnchorIso;
      }
      showToast('已更新 ' + name);
    } else {
      accounts.push({
        id: 'acc_' + Date.now().toString(36),
        name: name,
        tier: editTier.value,
        anchorResetIso: newAnchorIso,
        cycleDays: 7,
        note: editNote.value.trim(),
        depletedCycleStartMs: null,
      });
      showToast('已添加 ' + name);
    }

    saveAccounts();
    closeModal();
    render();
  });

  deleteAccountBtn.addEventListener('click', function () {
    const id = editId.value;
    if (!id) return;
    accounts = accounts.filter(function (a) {
      return a.id !== id;
    });
    saveAccounts();
    closeModal();
    render();
    showToast('已删除账号');
  });

  copySyncBtn.addEventListener('click', function () {
    const hash = Core.encodeStateToHash(accounts);
    const baseUrl = window.location.origin + window.location.pathname;
    const syncUrl = baseUrl + '#' + hash;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(syncUrl)
        .then(function () {
          showToast('已复制同步链接，发到手机浏览器打开即可同步');
        })
        .catch(function () {
          window.prompt('复制以下同步链接发送到手机：', syncUrl);
        });
    } else {
      window.prompt('复制以下同步链接发送到手机：', syncUrl);
    }
  });

  exportIcsBtn.addEventListener('click', function () {
    const ics = Core.generateIcsCalendar(accounts, Date.now());
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'agy-reset-schedule.ics';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
    showToast('已下载 .ics 日历文件，导入手机日历即可准点提醒');
  });

  notifyBtn.addEventListener('click', function () {
    if (!('Notification' in window)) return;
    if (prefs.notifyEnabled && Notification.permission === 'granted') {
      prefs.notifyEnabled = false;
      savePrefs();
      updateNotifyButton();
      showToast('已关闭网页到点弹窗');
      return;
    }
    Notification.requestPermission().then(function (perm) {
      if (perm === 'granted') {
        prefs.notifyEnabled = true;
        savePrefs();
        updateNotifyButton();
        showToast('已开启：页面打开期间账号重置会自动弹窗');
      } else {
        showToast('浏览器未授予通知权限');
      }
    });
  });

  resetDefaultsBtn.addEventListener('click', function () {
    if (!window.confirm('确认恢复为初始的 4 个 AGY 账号配置？')) return;
    accounts = Core.cloneDefaultAccounts();
    saveAccounts();
    render();
    showToast('已恢复默认 4 个账号');
  });

  loadPrefs();
  loadAccounts();
  render();
  setInterval(render, 1000);
})();
