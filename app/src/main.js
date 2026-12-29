'use strict';

const { app, BrowserWindow, Menu, Tray, nativeImage, ipcMain, screen, powerMonitor } = require('electron');
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const {
  UsageTracker,
  appKey,
  appLabel,
  appType,
  isSelf,
  isSystemShell,
  normalizeUsage,
} = require('./usage');

const APP_NAME = '小小桌面';
const APP_USER_MODEL_ID = process.execPath;
const APP_VERSION = '2.0.0';

const SIZES = {
  expanded: { width: 720, height: 280 },
  compact: { width: 460, height: 30 },
};
const DOCK_SIZE = { width: 30, height: 280 };
const EDGE_SNAP_THRESHOLD = 36;

const THEME_DEFAULTS = {
  crystal: { tint: '#7aa7ff', transparency: 65 },
  cream: { tint: '#ffbe85', transparency: 55 },
  aurora: { tint: '#b6a0ff', transparency: 70 },
};
const THEME_KEYS = Object.keys(THEME_DEFAULTS);

const IDLE_THRESHOLD_MS = 60_000;
const HELPER_INTERVAL_MS = 1500;
const USAGE_RETENTION_DAYS = 180;
const HELPER_RESTART_DELAY_MS = 2000;
const RENDERER_SHOW_FALLBACK_MS = 2500;
const HOVER_EXPAND_DELAY_MS = 300;
const HOVER_COLLAPSE_DELAY_MS = 300;
const HOVER_POLL_MS = 60;
const MODE_ANIMATION_MS = 300;
const MODE_ANIMATION_FRAME_MS = 8;

if (process.platform === 'win32') {
  app.setAppUserModelId(APP_USER_MODEL_ID);
}
app.setName(APP_NAME);
app.setPath('userData', path.resolve(process.env.XIAOXIAO_USER_DATA || path.join(app.getPath('appData'), APP_NAME)));

let mainWindow = null;
let tray = null;
let settings = null;
let tracker = null;
let usageFilePath = '';
let settingsFilePath = '';
let helperProcess = null;
let helperReadline = null;
let helperRestartTimer = null;
let helperLastError = '';
let helperStatus = 'starting';
let lastSnapshot = null;
let gpuPercent = null;
let gpuTimer = null;
let gpuFailures = 0;
let currentMode = 'expanded';
let currentDock = null;
let isQuitting = false;
let saveSettingsTimer = null;
let saveUsageTimer = null;
let hoverPollTimer = null;
let hoverSince = 0;
let hoverPoint = null;
let hoverArmed = true;
let autoCollapseSince = 0;
let isUserDragging = false;
let modeAnimation = null;

function defaultSettings() {
  return {
    theme: 'crystal',
    themes: {
      crystal: { ...THEME_DEFAULTS.crystal },
      cream: { ...THEME_DEFAULTS.cream },
      aurora: { ...THEME_DEFAULTS.aurora },
    },
    topmost: true,
    baseTransparency: 100,
    avatarData: '',
    window: { x: null, y: null, compact: false, dock: null },
  };
}

function normalizeHex(value, fallback) {
  const text = String(value || '').trim();
  return /^#[0-9a-f]{6}$/i.test(text) ? text.toLowerCase() : fallback;
}

