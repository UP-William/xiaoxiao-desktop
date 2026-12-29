'use strict';

(() => {
  const api = window.desktopApi;

  const THEME_KEYS = ['crystal', 'cream', 'aurora'];
  const THEME_DEFAULTS = {
    crystal: { tint: '#7aa7ff', transparency: 65 },
    cream: { tint: '#ffbe85', transparency: 55 },
    aurora: { tint: '#b6a0ff', transparency: 70 },
  };
  const THEME_META = {
    crystal: {
      label: '清透',
      full: '清透玻璃',
      title: '清透玻璃 · 轻盈通透',
      alpha: { '--g-w1': [0.78, 0.32], '--g-w2': [0.58, 0.2], '--g-tint': [0.26, 0.1] },
    },
    cream: {
      label: '奶油',
      full: '柔雾奶油',
      title: '柔雾奶油 · 奶油暖白',
      alpha: { '--g-w1': [0.86, 0.46], '--g-w2': [0.7, 0.34], '--g-tint': [0.22, 0.08] },
    },
    aurora: {
      label: '虹彩',
      full: '虹彩玻璃',
      title: '虹彩玻璃 · 棱镜边缘',
      alpha: { '--g-w1': [0.68, 0.24], '--g-w2': [0.5, 0.16], '--g-tint': [0.36, 0.12] },
    },
  };
  const SWATCHES = [
    { label: '冰蓝', color: '#7aa7ff' },
    { label: '樱粉', color: '#ff9fc8' },
    { label: '蜜桃', color: '#ffbe85' },
    { label: '薄荷', color: '#8fe4d1' },
    { label: '鸢尾', color: '#b6a0ff' },
    { label: '雾银', color: '#9fb4c7' },
  ];
  const TONES = {
    code: '#0a84ff',
    browser: '#32ade6',
    chat: '#34c759',
    folder: '#ff9f0a',
    music: '#ff375f',
    terminal: '#636366',
    app: '#8e8e93',
  };
  const HELPER_STATUS = {
    starting: { label: '连接中', error: false },
    running: { label: '实时', error: false },
    missing: { label: '不可用', error: true },
    error: { label: '离线', error: true },
    restarting: { label: '重连中', error: true },
  };
  const WD_LONG = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const ICON_TYPES = new Set(['code', 'browser', 'chat', 'folder', 'music', 'terminal']);
  const APP_ICON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.2" y="5.2" width="5.4" height="5.4" rx="1.5"></rect><rect x="13.4" y="5.2" width="5.4" height="5.4" rx="1.5"></rect><rect x="5.2" y="13.4" width="5.4" height="5.4" rx="1.5"></rect><rect x="13.4" y="13.4" width="5.4" height="5.4" rx="1.5"></rect></svg>';
  const BYTES_GB = 1024 ** 3;
  const MODE_ANIMATION_FALLBACK_MS = 500;

  const dom = {};
  let settings = createDefaultSettings();
  let state = null;
  let currentMode = 'expanded';
  let dockSide = null;
  let optimizeBusy = false;
  let settingsDirty = false;
  let settingsInFlight = false;
  let settingsSaveFailed = false;
  let saveTimer = 0;
  let toastTimer = 0;
  let modeBusy = false;
  let weekSignature = null;
  let modeAnimationTimer = 0;

  function createDefaultSettings() {
    const themes = {};
    for (const key of THEME_KEYS) themes[key] = { ...THEME_DEFAULTS[key] };
    return { theme: 'crystal', themes, topmost: true, baseTransparency: 100, avatarData: '' };
  }

  function byId(id) {
    return document.getElementById(id);
  }

  function collectDom() {
    const ids = [
      'glassWidget', 'fullHud', 'miniHud', 'sideHud', 'brandAvatar', 'avatarPreview', 'avatarPick', 'avatarReset', 'avatarInput', 'savedPill', 'savedText', 'dateLabel',
      'todayDuration', 'runApps', 'weekAverage', 'weekBars', 'weekTotal', 'weekMax',
      'themeOptions', 'swatches', 'opacityRange', 'opacityValue', 'baseOpacityRange', 'baseOpacityValue', 'topmost',
      'customColor', 'tintHex', 'resetButton', 'railStatus', 'ringMount', 'memGb',
      'memFree', 'optimizeButton', 'cpuBar', 'cpuValue', 'gpuBar', 'gpuValue',
      'diskBar', 'diskValue', 'miniIcon', 'miniAppName', 'miniToday', 'miniMemPct',
      'sideIcon', 'sideLabel', 'sideMemPct', 'sideExpandButton',
      'miniOptimizeButton', 'expandButton', 'minimizeButton', 'toast',
    ];
    for (const id of ids) dom[id] = byId(id);
    dom.tabs = Array.from(document.querySelectorAll('[role="tab"]'));
    dom.panels = Array.from(document.querySelectorAll('[role="tabpanel"]'));
    dom.optimizeButtons = Array.from(document.querySelectorAll('[data-optimize]'));
    dom.optimizeLabel = dom.optimizeButton ? dom.optimizeButton.querySelector('.opt-label') : null;
    dom.themeButtons = new Map();
    dom.swatchButtons = new Map();
    dom.brandMark = document.querySelector('.g-brand-mark');
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function clampInt(value, min, max, fallback) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.round(clamp(number, min, max));
  }

  function normalizeHex(value, fallback) {
    if (typeof value !== 'string') return fallback;
    let text = value.trim().toLowerCase();
    if (/^#[0-9a-f]{3}$/.test(text)) {
      text = `#${text.slice(1).split('').map((part) => part + part).join('')}`;
    }
    return /^#[0-9a-f]{6}$/.test(text) ? text : fallback;
  }

  function normalizeAvatarData(value) {
    if (typeof value !== 'string') return '';
    const text = value.trim();
    if (!text || text.length > 700000) return '';
    return /^data:image\/(?:png|jpeg|webp|gif|svg\+xml);base64,/i.test(text) ? text : '';
  }

  function hexToRgb(hex) {
    const clean = normalizeHex(hex, '#7aa7ff').slice(1);
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }

  function solidRgb(hex) {
    const { r, g, b } = hexToRgb(hex);
    const lighten = (channel) => Math.round(channel + (255 - channel) * 0.8);
    return `${lighten(r)}, ${lighten(g)}, ${lighten(b)}`;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[character]));
  }

  function formatDateLabel(ms) {
    const date = new Date(Number(ms) || Date.now());
    return `${date.getMonth() + 1}月${date.getDate()}日 ${WD_LONG[date.getDay()]}`;
  }

  function formatDurationMs(ms, compact = false) {
    const totalSeconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const totalMinutes = Math.floor(totalSeconds / 60);
    if (compact) {
      if (totalMinutes < 1) return '0m';
      const hours = Math.floor(totalMinutes / 60);
      const minutes = totalMinutes % 60;
      return hours > 0 ? `${hours}h ${String(minutes).padStart(2, '0')}m` : `${minutes}m`;
    }
    if (totalSeconds === 0) return '0 分钟';
    if (totalSeconds < 60) return `${totalSeconds} 秒`;
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours === 0) return `${minutes} 分钟`;
    return minutes === 0 ? `${hours} 小时` : `${hours} 小时 ${String(minutes).padStart(2, '0')} 分`;
  }

  function formatBytes(bytes) {
    const value = Math.max(0, Number(bytes) || 0);
    if (value >= BYTES_GB) return `${(value / BYTES_GB).toFixed(2)} GB`;
    if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MB`;
    if (value >= 1024) return `${Math.round(value / 1024)} KB`;
    return `${Math.round(value)} B`;
  }

  function processNameKey(value) {
    return String(value || '').trim().toLowerCase().replace(/\.exe$/i, '');
  }

  function appIconHTML(type) {
    const normalized = typeof type === 'string' ? type.toLowerCase() : 'app';
    const icons = window.Demo && window.Demo.ICONS ? window.Demo.ICONS : null;
    if (ICON_TYPES.has(normalized) && icons && icons[normalized]) {
      return `<span class="app-icon icon-${normalized}" aria-hidden="true">${icons[normalized]}</span>`;
    }
    return `<span class="app-icon icon-app" aria-hidden="true">${APP_ICON_SVG}</span>`;
  }

  function appTone(type) {
    return TONES[type] || TONES.app;
  }

  function bindEvents() {
    dom.tabs.forEach((tab) => {
      tab.addEventListener('click', () => selectTab(tab.dataset.tab));
      tab.addEventListener('pointerenter', () => selectTab(tab.dataset.tab));
      tab.addEventListener('keydown', (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const index = dom.tabs.indexOf(tab);
        let next = index;
        if (event.key === 'ArrowRight') next = (index + 1) % dom.tabs.length;
        else if (event.key === 'ArrowLeft') next = (index - 1 + dom.tabs.length) % dom.tabs.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = dom.tabs.length - 1;
        selectTab(dom.tabs[next].dataset.tab, { focus: true });
      });
    });

    dom.themeOptions.addEventListener('click', (event) => {
      const button = event.target.closest('[data-theme-key]');
      if (!button) return;
      selectTheme(button.dataset.themeKey);
    });
    dom.swatches.addEventListener('click', (event) => {
      const button = event.target.closest('[data-swatch]');
      if (!button) return;
      setTint(button.dataset.swatch);
    });

    dom.opacityRange.addEventListener('input', () => {
      setTransparency(Number(dom.opacityRange.value));
    });
    dom.baseOpacityRange.addEventListener('input', () => {
      setBaseTransparency(Number(dom.baseOpacityRange.value));
    });
    dom.customColor.addEventListener('input', () => {
      setTint(dom.customColor.value);
    });
    dom.topmost.addEventListener('change', () => {
      settings.topmost = Boolean(dom.topmost.checked);
      markSettingsDirty(true);
    });
    dom.resetButton.addEventListener('click', resetAppearance);
    dom.avatarPick.addEventListener('click', () => dom.avatarInput.click());
    dom.avatarInput.addEventListener('change', () => { void handleAvatarSelection(); });
    dom.avatarReset.addEventListener('click', resetAvatar);

    dom.minimizeButton.addEventListener('click', () => {
      void changeMode('compact');
    });
    dom.expandButton.addEventListener('click', (event) => {
      event.stopPropagation();
      void changeMode('expanded');
    });
    dom.miniHud.addEventListener('click', (event) => {
      if (currentMode !== 'compact') return;
      if (event.target.closest('button, input, select, textarea, a, label')) return;
      void changeMode('expanded');
    });
    dom.sideExpandButton.addEventListener('click', (event) => {
      event.stopPropagation();
      void changeMode('expanded');
    });
    dom.sideHud.addEventListener('click', (event) => {
      if (currentMode !== 'compact') return;
      if (event.target.closest('button, input, select, textarea, a, label')) return;
      void changeMode('expanded');
    });

    for (const button of dom.optimizeButtons) {
      button.addEventListener('click', () => {
        void optimizeMemory();
      });
    }
  }

  function installWindowDragging() {
    if (!api || typeof api.setWindowPosition !== 'function' || typeof api.setDragging !== 'function') return;

    const interactiveSelector = 'button, input, label, select, textarea, a, [role="button"], [role="tab"], [data-no-drag]';
    let drag = null;
    let dragFrame = 0;
    let suppressClickUntil = 0;
    let holdPointer = null;

    function isInteractiveTarget(target, event) {
      if (!(target instanceof Element)) return true;
      if (target.closest(interactiveSelector)) return true;
      const scroller = target.closest('.g-app-list');
      if (scroller) {
        const scrollbarWidth = scroller.offsetWidth - scroller.clientWidth;
        if (scrollbarWidth > 0 && event.clientX >= scroller.getBoundingClientRect().right - scrollbarWidth) return true;
      }
      return false;
    }

    function applyDragPosition() {
      dragFrame = 0;
      if (!drag || !drag.last) return;
      const nextX = Math.round(drag.originX + drag.last.screenX - drag.startX);
      const nextY = Math.round(drag.originY + drag.last.screenY - drag.startY);
      if (Math.abs(nextX - drag.originX) > 1 || Math.abs(nextY - drag.originY) > 1) drag.moved = true;
      void api.setWindowPosition(nextX, nextY);
    }

    function finishDrag(event) {
      if (!drag) return;
      if (event && typeof event.pointerId === 'number' && event.pointerId !== drag.pointerId) return;
      holdPointer = null;
      if (dragFrame) {
        cancelAnimationFrame(dragFrame);
        dragFrame = 0;
      }
      applyDragPosition();
      const { moved, pointerId } = drag;
      drag = null;
      try {
        if (document.documentElement.hasPointerCapture(pointerId)) {
          document.documentElement.releasePointerCapture(pointerId);
        }
      } catch (_error) { /* pointer capture is optional */ }
      document.body.classList.remove('is-dragging');
      if (moved) suppressClickUntil = performance.now() + 200;
      const release = api.setDragging(false);
      if (moved) {
        Promise.resolve(release)
          .then(() => (typeof api.finishWindowDrag === 'function' ? api.finishWindowDrag() : null))
          .catch((error) => console.error('[小小桌面] drag settle failed', error));
      }
    }

    window.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || event.isPrimary === false) return;
      if (document.body.classList.contains('is-mode-animating')) return;
      if (drag) return;
      holdPointer = event.pointerId;
      if (isInteractiveTarget(event.target, event)) {
        void api.setDragging(true);
        return;
      }
      drag = {
        pointerId: event.pointerId,
        startX: event.screenX,
        startY: event.screenY,
        originX: window.screenX,
        originY: window.screenY,
        last: null,
        moved: false,
      };
      try {
        document.documentElement.setPointerCapture(event.pointerId);
      } catch (_error) { /* pointer capture is optional */ }
      document.body.classList.add('is-dragging');
      void api.setDragging(true);
    }, true);

    window.addEventListener('pointermove', (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      drag.last = { screenX: event.screenX, screenY: event.screenY };
      if (!dragFrame) dragFrame = requestAnimationFrame(applyDragPosition);
    }, true);

    window.addEventListener('pointerup', finishDrag, true);
    window.addEventListener('pointercancel', finishDrag, true);
    window.addEventListener('pointermove', (event) => {
      if (drag && event.pointerId === drag.pointerId && event.buttons === 0) finishDrag(event);
      else if (holdPointer === event.pointerId && event.buttons === 0) {
        holdPointer = null;
        if (!drag) void api.setDragging(false);
      }
    }, true);

    const releaseHold = (event) => {
      if (holdPointer === null || (event && typeof event.pointerId === 'number' && event.pointerId !== holdPointer)) return;
      holdPointer = null;
      if (!drag) void api.setDragging(false);
    };
    window.addEventListener('pointerup', releaseHold, true);
    window.addEventListener('pointercancel', releaseHold, true);

    window.addEventListener('click', (event) => {
      if (performance.now() < suppressClickUntil) {
        event.preventDefault();
        event.stopPropagation();
        suppressClickUntil = 0;
      }
    }, true);
    window.addEventListener('dragstart', (event) => event.preventDefault(), true);
  }

  function selectTab(name, options = {}) {
    if (!dom.tabs.length) return;
    const targetTab = dom.tabs.find((tab) => tab.dataset.tab === name) || dom.tabs[0];
    const targetName = targetTab.dataset.tab;
    dom.tabs.forEach((tab) => {
      const selected = tab === targetTab;
      tab.setAttribute('aria-selected', selected ? 'true' : 'false');
      tab.tabIndex = selected ? 0 : -1;
    });
    dom.panels.forEach((panel) => {
      panel.hidden = panel.dataset.panel !== targetName;
    });
    if (options.focus) targetTab.focus({ preventScroll: true });
  }

  function setupRing() {
    if (window.Demo && typeof window.Demo.ringHTML === 'function') {
      dom.ringMount.innerHTML = window.Demo.ringHTML();
    } else {
      dom.ringMount.innerHTML = '<div class="ring" style="--p:0" role="img" aria-label="内存占用暂无数据"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-track" cx="60" cy="60" r="52" pathLength="100"></circle><circle class="ring-val" cx="60" cy="60" r="52" pathLength="100"></circle></svg><div class="ring-center"><div class="ring-number"><strong data-mem-pct>--</strong><em>%</em></div><span class="ring-label">内存</span></div></div>';
    }
    dom.ring = dom.ringMount.querySelector('.ring');
    dom.ringNumber = dom.ringMount.querySelector('[data-mem-pct]');
  }

  function setRingValue(percent) {
    if (!dom.ring) return;
    if (percent == null || !Number.isFinite(Number(percent))) {
      dom.ring.style.setProperty('--p', '0');
      dom.ring.setAttribute('aria-label', '内存占用暂无数据');
      if (dom.ringNumber) dom.ringNumber.textContent = '--';
      return;
    }
    const rounded = Math.round(clamp(Number(percent), 0, 100));
    dom.ring.style.setProperty('--p', String(rounded));
    dom.ring.setAttribute('aria-label', `内存占用 ${rounded}%`);
    if (dom.ringNumber) dom.ringNumber.textContent = String(rounded);
  }

  function buildSettingsControls() {
    dom.themeOptions.innerHTML = THEME_KEYS.map((key) => {
      const meta = THEME_META[key];
      return `<button type="button" class="g-style-option" data-theme-key="${key}" aria-pressed="false" title="${escapeHtml(meta.title)}"><span class="g-style-dot" aria-hidden="true"></span>${escapeHtml(meta.label)}</button>`;
    }).join('');
    dom.themeButtons.clear();
    dom.themeOptions.querySelectorAll('[data-theme-key]').forEach((button) => {
      dom.themeButtons.set(button.dataset.themeKey, button);
    });

    dom.swatches.innerHTML = SWATCHES.map((swatch) => (
      `<button type="button" class="g-swatch" style="--swatch:${swatch.color}" data-swatch="${swatch.color}" aria-label="${escapeHtml(swatch.label)} ${swatch.color}" title="${escapeHtml(swatch.label)}" aria-pressed="false"></button>`
    )).join('');
    dom.swatchButtons.clear();
    dom.swatches.querySelectorAll('[data-swatch]').forEach((button) => {
      dom.swatchButtons.set(button.dataset.swatch, button);
    });
  }

  function applyTheme() {
    const key = THEME_KEYS.includes(settings.theme) ? settings.theme : 'crystal';
    const theme = settings.themes[key] || THEME_DEFAULTS[key];
    const meta = THEME_META[key];
    const rgb = hexToRgb(theme.tint);
    const t = clamp(Number(theme.transparency) || 0, 0, 100) / 100;

    document.body.classList.remove('theme-crystal', 'theme-cream', 'theme-aurora');
    document.body.classList.add(`theme-${key}`);
    document.body.dataset.theme = key;
    document.body.style.setProperty('--tint-rgb', `${rgb.r}, ${rgb.g}, ${rgb.b}`);
    for (const [name, [opaque, clear]] of Object.entries(meta.alpha)) {
      document.body.style.setProperty(name, (opaque + (clear - opaque) * t).toFixed(3));
    }
    const baseTransparency = Number.isFinite(Number(settings.baseTransparency))
      ? clamp(Number(settings.baseTransparency), 0, 100)
      : 100;
    document.body.style.setProperty('--solid-rgb', solidRgb(theme.tint));
    document.body.style.setProperty('--solid-alpha', (1 - baseTransparency / 100).toFixed(3));
  }

  function syncSettingsUI() {
    const theme = settings.themes[settings.theme] || THEME_DEFAULTS[settings.theme];
    if (!theme) return;

    for (const [key, button] of dom.themeButtons) {
      const active = key === settings.theme;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
      const dot = button.querySelector('.g-style-dot');
      if (dot) dot.style.background = (settings.themes[key] || THEME_DEFAULTS[key]).tint;
    }
    for (const [color, button] of dom.swatchButtons) {
      const active = color === theme.tint;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    dom.opacityRange.value = String(theme.transparency);
    dom.opacityValue.textContent = `${theme.transparency}%`;
    dom.opacityRange.setAttribute('aria-valuetext', `玻璃透明度 ${theme.transparency}%`);
    const baseTransparency = clampInt(settings.baseTransparency, 0, 100, 100);
    dom.baseOpacityRange.value = String(baseTransparency);
    dom.baseOpacityValue.textContent = `${baseTransparency}%`;
    dom.baseOpacityRange.setAttribute('aria-valuetext', `底板透明度 ${baseTransparency}%`);
    dom.topmost.checked = Boolean(settings.topmost);
    dom.customColor.value = theme.tint;
    dom.tintHex.textContent = theme.tint.toUpperCase();
  }

  function applySettingsPayload(payload) {
    if (!payload || typeof payload !== 'object') return;
    if (THEME_KEYS.includes(payload.theme)) settings.theme = payload.theme;
    if (payload.themes && typeof payload.themes === 'object') {
      for (const key of THEME_KEYS) {
        const incoming = payload.themes[key];
        if (!incoming || typeof incoming !== 'object') continue;
        settings.themes[key] = {
          tint: normalizeHex(incoming.tint, settings.themes[key].tint),
          transparency: clampInt(incoming.transparency, 0, 100, settings.themes[key].transparency),
        };
      }
    }
    if (typeof payload.topmost === 'boolean') settings.topmost = payload.topmost;
    if (payload.baseTransparency !== undefined) {
      settings.baseTransparency = clampInt(payload.baseTransparency, 0, 100, settings.baseTransparency);
    }
    if (payload.avatarData !== undefined) settings.avatarData = normalizeAvatarData(payload.avatarData);
    applyTheme();
    syncSettingsUI();
    renderAvatar();
    if (state) renderMini();
  }

  function settingsSnapshot() {
    const themes = {};
    for (const key of THEME_KEYS) themes[key] = { ...settings.themes[key] };
    return {
      theme: settings.theme,
      themes,
      topmost: Boolean(settings.topmost),
      baseTransparency: clampInt(settings.baseTransparency, 0, 100, 100),
      avatarData: normalizeAvatarData(settings.avatarData),
    };
  }

  function renderAvatar() {
    const data = normalizeAvatarData(settings.avatarData);
    settings.avatarData = data;
    if (dom.brandAvatar) {
      dom.brandAvatar.hidden = !data;
      if (data) dom.brandAvatar.src = data;
      else dom.brandAvatar.removeAttribute('src');
    }
    if (dom.brandMark) dom.brandMark.classList.toggle('has-avatar', Boolean(data));
    if (dom.avatarPreview) {
      dom.avatarPreview.innerHTML = data
        ? `<img src="${escapeHtml(data)}" alt="">`
        : '<span class="g-avatar-empty">默认</span>';
    }
    if (dom.avatarReset) dom.avatarReset.disabled = !data;
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('读取图片失败'));
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(file);
    });
  }

  function loadImageSource(src) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('无法识别这张图片'));
      image.src = src;
    });
  }

  async function prepareAvatarData(file) {
    if (!file || !/^image\//i.test(file.type || '')) throw new Error('请选择图片文件');
    if (file.size > 5 * 1024 * 1024) throw new Error('图片请小于 5 MB');
    const source = await readFileAsDataUrl(file);
    const image = await loadImageSource(source);
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height) throw new Error('无法读取图片尺寸');
    const side = Math.min(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法处理这张图片');
    context.drawImage(image, Math.round((width - side) / 2), Math.round((height - side) / 2), side, side, 0, 0, 128, 128);
    return canvas.toDataURL('image/png');
  }

  async function handleAvatarSelection() {
    const file = dom.avatarInput && dom.avatarInput.files ? dom.avatarInput.files[0] : null;
    if (dom.avatarInput) dom.avatarInput.value = '';
    if (!file) return;
    try {
      settings.avatarData = await prepareAvatarData(file);
      renderAvatar();
      renderMini();
      markSettingsDirty(true);
      showToast('软件头像已更新');
    } catch (error) {
      console.error('[小小桌面] avatar update failed', error);
      showToast(String((error && error.message) || '头像更新失败'), 'error');
    }
  }

  function resetAvatar() {
    if (!settings.avatarData) return;
    settings.avatarData = '';
    renderAvatar();
    renderMini();
    markSettingsDirty(true);
    showToast('已恢复默认头像');
  }

  function setSaved(text, isError = false) {
    if (!dom.savedText) return;
    dom.savedText.textContent = text;
    dom.savedPill.classList.toggle('is-error', Boolean(isError));
    dom.savedPill.title = isError ? '设置尚未保存，请修改任一选项重试' : '设置已保存到本机';
  }

  function selectTheme(key) {
    if (!THEME_KEYS.includes(key) || key === settings.theme) return;
    settings.theme = key;
    applyTheme();
    syncSettingsUI();
    markSettingsDirty(true);
  }

  function setTint(value) {
    const hex = normalizeHex(value, null);
    if (!hex) return;
    const theme = settings.themes[settings.theme];
    if (!theme || theme.tint === hex) return;
    theme.tint = hex;
    applyTheme();
    syncSettingsUI();
    markSettingsDirty(false);
  }

  function setTransparency(value) {
    const theme = settings.themes[settings.theme];
    if (!theme) return;
    const next = clampInt(value, 0, 100, theme.transparency);
    if (next === theme.transparency) return;
    theme.transparency = next;
    applyTheme();
    syncSettingsUI();
    markSettingsDirty(false);
  }

  function setBaseTransparency(value) {
    const next = clampInt(value, 0, 100, settings.baseTransparency);
    if (next === settings.baseTransparency) return;
    settings.baseTransparency = next;
    applyTheme();
    syncSettingsUI();
    markSettingsDirty(false);
  }

  function resetAppearance() {
    const key = settings.theme;
    settings.themes[key] = { ...THEME_DEFAULTS[key] };
    settings.topmost = true;
    settings.baseTransparency = 100;
    applyTheme();
    syncSettingsUI();
    markSettingsDirty(true);
    showToast('已恢复当前玻璃风格的默认外观');
  }

  function markSettingsDirty(immediate) {
    settingsDirty = true;
    settingsSaveFailed = false;
    setSaved('保存中');
    window.clearTimeout(saveTimer);
    if (immediate) {
      void flushSettings();
    } else {
      saveTimer = window.setTimeout(() => {
        saveTimer = 0;
        void flushSettings();
      }, 120);
    }
  }

  async function flushSettings() {
    if (settingsInFlight || !settingsDirty) return;
    settingsDirty = false;
    settingsInFlight = true;
    try {
      const result = await api.updateSettings(settingsSnapshot());
      if (!settingsDirty) {
        applySettingsPayload(result);
        setSaved('已保存');
      }
    } catch (error) {
      console.error('[小小桌面] settings save failed', error);
      settingsDirty = true;
      settingsSaveFailed = true;
      setSaved('未保存', true);
      showToast('设置保存失败，请稍后重试', 'error');
    } finally {
      settingsInFlight = false;
      if (settingsDirty && !settingsSaveFailed) {
        window.clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => {
          saveTimer = 0;
          void flushSettings();
        }, 120);
      }
    }
  }

  function showToast(message, kind = 'info') {
    if (!dom.toast) return;
    if (currentMode === 'compact' && kind !== 'error') return;
    dom.toast.textContent = message;
    dom.toast.title = message;
    dom.toast.classList.toggle('is-error', kind === 'error');
    dom.toast.classList.add('is-show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      dom.toast.classList.remove('is-show');
    }, 3000);
  }

  function setOptimizeBusy(busy) {
    for (const button of dom.optimizeButtons) {
      button.disabled = busy;
      button.classList.toggle('is-busy', busy);
      button.setAttribute('aria-busy', busy ? 'true' : 'false');
    }
    if (dom.optimizeLabel) dom.optimizeLabel.textContent = busy ? '正在优化…' : '快速优化内存';
    if (dom.miniOptimizeButton) {
      const label = busy ? '正在优化内存' : '快速优化内存';
      dom.miniOptimizeButton.setAttribute('aria-label', label);
      dom.miniOptimizeButton.title = label;
    }
  }

  async function optimizeMemory() {
    if (optimizeBusy) return;
    optimizeBusy = true;
    setOptimizeBusy(true);
    const started = performance.now();
    try {
      const result = await api.optimizeMemory();
      const remaining = 380 - (performance.now() - started);
      if (remaining > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, remaining));
      }
      if (!result || result.ok === false) {
        showToast(`内存优化失败：${(result && result.error) || '未知错误'}`, 'error');
        return;
      }
      const before = Number(result.before && result.before.percent);
      const after = Number(result.after && result.after.percent);
      const released = Math.max(0, Number(result.released) || 0);
      const message = Number.isFinite(before) && Number.isFinite(after)
        ? `内存已优化：${Math.round(before)}% → ${Math.round(after)}%，释放 ${formatBytes(released)}`
        : `内存已优化，释放 ${formatBytes(released)}`;
      showToast(message);
    } catch (error) {
      console.error('[小小桌面] optimize failed', error);
      showToast('内存优化失败，请稍后重试', 'error');
    } finally {
      optimizeBusy = false;
      setOptimizeBusy(false);
    }
  }

  function applyDock(side) {
    dockSide = side === 'left' || side === 'right' ? side : null;
    document.body.dataset.dock = dockSide || 'none';
  }

  function applyMode(requested, options = {}) {
    if (Object.prototype.hasOwnProperty.call(options, 'dock')) applyDock(options.dock);
    const next = requested === 'compact' ? 'compact' : 'expanded';
    const initial = Boolean(options.initial);
    const compact = next === 'compact';
    const docked = compact && Boolean(dockSide);
    const focusWasInFull = Boolean(document.activeElement && dom.fullHud.contains(document.activeElement));
    const focusWasInMini = Boolean(document.activeElement && dom.miniHud.contains(document.activeElement));
    const focusWasInSide = Boolean(document.activeElement && dom.sideHud.contains(document.activeElement));

    currentMode = next;
    document.body.dataset.mode = next;
    document.body.dataset.dock = dockSide || 'none';
    dom.glassWidget.classList.toggle('is-compact', compact);
    dom.fullHud.inert = compact;
    dom.miniHud.inert = !compact || docked;
    dom.sideHud.inert = !docked;
    dom.fullHud.setAttribute('aria-hidden', String(compact));
    dom.miniHud.setAttribute('aria-hidden', String(!compact || docked));
    dom.sideHud.setAttribute('aria-hidden', String(!docked));
    dom.minimizeButton.setAttribute('aria-expanded', String(!compact));

    if (compact) {
      window.clearTimeout(toastTimer);
      if (dom.toast) dom.toast.classList.remove('is-show');
      if (!initial && focusWasInFull) (docked ? dom.sideExpandButton : dom.expandButton).focus({ preventScroll: true });
    } else if (!initial && (focusWasInMini || focusWasInSide)) {
      const selected = dom.tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') || dom.tabs[0];
      if (selected) selected.focus({ preventScroll: true });
    }
  }

  function startModeTransition() {
    document.body.classList.add('is-mode-animating');
    window.clearTimeout(modeAnimationTimer);
    modeAnimationTimer = window.setTimeout(() => {
      modeAnimationTimer = 0;
      document.body.classList.remove('is-mode-animating');
    }, MODE_ANIMATION_FALLBACK_MS);
  }

  function finishModeTransition() {
    window.clearTimeout(modeAnimationTimer);
    modeAnimationTimer = 0;
    document.body.classList.remove('is-mode-animating');
  }

  async function changeMode(requested) {
    const target = requested === 'compact' ? 'compact' : 'expanded';
    if (modeBusy || target === currentMode || document.body.classList.contains('is-mode-animating')) return;
    const previous = currentMode;
    modeBusy = true;
    applyMode(target);
    startModeTransition();
    try {
      const result = await api.setWindowMode(target);
      const actual = result && result.mode === 'compact' ? 'compact' : 'expanded';
      if (actual !== currentMode) applyMode(actual);
    } catch (error) {
      console.error('[小小桌面] window mode failed', error);
      finishModeTransition();
      applyMode(previous);
      showToast('窗口模式切换失败，请重试', 'error');
    } finally {
      modeBusy = false;
    }
  }

  function renderHeader() {
    const now = Number(state && state.now) || Date.now();
    dom.dateLabel.textContent = formatDateLabel(now);
    const totalMs = Math.max(0, Number(state && state.usage && state.usage.totalMs) || 0);
    dom.todayDuration.textContent = formatDurationMs(totalMs);
  }

  function renderApps() {
    const today = state && state.usage && Array.isArray(state.usage.todayApps) ? state.usage.todayApps : [];
    const activeApp = state && state.active ? state.active : null;
    const activeId = activeApp ? activeApp.id : null;
    const running = new Set((state && Array.isArray(state.runningNames) ? state.runningNames : []).map(processNameKey).filter(Boolean));
    const seen = new Set();
    const apps = [];

    for (const app of today) {
      if (!app || !app.id || seen.has(app.id)) continue;
      seen.add(app.id);
      apps.push({ ...app, ms: Math.max(0, Number(app.ms) || 0) });
    }
    if (activeApp && activeApp.id && !seen.has(activeApp.id)) {
      apps.unshift({ ...activeApp, ms: 0 });
      seen.add(activeApp.id);
    }
    apps.sort((a, b) => {
      const aActive = a.id === activeId ? 1 : 0;
      const bActive = b.id === activeId ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      return b.ms - a.ms;
    });

    const scrollTop = dom.runApps.scrollTop;
    if (!apps.length) {
      dom.runApps.innerHTML = '<div class="g-empty">还没有用量记录。使用其他程序后，这里会出现今日使用时长。</div>';
      dom.runApps.scrollTop = 0;
      return;
    }

    const maxMs = apps.reduce((max, app) => Math.max(max, app.ms), 0);
    dom.runApps.innerHTML = apps.map((app) => {
      const label = app.label || app.name || app.path || '应用程序';
      const runningNow = app.id === activeId || running.has(processNameKey(app.name || String(app.id).split('|')[0]));
      const status = app.id === activeId ? '正在运行' : (runningNow ? '后台运行' : '');
      const type = typeof app.type === 'string' ? app.type.toLowerCase() : 'app';
      const width = maxMs > 0 ? Math.max(0, Math.min(100, (app.ms / maxMs) * 100)) : 0;
      const tip = `${label}\n今日 ${formatDurationMs(app.ms)}${status ? ` · ${status}` : ''}`;
      return `<div class="app-row has-bar g-app-row${app.id === activeId ? ' is-active' : ''}" title="${escapeHtml(tip)}">
        ${appIconHTML(type)}
        <div class="app-info">
          <span class="app-name">${escapeHtml(label)}</span>
          ${status ? `<span class="app-meta">${escapeHtml(status)}</span>` : ''}
        </div>
        <div class="app-bar" aria-hidden="true"><i style="width:${width.toFixed(2)}%;background:${appTone(type)}"></i></div>
        <span class="app-time">${escapeHtml(formatDurationMs(app.ms))}</span>
      </div>`;
    }).join('');
    dom.runApps.scrollTop = scrollTop;
  }

  function renderWeek() {
    const source = state && state.usage && Array.isArray(state.usage.week) ? state.usage.week : [];
    const week = source.map((item, index) => ({
      key: String(item && item.key != null ? item.key : index),
      label: String(item && item.label != null ? item.label : ''),
      dateLabel: String(item && item.dateLabel != null ? item.dateLabel : ''),
      isToday: Boolean(item && item.isToday),
      totalMs: Math.max(0, Number(item && item.totalMs) || 0),
    }));
    const signature = week.map((day) => `${day.key}|${day.label}|${day.dateLabel}|${day.isToday ? 1 : 0}`).join('~');

    if (signature !== weekSignature) {
      weekSignature = signature;
      dom.weekBars.innerHTML = week.map((day) => (
        `<div class="bar-col${day.isToday ? ' is-today' : ''}">
          <div class="bar-track"><span class="bar"></span></div>
          <span class="bar-day">${escapeHtml(day.label)}</span>
        </div>`
      )).join('');
    }

    const totalMs = week.reduce((sum, day) => sum + day.totalMs, 0);
    const maxMs = week.reduce((max, day) => Math.max(max, day.totalMs), 0);
    const scale = Math.max(2 * 3600000, maxMs);

    week.forEach((day, index) => {
      const column = dom.weekBars.children[index];
      if (!column) return;
      const bar = column.querySelector('.bar');
      if (bar) {
        const percent = maxMs > 0 ? Math.min(100, (day.totalMs / scale) * 100) : 0;
        bar.style.setProperty('--h', `${percent.toFixed(1)}%`);
        bar.style.minHeight = day.totalMs > 0 ? '' : '0px';
      }
      column.title = `${day.dateLabel || day.label || ''} · ${formatDurationMs(day.totalMs)}`;
    });

    dom.weekAverage.textContent = `日均 ${formatDurationMs(week.length ? totalMs / week.length : 0)}`;
    dom.weekTotal.textContent = formatDurationMs(totalMs);
    dom.weekMax.textContent = formatDurationMs(maxMs);
    dom.weekBars.setAttribute('aria-label', `最近 7 天每日使用时长，共 ${formatDurationMs(totalMs)}`);
  }

  function setMetric(bar, valueElement, value) {
    if (!bar || !valueElement) return;
    const number = value == null ? NaN : Number(value);
    if (!Number.isFinite(number)) {
      bar.style.setProperty('--v', '0%');
      valueElement.textContent = '--';
      return;
    }
    const percent = clamp(number, 0, 100);
    bar.style.setProperty('--v', `${percent}%`);
    valueElement.textContent = `${Math.round(percent)}%`;
  }

  function renderRail() {
    const snapshot = state && state.snapshot ? state.snapshot : null;
    const memory = snapshot && snapshot.memory ? snapshot.memory : null;
    let memoryPercent = null;

    if (memory && Number(memory.total) > 0) {
      const total = Number(memory.total);
      const used = Number(memory.used);
      const rawPercent = Number(memory.percent);
      memoryPercent = Number.isFinite(rawPercent) ? rawPercent : (Number.isFinite(used) ? (used / total) * 100 : null);
      dom.memGb.textContent = `${(used / BYTES_GB).toFixed(1)} / ${(total / BYTES_GB).toFixed(1)} GB`;
      const available = Number.isFinite(Number(memory.available)) ? Number(memory.available) : total - used;
      dom.memFree.textContent = `可用 ${(Math.max(0, available) / BYTES_GB).toFixed(1)} GB`;
      dom.miniMemPct.textContent = memoryPercent == null ? '--' : String(Math.round(clamp(memoryPercent, 0, 100)));
      dom.sideMemPct.textContent = dom.miniMemPct.textContent;
    } else {
      dom.memGb.textContent = '暂无数据';
      dom.memFree.textContent = '等待系统数据';
      dom.miniMemPct.textContent = '--';
      dom.sideMemPct.textContent = '--';
    }
    setRingValue(memoryPercent);

    setMetric(dom.cpuBar, dom.cpuValue, snapshot ? snapshot.cpu : null);
    setMetric(dom.gpuBar, dom.gpuValue, state ? state.gpuPercent : null);
    setMetric(dom.diskBar, dom.diskValue, snapshot && snapshot.disk ? snapshot.disk.percent : null);

    const status = (state && state.helperStatus) || 'starting';
    const info = HELPER_STATUS[status] || HELPER_STATUS.starting;
    dom.railStatus.textContent = info.label;
    dom.railStatus.classList.toggle('is-error', info.error);
    dom.railStatus.title = state && state.helperError ? String(state.helperError) : '实时监控';
  }

  function miniIconHTML(type) {
    if (settings.avatarData) {
      return `<img class="g-mini-avatar" src="${escapeHtml(settings.avatarData)}" alt="" draggable="false">`;
    }
    return appIconHTML(type || 'app');
  }

  function renderMini() {
    const target = state && state.active ? state.active : (state && state.recentApp ? state.recentApp : null);
    const todayApps = state && state.usage && Array.isArray(state.usage.todayApps) ? state.usage.todayApps : [];
    const today = target ? todayApps.find((app) => app && app.id === target.id) : null;
    const type = target ? (target.type || 'app') : 'app';
    const todayText = formatDurationMs(today ? today.ms : 0, true);
    dom.miniIcon.innerHTML = miniIconHTML(type);
    dom.miniAppName.textContent = target ? (target.label || target.name || target.path || '应用程序') : '小小桌面';
    dom.miniToday.textContent = todayText;
    dom.sideIcon.innerHTML = dom.miniIcon.innerHTML;
    dom.sideLabel.textContent = `今日 ${todayText}`;
  }

  function renderState(nextState) {
    if (!nextState || typeof nextState !== 'object') return;
    state = nextState;
    renderHeader();
    renderApps();
    renderWeek();
    renderRail();
    renderMini();
  }

  async function init() {
    collectDom();
    setupRing();
    buildSettingsControls();
    applyTheme();
    syncSettingsUI();
    applyMode('expanded', { initial: true });
    dom.dateLabel.textContent = formatDateLabel(Date.now());
    setSaved('读取中');

    if (!api) {
      setSaved('未连接', true);
      dom.railStatus.textContent = '初始化失败';
      dom.railStatus.classList.add('is-error');
      dom.railStatus.title = '桌面接口未加载';
      showToast('桌面接口未加载，请重新启动程序', 'error');
      return;
    }

    bindEvents();
    installWindowDragging();

    try {
      const boot = await api.getBootstrap();
      if (boot && boot.settings) applySettingsPayload(boot.settings);
      const bootMode = boot && boot.mode ? boot.mode : (boot && boot.settings && boot.settings.mode);
      if (bootMode) applyMode(bootMode, { initial: true, dock: boot && (boot.dock === 'left' || boot.dock === 'right') ? boot.dock : null });
      if (boot && boot.state) renderState(boot.state);
      setSaved('已保存');
    } catch (error) {
      console.error('[小小桌面] bootstrap failed', error);
      setSaved('未连接', true);
      dom.railStatus.textContent = '初始化失败';
      dom.railStatus.classList.add('is-error');
      dom.railStatus.title = String((error && error.message) || error || '初始化失败');
      showToast('程序初始化失败，部分功能不可用', 'error');
    }

    api.onWindowMode((payload) => {
      const mode = typeof payload === 'string' ? payload : (payload && payload.mode);
      const options = payload && typeof payload === 'object' && Object.prototype.hasOwnProperty.call(payload, 'dock')
        ? { dock: payload.dock }
        : {};
      applyMode(mode, options);
      startModeTransition();
    });
    if (typeof api.onWindowModeSettled === 'function') {
      api.onWindowModeSettled(finishModeTransition);
    }
    api.onState((next) => {
      try {
        renderState(next);
      } catch (error) {
        console.error('[小小桌面] render failed', error);
      }
    });

    try {
      await api.rendererReady();
    } catch (error) {
      console.error('[小小桌面] renderer ready failed', error);
    }
  }

  init().catch((error) => {
    console.error('[小小桌面] init failed', error);
    const saved = byId('savedText');
    if (saved) saved.textContent = '初始化失败';
    const rail = byId('railStatus');
    if (rail) {
      rail.textContent = '初始化失败';
      rail.classList.add('is-error');
    }
  });
})();
