'use strict';

/**
 * Pure-JS usage ledger. No Electron imports so it can be unit tested with node:test.
 * The ledger stores per-day foreground-active milliseconds keyed by "processName|exePath".
 */

const USAGE_VERSION = 3;
const WEEKDAY_CHARS = ['日', '一', '二', '三', '四', '五', '六'];
const SYSTEM_SHELLS = new Set([
  'searchhost',
  'shellexperiencehost',
  'startmenuexperiencehost',
  'lockapp',
  'applicationframehost',
]);
const PREFERRED_LABELS = {
  code: 'VS Code',
  cursor: 'Cursor',
  explorer: '文件资源管理器',
  msedge: 'Microsoft Edge',
  chrome: 'Google Chrome',
  firefox: 'Firefox',
  weixin: '微信',
  wechat: '微信',
  qq: 'QQ',
  tim: 'TIM',
  feishu: '飞书',
  lark: '飞书',
  dingtalk: '钉钉',
  telegram: 'Telegram',
  discord: 'Discord',
  slack: 'Slack',
  notepad: '记事本',
  windowsterminal: '终端',
  wt: '终端',
  cmd: '终端',
  powershell: '终端',
  pwsh: '终端',
  spotify: 'Spotify',
  cloudmusic: '网易云音乐',
  neteasemusic: '网易云音乐',
};

function pad(value) {
  return String(value).padStart(2, '0');
}

function dateKeyFromDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dayKey(timestamp = Date.now()) {
  return dateKeyFromDate(new Date(timestamp));
}

function addDays(date, offset) {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0, 0);
  copy.setDate(copy.getDate() + offset);
  return copy;
}

