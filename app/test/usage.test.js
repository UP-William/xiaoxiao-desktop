'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  UsageTracker,
  addDays,
  appKey,
  appLabel,
  appType,
  dateKeyFromDate,
  isSystemShell,
  normalizeUsage,
} = require('../src/usage');

const NOW = new Date(2026, 11, 16, 10, 0, 0).getTime();

function proc(overrides = {}) {
  return {
    name: 'Code.exe',
    path: 'C:\\Program Files\\Microsoft VS Code\\Code.exe',
    display: 'Visual Studio Code',
    title: 'widget.js',
    ...overrides,
  };
}

function makeTracker() {
  return new UsageTracker({
    data: null,
    selfPath: 'C:\\Program Files\\ProgramDesktop\\程序小桌面.exe',
    idleThresholdMs: 60_000,
    maxSampleGapMs: 10_000,
  });
}

test('metadata helpers prefer clean display labels and keep process identity', () => {
  assert.equal(appKey(proc()), 'code.exe|c:\\program files\\microsoft vs code\\code.exe');
  assert.equal(appKey({ name: '', path: 'x' }), null);
  assert.equal(appLabel(proc()), 'VS Code');
  assert.equal(appLabel({ name: 'weixin.exe', display: 'Weixin' }), '微信');
  assert.equal(appLabel({ name: 'mystery.exe', display: 'Mystery Tool' }), 'Mystery Tool');
  assert.equal(appLabel({ name: 'mystery.exe' }), 'mystery');
  assert.equal(appLabel({}), '未知程序');
  assert.equal(appType(proc()), 'code');
  assert.equal(appType({ name: 'Weixin' }), 'chat');
  assert.equal(appType({ name: 'msedge.exe' }), 'browser');
  assert.equal(appType({ name: 'explorer.exe' }), 'folder');
  assert.equal(appType({ name: 'wt' }), 'terminal');
  assert.equal(appType({ name: 'unknown' }), 'app');
});

test('system shells are ignored, but a real File Explorer window can be counted', () => {
  assert.equal(isSystemShell({ name: 'SearchHost.exe' }), true);
  assert.equal(isSystemShell({ name: 'explorer.exe', title: 'Program Manager' }), true);
  assert.equal(isSystemShell({ name: 'explorer.exe', title: '' }), true);
  assert.equal(isSystemShell({ name: 'explorer.exe', title: 'Documents' }), false);
  assert.equal(isSystemShell({ name: 'Code.exe', title: 'widget.js' }), false);
});

test('tracker counts foreground time, caps gaps, and ignores idle/self', () => {
  const tracker = makeTracker();
  const code = proc();
  assert.equal(tracker.ingest({ now: NOW, active: code, idleMs: 0 }), 0);
  assert.equal(tracker.ingest({ now: NOW + 1500, active: code, idleMs: 0 }), 1500);

  // A gap longer than the maximum sample gap is capped at 10 seconds.
  assert.equal(tracker.ingest({ now: NOW + 21_500, active: code, idleMs: 0 }), 10_000);

  // Idle time must not be counted.
  assert.equal(tracker.ingest({ now: NOW + 22_000, active: code, idleMs: 60_000 }), 0);

  // The widget itself must never be counted.
  assert.equal(tracker.ingest({
    now: NOW + 23_000,
    active: proc({ path: 'C:\\Program Files\\ProgramDesktop\\程序小桌面.exe' }),
    idleMs: 0,
  }), 0);

  // A real Explorer folder window is eligible; the desktop shell is not.
  assert.equal(tracker.ingest({
    now: NOW + 25_000,
    active: { name: 'explorer', title: 'Program Manager', path: 'C:\\Windows\\explorer.exe' },
    idleMs: 0,
  }), 0);
  const folder = { name: 'explorer', title: 'Documents', path: 'C:\\Windows\\explorer.exe' };
  assert.equal(tracker.ingest({ now: NOW + 26_000, active: folder, idleMs: 0 }), 1000);

  const today = tracker.getToday(NOW + 26_000);
  assert.equal(today[0].label, 'VS Code');
  assert.equal(today[0].ms, 11_500);
  assert.equal(today.find((entry) => entry.label === '文件资源管理器').ms, 1000);
  assert.equal(tracker.getTodayTotalMs(NOW + 26_000), 12_500);
});