function clampInt(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function normalizeAvatarData(value) {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  if (!text || text.length > 700000) return '';
  return /^data:image\/(?:png|jpeg|webp|gif|svg\+xml);base64,/i.test(text) ? text : '';
}

function normalizeSettings(raw) {
  const base = defaultSettings();
  if (!raw || typeof raw !== 'object') return base;
  const themes = {};
  for (const key of THEME_KEYS) {
    const source = raw.themes && raw.themes[key] ? raw.themes[key] : {};
    const defaults = THEME_DEFAULTS[key];
    themes[key] = {
      tint: normalizeHex(source.tint, defaults.tint),
      transparency: clampInt(source.transparency, 0, 100, defaults.transparency),
    };
  }
  const sourceWindow = raw.window && typeof raw.window === 'object' ? raw.window : {};
  return {
    theme: THEME_KEYS.includes(raw.theme) ? raw.theme : base.theme,
    themes,
    topmost: typeof raw.topmost === 'boolean' ? raw.topmost : base.topmost,
    baseTransparency: clampInt(raw.baseTransparency, 0, 100, base.baseTransparency),
    avatarData: normalizeAvatarData(raw.avatarData),
    window: {
      x: Number.isFinite(Number(sourceWindow.x)) ? Math.round(Number(sourceWindow.x)) : null,
      y: Number.isFinite(Number(sourceWindow.y)) ? Math.round(Number(sourceWindow.y)) : null,
      compact: sourceWindow.compact === true,
      dock: sourceWindow.dock === 'left' || sourceWindow.dock === 'right' ? sourceWindow.dock : null,
    },
  };
}

function getRootDir() {
  return app.isPackaged ? process.resourcesPath : path.join(__dirname, '..');
}

function getHelperPath() {
  return path.join(getRootDir(), 'native', 'SysHelper.exe');
}

function getIconPath() {
  return path.join(getRootDir(), 'assets', 'icon.ico');
}

function writeJsonAtomic(filePath, value) {
  const temp = `${filePath}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(temp, JSON.stringify(value), 'utf8');
  try {
    fs.renameSync(temp, filePath);
  } catch (error) {
    try {
      fs.copyFileSync(temp, filePath);
    } finally {
      try {
        fs.rmSync(temp, { force: true });
      } catch {
        // Nothing else to do: the original write already happened or failed below.
      }
    }
    if (error.code !== 'EPERM' && error.code !== 'EBUSY' && error.code !== 'EACCES') {
      throw error;
    }
  }
}

function logLine(message) {
  try {
    const line = `[${new Date().toISOString()}] ${message.replace(/\s+/g, ' ').trim()}\n`;
    fs.appendFileSync(path.join(app.getPath('userData'), 'app.log'), line, 'utf8');
  } catch {
    // Logging must never take the widget down.
  }
}

function loadSettings() {
  try {
    return normalizeSettings(JSON.parse(fs.readFileSync(settingsFilePath, 'utf8')));
  } catch (error) {
    if (error.code !== 'ENOENT') {
      try {
        fs.renameSync(settingsFilePath, `${settingsFilePath}.corrupt-${Date.now()}`);
      } catch {
        // Ignore quarantine failure.
      }
      logLine(`settings load failed: ${error.message}`);
    }
    return defaultSettings();
  }
}

function loadUsage() {
  try {
    return normalizeUsage(JSON.parse(fs.readFileSync(usageFilePath, 'utf8')));
  } catch (error) {
    if (error.code !== 'ENOENT') {
      try {
        fs.renameSync(usageFilePath, `${usageFilePath}.corrupt-${Date.now()}`);
      } catch {
        // Ignore quarantine failure.
      }
      logLine(`usage load failed: ${error.message}`);
    }
    return normalizeUsage(null);
  }
}

function publicSettings() {
  return {
    theme: settings.theme,
    themes: {
      crystal: { ...settings.themes.crystal },
      cream: { ...settings.themes.cream },
      aurora: { ...settings.themes.aurora },
    },
    topmost: settings.topmost,
    baseTransparency: settings.baseTransparency,
    avatarData: settings.avatarData,
  };
}

function settingsPayload() {
  return { ...publicSettings(), mode: currentMode };
}

function saveSettingsNow() {
  writeJsonAtomic(settingsFilePath, settings);
}

function scheduleSaveSettings() {
  if (saveSettingsTimer) return;
  saveSettingsTimer = setTimeout(() => {
    saveSettingsTimer = null;
    try {
      saveSettingsNow();
    } catch (error) {
      logLine(`settings save failed: ${error.message}`);
    }
  }, 350);
}

function saveUsageNow() {
  if (!tracker) return;
  try {
    tracker.prune(Date.now(), USAGE_RETENTION_DAYS);
    writeJsonAtomic(usageFilePath, tracker.toJSON());
  } catch (error) {
    logLine(`usage save failed: ${error.message}`);
  }
}

function scheduleSaveUsage() {
  if (saveUsageTimer) return;
  saveUsageTimer = setTimeout(() => {
    saveUsageTimer = null;
    saveUsageNow();
  }, 1200);
}

function flushAll() {
  if (saveSettingsTimer) {
    clearTimeout(saveSettingsTimer);
    saveSettingsTimer = null;
  }
  if (saveUsageTimer) {
    clearTimeout(saveUsageTimer);
    saveUsageTimer = null;
  }
  try {
    if (settings) saveSettingsNow();
  } catch (error) {
    logLine(`settings flush failed: ${error.message}`);
  }
  saveUsageNow();
}

function uiApp(proc) {
  if (!proc) return null;
  const id = appKey(proc);
  if (!id) return null;
  return {
    id,
    label: appLabel(proc),
    type: appType(proc),
    path: typeof proc.path === 'string' ? proc.path : '',
    name: typeof proc.name === 'string' ? proc.name : '',
    title: typeof proc.title === 'string' ? proc.title : '',
  };
}

function currentActiveApp() {
  if (!lastSnapshot || !lastSnapshot.active) return null;
  if (isSelf(lastSnapshot.active, process.execPath)) return null;
  if (isSystemShell(lastSnapshot.active)) return null;
  if (Number(lastSnapshot.idleMs) >= IDLE_THRESHOLD_MS) return null;
  return uiApp(lastSnapshot.active);
}

function visibleApps() {
  if (!lastSnapshot || !Array.isArray(lastSnapshot.windows)) return [];
  const seen = new Map();
  for (const proc of lastSnapshot.windows) {
    if (!proc || isSelf(proc, process.execPath) || isSystemShell(proc)) continue;
    const app = uiApp(proc);
    if (!app) continue;
    if (!seen.has(app.id)) seen.set(app.id, app);
  }
  return [...seen.values()];
}

function buildUiState() {
  const now = Date.now();
  const todayApps = tracker.getToday(now).map((app) => ({
    ...app,
    active: Boolean(currentActiveApp() && currentActiveApp().id === app.id),
  }));
  const week = tracker.getWeek(now);
  const totalMs = todayApps.reduce((total, app) => total + app.ms, 0);
  return {
    now,
    mode: currentMode,
    helperStatus,
    helperError: helperLastError,
    active: currentActiveApp(),
    recentApp: tracker.data.lastActive ? { ...tracker.data.lastActive } : null,
    visibleApps: visibleApps(),
    runningNames: lastSnapshot && Array.isArray(lastSnapshot.running)
      ? lastSnapshot.running.map((name) => String(name).toLowerCase())
      : [],
    gpuPercent,
    snapshot: lastSnapshot
      ? {
          active: currentActiveApp(),
          idleMs: Number(lastSnapshot.idleMs) || 0,
          cpu: Number(lastSnapshot.cpu) || 0,
          memory: lastSnapshot.memory || null,
          disk: lastSnapshot.disk || null,
        }
      : null,
    usage: {
      todayKey: tracker.getWeek(now, 1)[0].key,
      todayApps,
      totalMs,
      week,
    },
  };
}

function broadcastState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.webContents.isLoading()) return;
  mainWindow.webContents.send('app:state', buildUiState());
}

function trusted(event) {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && event && event.sender === mainWindow.webContents);
}

function assertTrusted(event) {
  if (!trusted(event)) throw new Error('Untrusted IPC sender');
}

function handleSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return;
  if (snapshot.error) {
    helperLastError = String(snapshot.error);
    logLine(`helper error: ${helperLastError}`);
    broadcastState();
    return;
  }

  helperStatus = 'running';
  helperLastError = '';
  lastSnapshot = snapshot;
  tracker.ingest(snapshot);
  scheduleSaveUsage();
  broadcastState();
}

function startHelper() {
  if (isQuitting || helperProcess) return;
  if (helperRestartTimer) {
    clearTimeout(helperRestartTimer);
    helperRestartTimer = null;
  }

  const helperPath = getHelperPath();
  if (!fs.existsSync(helperPath)) {
    helperStatus = 'missing';
    helperLastError = `找不到 ${helperPath}`;
    logLine(helperLastError);
    broadcastState();
    return;
  }

  helperStatus = 'starting';
  helperProcess = spawn(helperPath, ['watch', String(HELPER_INTERVAL_MS)], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  helperReadline = readline.createInterface({ input: helperProcess.stdout });
  helperReadline.on('line', (line) => {
    const text = line.trim();
    if (!text) return;
    try {
      handleSnapshot(JSON.parse(text));
    } catch (error) {
      logLine(`helper JSON parse failed: ${error.message}`);
    }
  });

  helperProcess.stderr.setEncoding('utf8');
  helperProcess.stderr.on('data', (chunk) => {
    const text = String(chunk).trim();
    if (text) {
      helperLastError = text;
      logLine(`helper stderr: ${text}`);
    }
  });

  helperProcess.on('error', (error) => {
    helperLastError = error.message;
    logLine(`helper spawn failed: ${error.message}`);
    helperStatus = 'error';
    broadcastState();
  });

  helperProcess.on('exit', (code, signal) => {
    const finished = helperProcess;
    helperProcess = null;
    if (helperReadline) {
      helperReadline.close();
      helperReadline = null;
    }
    if (finished && finished.stdout) finished.stdout.removeAllListeners();
    if (isQuitting) return;
    helperStatus = 'restarting';
    helperLastError = `监控程序已退出（${code ?? signal ?? '未知'}）`;
    tracker.resetClock();
    logLine(helperLastError);
    broadcastState();
    helperRestartTimer = setTimeout(startHelper, HELPER_RESTART_DELAY_MS);
  });
}

function stopHelper() {
  if (helperRestartTimer) {
    clearTimeout(helperRestartTimer);
    helperRestartTimer = null;
  }
  if (helperReadline) {
    helperReadline.close();
    helperReadline = null;
  }
  if (helperProcess) {
    const child = helperProcess;
    helperProcess = null;
    try {
      child.kill();
    } catch {
      // Process already gone.
    }
  }
}

function optimizeMemory() {
  return new Promise((resolve) => {
    execFile(getHelperPath(), ['optimize'], {
      windowsHide: true,
      timeout: 15000,
    }, (error, stdout, stderr) => {
      if (error) {
        const message = String(stderr || error.message).trim();
        logLine(`optimize failed: ${message}`);
        resolve({ ok: false, error: message || '优化失败' });
        return;
      }
      try {
        const line = String(stdout).trim().split(/\r?\n/).filter(Boolean).pop();
        const result = JSON.parse(line || '{}');
        resolve(result);
      } catch (parseError) {
        logLine(`optimize parse failed: ${parseError.message}`);
        resolve({ ok: false, error: '优化结果无法解析' });
      }
    });
  });
}

function pollGpu() {
  if (isQuitting) return;
  if (gpuTimer) {
    clearTimeout(gpuTimer);
    gpuTimer = null;
  }

  execFile('nvidia-smi', ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'], {
    windowsHide: true,
    timeout: 2500,
  }, (error, stdout) => {
    if (isQuitting) return;
    if (!error) {
      const value = Number(String(stdout).split(/\r?\n/).map((line) => line.trim()).find(Boolean));
      if (Number.isFinite(value)) {
        gpuPercent = clampInt(value, 0, 100, value);
        gpuFailures = 0;
        broadcastState();
      }
    } else {
      gpuFailures += 1;
    }
    const delay = gpuFailures > 0 ? (gpuFailures > 2 ? 15000 : 5000) : 2000;
    gpuTimer = setTimeout(pollGpu, delay);
  });
}

function clampToDisplay(rect, display) {
  const area = display.workArea;
  const x = Math.min(Math.max(Math.round(rect.x), area.x), area.x + area.width - rect.width);
  const y = Math.min(Math.max(Math.round(rect.y), area.y), area.y + area.height - rect.height);
  return { x, y, width: rect.width, height: rect.height };
}

function initialWindowBounds(mode) {
  const size = mode === 'expanded' ? SIZES.expanded : (currentDock ? DOCK_SIZE : SIZES.compact);
  const saved = settings.window;
  if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    const rect = { x: saved.x, y: saved.y, ...size };
    return clampToDisplay(rect, screen.getDisplayMatching(rect));
  }
  const area = screen.getPrimaryDisplay().workArea;
  return {
    x: area.x + area.width - size.width - 20,
    y: area.y + 16,
    ...size,
  };
}

function createTrayMenu() {
  return Menu.buildFromTemplate([
    {
      label: '显示小小桌面',
      click: () => showMainWindow(),
    },
    {
      label: currentMode === 'compact' ? '展开完整面板' : '收起为迷你条',
      click: () => setWindowMode(currentMode === 'compact' ? 'expanded' : 'compact'),
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => app.quit(),
    },
  ]);
}

function createTray() {
  try {
    const icon = nativeImage.createFromPath(getIconPath());
    if (icon.isEmpty()) return;
    tray = new Tray(icon);
    tray.setToolTip(APP_NAME);
    tray.setContextMenu(createTrayMenu());
    tray.on('click', () => showMainWindow());
  } catch (error) {
    logLine(`tray create failed: ${error.message}`);
  }
}

function refreshTrayMenu() {
  if (tray) tray.setContextMenu(createTrayMenu());
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createWindow() {
  const mode = settings.window.compact ? 'compact' : 'expanded';
  currentMode = mode;
  currentDock = settings.window.dock === 'left' || settings.window.dock === 'right' ? settings.window.dock : null;
  const bounds = initialWindowBounds(mode);
  Menu.setApplicationMenu(null);
  mainWindow = new BrowserWindow({
    ...bounds,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: false,
    title: APP_NAME,
    icon: getIconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.setAlwaysOnTop(Boolean(settings.topmost));
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html')).catch((error) => {
    logLine(`renderer load failed: ${error.message}`);
  });

  const showFallback = setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) mainWindow.show();
  }, RENDERER_SHOW_FALLBACK_MS);

  mainWindow.on('ready-to-show', () => {
    // The renderer calls app:renderer-ready after applying the initial theme/mode.
  });

  mainWindow.on('move', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (modeAnimation) return;
    if (currentMode === 'compact') hoverArmed = false;
    autoCollapseSince = 0;
    resetHoverProbe();
    const [x, y] = mainWindow.getPosition();
    settings.window.x = x;
    settings.window.y = y;
    scheduleSaveSettings();
  });

  mainWindow.on('closed', () => {
    clearTimeout(showFallback);
    mainWindow = null;
    tray = null;
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    logLine(`renderer did-fail-load ${errorCode}: ${errorDescription}`);
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    logLine(`renderer gone: ${details.reason}`);
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  startHoverWatcher();
}

function easeInOutSine(t) {
  return 0.5 - 0.5 * Math.cos(Math.PI * t);
}

function cancelModeAnimation() {
  if (!modeAnimation) return;
  clearTimeout(modeAnimation.timer);
  modeAnimation = null;
}

function animateWindowTo(target, mode) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  cancelModeAnimation();
  const from = mainWindow.getBounds();
  const startedAt = Date.now();
  const animation = { timer: 0, mode };
  modeAnimation = animation;

  const step = () => {
    if (modeAnimation !== animation) return;
    if (!mainWindow || mainWindow.isDestroyed()) {
      modeAnimation = null;
      return;
    }
    const progress = Math.min(1, (Date.now() - startedAt) / MODE_ANIMATION_MS);
    const eased = easeInOutSine(progress);
    if (progress >= 1) {
      modeAnimation = null;
      mainWindow.setBounds(target);
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents) {
        mainWindow.webContents.send('window:mode-settled', mode);
      }
      return;
    }
    mainWindow.setBounds({
      x: Math.round(from.x + (target.x - from.x) * eased),
      y: Math.round(from.y + (target.y - from.y) * eased),
      width: Math.max(1, Math.round(from.width + (target.width - from.width) * eased)),
      height: Math.max(1, Math.round(from.height + (target.height - from.height) * eased)),
    });
    animation.timer = setTimeout(step, MODE_ANIMATION_FRAME_MS);
  };
  step();
}

function modeTargetBounds(mode, dock, bounds, options = {}) {
  const display = screen.getDisplayMatching(bounds);
  const area = display.workArea;
  const size = mode === 'expanded' ? SIZES.expanded : (dock ? DOCK_SIZE : SIZES.compact);
  let x;
  let y;

  if (mode === 'compact' && dock) {
    x = dock === 'left' ? area.x : area.x + area.width - size.width;
    y = bounds.y + (bounds.height - size.height) / 2;
  } else if (mode === 'compact' && options.center) {
    x = bounds.x + (bounds.width - size.width) / 2;
    y = bounds.y + (bounds.height - size.height) / 2;
  } else {
    x = bounds.x + bounds.width - size.width;
    y = bounds.y;
  }

  return clampToDisplay({ x: Math.round(x), y: Math.round(y), ...size }, display);
}

function transitionWindow(mode, dock, options = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return { mode: currentMode, dock: currentDock };
  }
  const nextDock = dock === 'left' || dock === 'right' ? dock : null;
  if (mode === currentMode && nextDock === currentDock) {
    return { mode: currentMode, dock: currentDock };
  }

  const persist = options.persist !== false;
  const bounds = mainWindow.getBounds();
  const target = modeTargetBounds(mode, nextDock, bounds, { center: options.center === true });
  currentMode = mode;
  currentDock = nextDock;
  if (mode === 'compact') hoverArmed = false;
  autoCollapseSince = 0;
  resetHoverProbe();
  if (persist) {
    settings.window.compact = mode === 'compact';
    settings.window.dock = currentDock;
    settings.window.x = target.x;
    settings.window.y = target.y;
    scheduleSaveSettings();
  }
  if (mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send('window:mode', { mode: currentMode, dock: currentDock });
  }
  animateWindowTo(target, mode);
  refreshTrayMenu();
  return { mode: currentMode, dock: currentDock };
}

function setWindowMode(requested, persist = true) {
  const mode = requested === 'compact' ? 'compact' : 'expanded';
  if (!mainWindow || mainWindow.isDestroyed()) return mode;
  if (mode === currentMode) return mode;
  transitionWindow(mode, currentDock, { persist });
  return mode;
}

function resetHoverProbe() {
  hoverSince = 0;
  hoverPoint = null;
}

function startHoverWatcher() {
  if (hoverPollTimer) return;
  hoverPollTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed() || isQuitting
      || !mainWindow.isVisible() || mainWindow.isMinimized()) {
      resetHoverProbe();
      autoCollapseSince = 0;
      return;
    }

    if (modeAnimation) {
      resetHoverProbe();
      autoCollapseSince = 0;
      return;
    }

    if (isUserDragging) {
      resetHoverProbe();
      autoCollapseSince = 0;
      return;
    }

    const point = screen.getCursorScreenPoint();
    const bounds = mainWindow.getBounds();
    const inside = point.x >= bounds.x && point.x < bounds.x + bounds.width
      && point.y >= bounds.y && point.y < bounds.y + bounds.height;
    const now = Date.now();

    if (currentMode === 'compact') {
      autoCollapseSince = 0;
      if (!hoverArmed) {
        resetHoverProbe();
        if (!inside) hoverArmed = true;
        return;
      }

      if (!inside) {
        resetHoverProbe();
        return;
      }

      if (!hoverPoint || Math.abs(point.x - hoverPoint.x) > 6 || Math.abs(point.y - hoverPoint.y) > 6) {
        hoverSince = now;
        hoverPoint = { x: point.x, y: point.y };
        return;
      }

      if (now - hoverSince >= HOVER_EXPAND_DELAY_MS) {
        resetHoverProbe();
        setWindowMode('expanded');
      }
      return;
    }

    // Expanded: the widget shrinks back once the cursor leaves the desktop.
    resetHoverProbe();
    if (inside) {
      autoCollapseSince = 0;
      return;
    }

    if (!autoCollapseSince) {
      autoCollapseSince = now;
      return;
    }

    if (now - autoCollapseSince >= HOVER_COLLAPSE_DELAY_MS) {
      autoCollapseSince = 0;
      setWindowMode('compact');
    }
  }, HOVER_POLL_MS);
}

function settleDockAfterDrag() {
  if (!mainWindow || mainWindow.isDestroyed() || modeAnimation) {
    return { mode: currentMode, dock: currentDock };
  }

  const bounds = mainWindow.getBounds();
  const display = screen.getDisplayMatching(bounds);
  const area = display.workArea;
  const leftGap = bounds.x - area.x;
  const rightGap = area.x + area.width - (bounds.x + bounds.width);
  let side = null;
  if (leftGap <= EDGE_SNAP_THRESHOLD) side = 'left';
  else if (rightGap <= EDGE_SNAP_THRESHOLD) side = 'right';

  if (side) {
    if (currentMode === 'expanded' || currentDock !== side) {
      return transitionWindow('compact', side, { persist: true });
    }

    const target = modeTargetBounds('compact', side, bounds);
    if (target.x !== bounds.x || target.y !== bounds.y) {
      hoverArmed = false;
      autoCollapseSince = 0;
      resetHoverProbe();
      settings.window.compact = true;
      settings.window.dock = side;
      settings.window.x = target.x;
      settings.window.y = target.y;
      scheduleSaveSettings();
      if (mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.send('window:mode', { mode: 'compact', dock: side });
      }
      animateWindowTo(target, 'compact');
    }
    return { mode: currentMode, dock: side };
  }

  if (currentDock) {
    if (currentMode === 'compact') {
      return transitionWindow('compact', null, { persist: true, center: true });
    }
    currentDock = null;
    settings.window.dock = null;
    scheduleSaveSettings();
  }
  return { mode: currentMode, dock: currentDock };
}

function registerIpc() {
  ipcMain.handle('app:bootstrap', (event) => {
    assertTrusted(event);
    return {
      app: {
        name: APP_NAME,
        version: app.getVersion() || APP_VERSION,
        packaged: app.isPackaged,
      },
      settings: settingsPayload(),
      mode: currentMode,
      dock: currentDock,
      state: buildUiState(),
    };
  });

  ipcMain.handle('app:renderer-ready', (event) => {
    assertTrusted(event);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      if (!mainWindow.isFocused()) mainWindow.focus();
    }
    return true;
  });

  ipcMain.handle('settings:update', (event, patch) => {
    assertTrusted(event);
    const source = patch && typeof patch === 'object' ? patch : {};
    const merged = {
      ...settings,
      ...source,
      themes: {
        ...settings.themes,
        ...(source.themes && typeof source.themes === 'object' ? source.themes : {}),
      },
    };
    settings = normalizeSettings(merged);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setAlwaysOnTop(Boolean(settings.topmost));
    }
    saveSettingsNow();
    return settingsPayload();
  });

  ipcMain.handle('window:set-mode', (event, requested) => {
    assertTrusted(event);
    const mode = setWindowMode(requested);
    return {
      mode,
      dock: currentDock,
      bounds: mainWindow ? mainWindow.getBounds() : null,
    };
  });

  ipcMain.handle('window:set-position', (event, position) => {
    assertTrusted(event);
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    const x = Number(position && position.x);
    const y = Number(position && position.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    mainWindow.setPosition(Math.round(x), Math.round(y), false);
    return true;
  });

  ipcMain.handle('window:set-dragging', (event, active) => {
    assertTrusted(event);
    isUserDragging = Boolean(active);
    autoCollapseSince = 0;
    resetHoverProbe();
    return true;
  });

  ipcMain.handle('window:finish-drag', (event) => {
    assertTrusted(event);
    return settleDockAfterDrag();
  });

  ipcMain.handle('system:optimize-memory', async (event) => {
    assertTrusted(event);
    return optimizeMemory();
  });
}

function installPowerListeners() {
  try {
    powerMonitor.on('suspend', () => {
      tracker.resetClock();
      flushAll();
    });
    powerMonitor.on('resume', () => {
      tracker.resetClock();
    });
    powerMonitor.on('lock-screen', () => {
      tracker.resetClock();
      flushAll();
    });
    powerMonitor.on('unlock-screen', () => {
      tracker.resetClock();
    });
  } catch (error) {
    logLine(`power listener failed: ${error.message}`);
  }
}

function boot() {
  const userData = app.getPath('userData');
  fs.mkdirSync(userData, { recursive: true });
  const legacyUserData = path.join(app.getPath('appData'), '程序小桌面');
  if (path.resolve(userData) !== path.resolve(legacyUserData)) {
    for (const name of ['settings.json', 'usage.json']) {
      const source = path.join(legacyUserData, name);
      const target = path.join(userData, name);
      if (!fs.existsSync(target) && fs.existsSync(source)) {
        try {
          fs.copyFileSync(source, target);
        } catch (error) {
          logLine(`legacy data copy failed: ${error.message}`);
        }
      }
    }
  }
  settingsFilePath = path.join(userData, 'settings.json');
  usageFilePath = path.join(userData, 'usage.json');

  settings = loadSettings();
  const storedUsage = loadUsage();
  tracker = new UsageTracker({
    data: storedUsage,
    idleThresholdMs: IDLE_THRESHOLD_MS,
    selfPath: process.execPath,
  });
  tracker.prune(Date.now(), USAGE_RETENTION_DAYS);

  registerIpc();
  createWindow();
  createTray();
  startHelper();
  pollGpu();
  installPowerListeners();
  scheduleSaveUsage();
  if (app.isPackaged) {
    try {
      app.setLoginItemSettings({ openAtLogin: true, path: process.execPath, args: [] });
    } catch (error) {
      logLine(`autostart registration failed: ${error.message}`);
    }
  }
}

app.on('before-quit', () => {
  isQuitting = true;
  cancelModeAnimation();
  stopHelper();
  if (gpuTimer) {
    clearTimeout(gpuTimer);
    gpuTimer = null;
  }
  if (hoverPollTimer) {
    clearInterval(hoverPollTimer);
    hoverPollTimer = null;
  }
  flushAll();
  if (tray) {
    tray.destroy();
    tray = null;
  }
});

app.on('window-all-closed', () => {
  app.quit();
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    boot();
  }).catch((error) => {
    console.error(error);
    logLine(`boot failed: ${error.stack || error.message}`);
    app.quit();
  });
}
