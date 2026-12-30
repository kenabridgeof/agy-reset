(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AgyTimerCore = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY_MS = 24 * 60 * 60 * 1000;
  const HOUR_MS = 60 * 60 * 1000;
  const MIN_MS = 60 * 1000;
  const BEIJING_OFFSET_MIN = 480; // UTC+8

  // Baseline observation time: 2026-12-30 23:49 UTC+8 (2026-12-30T15:49:00Z)
  // User-reported remaining durations:
  //   AGY1-ultra5x: +3d 23h -> 2027-01-03 22:49 UTC+8 (2027-01-03T14:49:00Z)
  //   AGY2-pro:     +5h 14m -> 2026-12-31 05:03 UTC+8 (2026-12-30T21:03:00Z)
  //   AGY3-pro:     +2d 2h  -> 2027-01-02 01:49 UTC+8 (2027-01-01T17:49:00Z)
  //   AGY4-pro:     +1d 17h -> 2027-01-01 16:49 UTC+8 (2027-01-01T08:49:00Z)
  const DEFAULT_ACCOUNTS = [
    {
      id: 'agy1',
      name: 'AGY1-ultra5x',
      tier: 'ultra5x',
      anchorResetIso: '2027-01-03T14:49:00Z',
      cycleDays: 7,
      note: '',
      depletedCycleStartMs: null,
    },
    {
      id: 'agy2',
      name: 'AGY2-pro',
      tier: 'pro',
      anchorResetIso: '2026-12-30T21:03:00Z',
      cycleDays: 7,
      note: '',
      depletedCycleStartMs: null,
    },
    {
      id: 'agy3',
      name: 'AGY3-pro',
      tier: 'pro',
      anchorResetIso: '2027-01-01T17:49:00Z',
      cycleDays: 7,
      note: '',
      depletedCycleStartMs: null,
    },
    {
      id: 'agy4',
      name: 'AGY4-pro',
      tier: 'pro',
      anchorResetIso: '2027-01-01T08:49:00Z',
      cycleDays: 7,
      note: '',
      depletedCycleStartMs: null,
    },
  ];

  function cloneDefaultAccounts() {
    return DEFAULT_ACCOUNTS.map(function (acc) {
      return Object.assign({}, acc);
    });
  }

  function computeCycleWindow(anchorResetIso, nowMs, cycleDays) {
    const days = Number.isFinite(cycleDays) && cycleDays > 0 ? cycleDays : 7;
    const cycleMs = days * DAY_MS;
    const anchorMs = Date.parse(anchorResetIso);
    if (!Number.isFinite(anchorMs) || !Number.isFinite(nowMs)) {
      return null;
    }

    const elapsedSinceAnchor = nowMs - anchorMs;
    const k = Math.floor(elapsedSinceAnchor / cycleMs);
    const cycleStartMs = anchorMs + k * cycleMs;
    const nextResetMs = cycleStartMs + cycleMs;
    const followingResetMs = nextResetMs + cycleMs;
    const remainingMs = Math.max(0, nextResetMs - nowMs);
    const progress = Math.min(1, Math.max(0, (nowMs - cycleStartMs) / cycleMs));

    return {
      cycleStartMs: cycleStartMs,
      nextResetMs: nextResetMs,
      followingResetMs: followingResetMs,
      remainingMs: remainingMs,
      cycleMs: cycleMs,
      progress: progress,
    };
  }

  function isDepletedInCurrentCycle(account, cycleWindow) {
    if (!account || !cycleWindow) return false;
    return (
      typeof account.depletedCycleStartMs === 'number' &&
      account.depletedCycleStartMs === cycleWindow.cycleStartMs
    );
  }

  function splitDuration(ms) {
    const clamped = Math.max(0, Math.floor(ms / 1000));
    const days = Math.floor(clamped / 86400);
    const hours = Math.floor((clamped % 86400) / 3600);
    const minutes = Math.floor((clamped % 3600) / 60);
    const seconds = clamped % 60;
    return { days: days, hours: hours, minutes: minutes, seconds: seconds };
  }

  function pad2(n) {
    return String(Math.floor(Math.abs(n))).padStart(2, '0');
  }

  function formatCountdownCompact(ms) {
    const p = splitDuration(ms);
    if (p.days > 0) {
      return p.days + '天 ' + pad2(p.hours) + '时 ' + pad2(p.minutes) + '分 ' + pad2(p.seconds) + '秒';
    }
    if (p.hours > 0) {
      return p.hours + '时 ' + pad2(p.minutes) + '分 ' + pad2(p.seconds) + '秒';
    }
    return p.minutes + '分 ' + pad2(p.seconds) + '秒';
  }

  function computeAnchorFromRemaining(nowMs, days, hours, minutes) {
    const d = Math.max(0, Number(days) || 0);
    const h = Math.max(0, Number(hours) || 0);
    const m = Math.max(0, Number(minutes) || 0);
    const targetMs = nowMs + d * DAY_MS + h * HOUR_MS + m * MIN_MS;
    if (!Number.isFinite(targetMs)) return null;
    const roundedMs = Math.floor(targetMs / 1000) * 1000;
    return new Date(roundedMs).toISOString();
  }

  // Parse wall-clock "YYYY-MM-DDTHH:mm" in a given offset (default Beijing UTC+8) -> UTC ISO
  function computeAnchorFromDateTimeLocal(dateTimeStr, tzOffsetMinutes) {
    if (typeof dateTimeStr !== 'string') return null;
    const m = dateTimeStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const hour = Number(m[4]);
    const minute = Number(m[5]);
    const second = m[6] ? Number(m[6]) : 0;

    const offsetMin =
      typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)
        ? tzOffsetMinutes
        : BEIJING_OFFSET_MIN;
    const pseudoUtcMs = Date.UTC(year, month - 1, day, hour, minute, second, 0);
    const utcMs = pseudoUtcMs - offsetMin * MIN_MS;
    if (!Number.isFinite(utcMs)) return null;
    return new Date(utcMs).toISOString();
  }

  function getPartsInOffset(utcMs, tzOffsetMinutes) {
    const offsetMin =
      typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)
        ? tzOffsetMinutes
        : BEIJING_OFFSET_MIN;
    const d = new Date(utcMs + offsetMin * MIN_MS);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      weekday: d.getUTCDay(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds(),
      offsetMin: offsetMin,
    };
  }

  function formatFullDateTime(utcMs, tzOffsetMinutes) {
    const p = getPartsInOffset(utcMs, tzOffsetMinutes);
    return (
      p.year +
      '-' +
      pad2(p.month) +
      '-' +
      pad2(p.day) +
      ' ' +
      pad2(p.hour) +
      ':' +
      pad2(p.minute)
    );
  }

  function formatDateTimeInput(utcMs, tzOffsetMinutes) {
    const p = getPartsInOffset(utcMs, tzOffsetMinutes);
    return (
      p.year +
      '-' +
      pad2(p.month) +
      '-' +
      pad2(p.day) +
      'T' +
      pad2(p.hour) +
      ':' +
      pad2(p.minute)
    );
  }

  function formatShortDate(utcMs, tzOffsetMinutes) {
    const p = getPartsInOffset(utcMs, tzOffsetMinutes);
    return pad2(p.month) + '/' + pad2(p.day);
  }

  function formatShortDateTime(utcMs, tzOffsetMinutes) {
    const p = getPartsInOffset(utcMs, tzOffsetMinutes);
    return pad2(p.month) + '-' + pad2(p.day) + ' ' + pad2(p.hour) + ':' + pad2(p.minute);
  }

  // Rolling 7-day calendar window starting at 00:00 of "today" in the selected timezone
  function getRolling7DayWindow(nowMs, tzOffsetMinutes) {
    const offsetMin =
      typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)
        ? tzOffsetMinutes
        : BEIJING_OFFSET_MIN;
    const p = getPartsInOffset(nowMs, offsetMin);
    const startPseudoUtcMs = Date.UTC(p.year, p.month - 1, p.day, 0, 0, 0, 0);
    const startUtcMs = startPseudoUtcMs - offsetMin * MIN_MS;
    const spanMs = 7 * DAY_MS;
    const days = [];
    for (let i = 0; i < 7; i++) {
      const dayUtcMs = startUtcMs + i * DAY_MS;
      days.push({
        label: formatShortDate(dayUtcMs, offsetMin),
        utcMs: dayUtcMs,
      });
    }
    return {
      startUtcMs: startUtcMs,
      endUtcMs: startUtcMs + spanMs,
      spanMs: spanMs,
      days: days,
    };
  }

  function getFractionInWindow(utcMs, windowInfo) {
    if (!windowInfo || windowInfo.spanMs <= 0) return 0;
    const raw = (utcMs - windowInfo.startUtcMs) / windowInfo.spanMs;
    return Math.min(1, Math.max(0, raw));
  }

  function encodeStateToHash(accounts) {
    const compact = accounts.map(function (a) {
      return {
        i: a.id,
        n: a.name,
        t: a.tier,
        a: a.anchorResetIso,
        c: a.cycleDays || 7,
        o: a.note || '',
        d: a.depletedCycleStartMs || null,
      };
    });
    const json = JSON.stringify({ v: 1, l: compact });
    let bytes;
    if (typeof TextEncoder !== 'undefined') {
      bytes = new TextEncoder().encode(json);
    } else {
      bytes = Buffer.from(json, 'utf8');
    }
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const b64 =
      typeof btoa === 'function'
        ? btoa(binary)
        : Buffer.from(bytes).toString('base64');
    return 'cfg=' + b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeStateFromHash(hashStr) {
    if (!hashStr || typeof hashStr !== 'string') return null;
    const cleaned = hashStr.replace(/^#/, '');
    const match = cleaned.match(/(?:^|&)cfg=([A-Za-z0-9_-]+)/);
    if (!match) return null;

    let b64 = match[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4 !== 0) b64 += '=';

    let json;
    try {
      if (typeof atob === 'function') {
        const binary = atob(b64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        json = new TextDecoder().decode(bytes);
      } else {
        json = Buffer.from(b64, 'base64').toString('utf8');
      }
      const parsed = JSON.parse(json);
      if (!parsed || !Array.isArray(parsed.l) || parsed.l.length === 0) {
        return null;
      }
      return sanitizeAccounts(
        parsed.l.map(function (item, idx) {
          return {
            id: typeof item.i === 'string' && item.i ? item.i : 'acc_' + idx,
            name: typeof item.n === 'string' && item.n ? item.n : 'AGY-' + (idx + 1),
            tier: item.t === 'ultra5x' || item.t === 'ultra' ? item.t : 'pro',
            anchorResetIso: item.a,
            cycleDays: Number(item.c) > 0 ? Number(item.c) : 7,
            note: typeof item.o === 'string' ? item.o : '',
            depletedCycleStartMs: typeof item.d === 'number' ? item.d : null,
          };
        })
      );
    } catch (_) {
      return null;
    }
  }

  function sanitizeAccounts(list) {
    if (!Array.isArray(list)) return null;
    const out = [];
    for (let i = 0; i < list.length && out.length < 20; i++) {
      const item = list[i];
      if (!item || typeof item !== 'object') continue;
      const anchorMs = Date.parse(item.anchorResetIso);
      if (!Number.isFinite(anchorMs)) continue;
      out.push({
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim().slice(0, 40)
            : 'acc_' + i,
        name:
          typeof item.name === 'string' && item.name.trim()
            ? item.name.trim().slice(0, 60)
            : 'AGY-' + (i + 1),
        tier:
          item.tier === 'ultra5x' || item.tier === 'ultra' || item.tier === 'free'
            ? item.tier
            : 'pro',
        anchorResetIso: new Date(anchorMs).toISOString(),
        cycleDays:
          Number.isFinite(Number(item.cycleDays)) && Number(item.cycleDays) >= 1
            ? Math.min(365, Math.round(Number(item.cycleDays)))
            : 7,
        note: typeof item.note === 'string' ? item.note.slice(0, 120) : '',
        depletedCycleStartMs:
          typeof item.depletedCycleStartMs === 'number' &&
          Number.isFinite(item.depletedCycleStartMs)
            ? item.depletedCycleStartMs
            : null,
      });
    }
    return out.length > 0 ? out : null;
  }

  function formatIcsUtc(ms) {
    const d = new Date(ms);
    return (
      d.getUTCFullYear() +
      pad2(d.getUTCMonth() + 1) +
      pad2(d.getUTCDate()) +
      'T' +
      pad2(d.getUTCHours()) +
      pad2(d.getUTCMinutes()) +
      pad2(d.getUTCSeconds()) +
      'Z'
    );
  }

  function escapeIcsText(str) {
    return String(str || '')
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  }

  function generateIcsCalendar(accounts, nowMs) {
    const stamp = formatIcsUtc(nowMs);
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//AGY Reset Tracker//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:AGY 额度重置提醒',
    ];

    accounts.forEach(function (acc) {
      const win = computeCycleWindow(acc.anchorResetIso, nowMs, acc.cycleDays);
      if (!win) return;
      const start = formatIcsUtc(win.nextResetMs);
      const end = formatIcsUtc(win.nextResetMs + 15 * MIN_MS);
      const freq =
        acc.cycleDays === 7
          ? 'FREQ=WEEKLY'
          : 'FREQ=DAILY;INTERVAL=' + (acc.cycleDays || 7);
      const summary = acc.name + ' 额度重置';
      const desc = acc.note
        ? acc.name + ' (' + acc.tier + ') 周期重置。备注：' + acc.note
        : acc.name + ' (' + acc.tier + ') 周期重置。';

      lines.push('BEGIN:VEVENT');
      lines.push('UID:agy-reset-' + acc.id + '@local');
      lines.push('DTSTAMP:' + stamp);
      lines.push('DTSTART:' + start);
      lines.push('DTEND:' + end);
      lines.push('RRULE:' + freq);
      lines.push('SUMMARY:' + escapeIcsText(summary));
      lines.push('DESCRIPTION:' + escapeIcsText(desc));
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push('DESCRIPTION:' + escapeIcsText(summary));
      lines.push('TRIGGER:-PT5M');
      lines.push('END:VALARM');
      lines.push('END:VEVENT');
    });

    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  }

  return {
    DAY_MS: DAY_MS,
    HOUR_MS: HOUR_MS,
    MIN_MS: MIN_MS,
    BEIJING_OFFSET_MIN: BEIJING_OFFSET_MIN,
    DEFAULT_ACCOUNTS: DEFAULT_ACCOUNTS,
    cloneDefaultAccounts: cloneDefaultAccounts,
    computeCycleWindow: computeCycleWindow,
    isDepletedInCurrentCycle: isDepletedInCurrentCycle,
    splitDuration: splitDuration,
    formatCountdownCompact: formatCountdownCompact,
    computeAnchorFromRemaining: computeAnchorFromRemaining,
    computeAnchorFromDateTimeLocal: computeAnchorFromDateTimeLocal,
    getPartsInOffset: getPartsInOffset,
    formatFullDateTime: formatFullDateTime,
    formatDateTimeInput: formatDateTimeInput,
    formatShortDate: formatShortDate,
    formatShortDateTime: formatShortDateTime,
    getRolling7DayWindow: getRolling7DayWindow,
    getFractionInWindow: getFractionInWindow,
    encodeStateToHash: encodeStateToHash,
    decodeStateFromHash: decodeStateFromHash,
    sanitizeAccounts: sanitizeAccounts,
    generateIcsCalendar: generateIcsCalendar,
  };
}));