test('week data returns seven ordered days ending with today', () => {
  const tracker = makeTracker();
  const code = proc();
  tracker.ingest({ now: NOW - 2 * 86_400_000, active: code, idleMs: 0 });
  tracker.ingest({ now: NOW - 2 * 86_400_000 + 3000, active: code, idleMs: 0 });
  tracker.resetClock();
  tracker.ingest({ now: NOW, active: code, idleMs: 0 });
  tracker.ingest({ now: NOW + 2000, active: code, idleMs: 0 });

  const week = tracker.getWeek(NOW + 2000);
  assert.equal(week.length, 7);
  assert.equal(week.at(-1).isToday, true);
  assert.equal(week.at(-1).label, '今');
  assert.equal(week.at(-1).totalMs, 2000);
  assert.equal(week[4].key, dateKeyFromDate(new Date(NOW - 2 * 86_400_000)));
  assert.equal(week[4].totalMs, 3000);
  assert.equal(week[0].key < week[1].key, true);
});

test('normalization rejects invalid entries and pruning drops unused metadata', () => {
  const normalized = normalizeUsage({
    days: {
      'bad-key': { apps: { x: 5 } },
      '2020-01-01': { apps: { old: 100, zero: 0, invalid: 'x' } },
    },
    apps: {
      old: { id: 'old', label: 'Old', type: 'app', path: '' },
      unused: { id: 'unused', label: 'Unused', type: 'app', path: '' },
    },
    lastActive: { id: 'unused', label: 'Unused', type: 'app', path: '' },
  });
  assert.deepEqual(Object.keys(normalized.days), ['2020-01-01']);
  assert.deepEqual(normalized.days['2020-01-01'].apps, { old: 100 });
  assert.ok(normalized.apps.old);
  assert.equal(normalized.version, 3);

  const tracker = new UsageTracker({ data: normalized });
  tracker.prune(NOW, 120);
  assert.deepEqual(tracker.data.days, {});
  assert.deepEqual(tracker.data.apps, {});
  assert.equal(tracker.data.lastActive, null);
});

test('stored usage metadata is migrated to clean labels', () => {
  const normalized = normalizeUsage({
    apps: {
      'weixin.exe|e:\\weixin\\weixin.exe': {
        id: 'weixin.exe|e:\\weixin\\weixin.exe',
        label: 'Weixin',
        type: 'chat',
        path: 'E:\\Weixin\\Weixin.exe',
      },
      'notepad.exe|c:\\windows\\notepad.exe': {
        id: 'notepad.exe|c:\\windows\\notepad.exe',
        label: 'Notepad.exe',
        type: 'app',
        path: 'C:\\Windows\\Notepad.exe',
      },
    },
    lastActive: {
      id: 'weixin.exe|e:\\weixin\\weixin.exe',
      label: 'Weixin',
      type: 'chat',
      path: 'E:\\Weixin\\Weixin.exe',
    },
  });
  assert.equal(normalized.apps['weixin.exe|e:\\weixin\\weixin.exe'].label, '微信');
  assert.equal(normalized.apps['notepad.exe|c:\\windows\\notepad.exe'].label, '记事本');
  assert.equal(normalized.lastActive.label, '微信');
});

test('addDays keeps a stable midday anchor and increments dates', () => {
  const base = new Date(2026, 11, 31, 12, 0, 0);
  const next = addDays(base, 1);
  assert.equal(dateKeyFromDate(next), '2027-01-01');
  assert.equal(next.getHours(), 12);
});