function normalizePath(value) {
  return String(value || '').trim().replace(/\//g, '\\').replace(/\\+/g, '\\').toLowerCase();
}

function appKey(proc) {
  const name = String(proc?.name || '').trim().toLowerCase();
  if (!name) return null;
  return `${name}|${normalizePath(proc?.path)}`;
}

function processBaseName(proc) {
  return String(proc?.name || '').trim().replace(/\.exe$/i, '').toLowerCase();
}

function appLabel(proc) {
  const preferred = PREFERRED_LABELS[processBaseName(proc)];
  if (preferred) return preferred;
  const label = String(proc?.display || proc?.title || proc?.name || '').replace(/\s+/g, ' ').trim();
  return label.replace(/\.exe$/i, '') || '未知程序';
}

function appType(proc) {
  const name = String(proc?.name || '').toLowerCase();
  if (/^(code|code - insiders|cursor|windsurf|devenv|idea64|webstorm64|pycharm64|sublime_text)(\.exe)?$/.test(name)) {
    return 'code';
  }
  if (/(chrome|msedge|firefox|brave|opera|vivaldi)/.test(name)) return 'browser';
  if (/(wechat|weixin|qq|tim|feishu|lark|dingtalk|telegram|discord|slack)/.test(name)) return 'chat';
  if (name === 'explorer.exe' || name === 'explorer') return 'folder';
  if (/(music|spotify|foobar|cloudmusic|neteasemusic)/.test(name)) return 'music';
  if (/^(windowsterminal|wt|cmd|powershell|pwsh|conhost)(\.exe)?$/.test(name)) return 'terminal';
  return 'app';
}

function isSelf(proc, selfPath) {
  if (!proc || !selfPath) return false;
  return normalizePath(proc.path) === normalizePath(selfPath);
}

function isSystemShell(proc) {
  const name = processBaseName(proc);
  if (name === 'explorer') {
    const title = String(proc?.title || proc?.display || '').trim().toLowerCase();
    return !title || title === 'program manager' || title === 'programmanager' || title === '桌面';
  }
  return SYSTEM_SHELLS.has(name);
}

function sanitizeEntries(entries) {
  const out = {};
  if (!entries || typeof entries !== 'object') return out;
  for (const [key, value] of Object.entries(entries)) {
    const ms = Number(value);
    if (Number.isFinite(ms) && ms > 0) out[key] = Math.max(1, Math.round(ms));
  }
  return out;
}

function sanitizeMeta(meta) {
  if (!meta || typeof meta !== 'object') return null;
  const id = typeof meta.id === 'string' ? meta.id : '';
  const label = typeof meta.label === 'string' ? meta.label : '';
  if (!id || !label) return null;
  return {
    id,
    label,
    type: typeof meta.type === 'string' ? meta.type : 'app',
    path: typeof meta.path === 'string' ? meta.path : '',
  };
}

function normalizeUsage(raw) {
  const days = {};
  if (raw && raw.days && typeof raw.days === 'object') {
    for (const [key, value] of Object.entries(raw.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
      const apps = sanitizeEntries(value && value.apps);
      if (Object.keys(apps).length) days[key] = { apps };
    }
  }

  const apps = {};
  if (raw && raw.apps && typeof raw.apps === 'object') {
    for (const [key, value] of Object.entries(raw.apps)) {
      const meta = sanitizeMeta(value);
      if (!meta) continue;
      const baseName = String(key.split('|')[0] || '').replace(/\.exe$/i, '').toLowerCase();
      const preferred = PREFERRED_LABELS[baseName];
      if (preferred) meta.label = preferred;
      else if (/\.exe$/i.test(meta.label)) meta.label = meta.label.replace(/\.exe$/i, '');
      apps[key] = meta;
    }
  }

  const lastActive = sanitizeMeta(raw && raw.lastActive);
  if (lastActive && apps[lastActive.id]) {
    lastActive.label = apps[lastActive.id].label;
  }

  return {
    version: USAGE_VERSION,
    days,
    apps,
    lastActive,
  };
}

function weekdayLabel(date) {
  return WEEKDAY_CHARS[date.getDay()];
}

function weekdayLongLabel(date) {
  const ch = weekdayLabel(date);
  return ch === '日' ? '周日' : `周${ch}`;
}

function dateLabel(date) {
  return `${date.getMonth() + 1}月${date.getDate()}日 ${weekdayLongLabel(date)}`;
}

class UsageTracker {
  constructor(options = {}) {
    this.data = normalizeUsage(options.data);
    this.idleThresholdMs = Number.isFinite(options.idleThresholdMs) ? options.idleThresholdMs : 60_000;
    this.selfPath = options.selfPath || process.execPath;
    this.maxSampleGapMs = Number.isFinite(options.maxSampleGapMs) ? options.maxSampleGapMs : 10_000;
    this.lastTick = null;
  }

  resetClock() {
    this.lastTick = null;
  }

  prune(now = Date.now(), retentionDays = 120) {
    const cutoff = dateKeyFromDate(addDays(new Date(now), -retentionDays));
    for (const key of Object.keys(this.data.days)) {
      if (key < cutoff) delete this.data.days[key];
    }
    for (const key of Object.keys(this.data.apps)) {
      const used = Object.values(this.data.days).some((day) => Object.prototype.hasOwnProperty.call(day.apps, key));
      if (!used) delete this.data.apps[key];
    }
    if (this.data.lastActive && !this.data.apps[this.data.lastActive.id]) {
      this.data.lastActive = null;
    }
  }

  ensureDay(key) {
    if (!this.data.days[key]) this.data.days[key] = { apps: {} };
    return this.data.days[key];
  }

  /**
   * Ingest one monitor snapshot. Returns counted milliseconds (0 if idle/self/paused).
   */
  ingest(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return 0;

    const nowMs = Number.isFinite(Number(snapshot.now)) ? Number(snapshot.now) : Date.now();
    const active = snapshot.active;
    const eligible = active && !isSelf(active, this.selfPath) && !isSystemShell(active);

    if (this.lastTick === null) {
      this.lastTick = nowMs;
      if (eligible && !this.isIdle(snapshot)) this.rememberActive(active);
      else if (eligible) this.rememberActive(active);
      return 0;
    }

    const elapsed = Math.min(Math.max(0, nowMs - this.lastTick), this.maxSampleGapMs);
    this.lastTick = nowMs;

    if (!eligible) return 0;
    if (this.isIdle(snapshot)) {
      this.rememberActive(active);
      return 0;
    }

    const key = appKey(active);
    if (!key) return 0;

    if (elapsed > 0) {
      const day = this.ensureDay(dayKey(nowMs));
      day.apps[key] = (day.apps[key] || 0) + elapsed;
    }

    const meta = this.metaFor(active, key);
    this.data.apps[key] = meta;
    this.data.lastActive = meta;
    return elapsed;
  }

  isIdle(snapshot) {
    const idle = Number(snapshot?.idleMs);
    return Number.isFinite(idle) && idle >= this.idleThresholdMs;
  }

  rememberActive(proc) {
    const key = appKey(proc);
    if (!key) return;
    const meta = this.metaFor(proc, key);
    this.data.apps[key] = this.data.apps[key] || meta;
    this.data.lastActive = meta;
  }

  metaFor(proc, key) {
    return {
      id: key,
      label: appLabel(proc),
      type: appType(proc),
      path: typeof proc?.path === 'string' ? proc.path : '',
    };
  }

  getToday(now = Date.now()) {
    const key = dayKey(now);
    const apps = this.data.days[key]?.apps || {};
    return Object.entries(apps)
      .map(([id, ms]) => {
        const meta = this.data.apps[id] || { id, label: id, type: 'app', path: '' };
        return { ...meta, ms: Math.round(ms) };
      })
      .sort((a, b) => b.ms - a.ms);
  }

  getTodayTotalMs(now = Date.now()) {
    return this.getToday(now).reduce((total, app) => total + app.ms, 0);
  }

  getWeek(now = Date.now(), daysCount = 7) {
    const today = new Date(now);
    const out = [];
    for (let offset = daysCount - 1; offset >= 0; offset -= 1) {
      const date = addDays(today, -offset);
      const key = dateKeyFromDate(date);
      const apps = this.data.days[key]?.apps || {};
      const totalMs = Object.values(apps).reduce((total, ms) => total + ms, 0);
      out.push({
        key,
        label: offset === 0 ? '今' : weekdayLabel(date),
        dateLabel: dateLabel(date),
        isToday: offset === 0,
        totalMs: Math.round(totalMs),
      });
    }
    return out;
  }

  toJSON() {
    return this.data;
  }
}

module.exports = {
  USAGE_VERSION,
  UsageTracker,
  addDays,
  appKey,
  appLabel,
  appType,
  dateKeyFromDate,
  dateLabel,
  dayKey,
  isSelf,
  isSystemShell,
  normalizeUsage,
  weekdayLabel,
};
