(function () {
  'use strict';

  const THEMES = {
    crystal: {
      name: '清透玻璃',
      defaultTint: '#7aa7ff',
      defaultTransparency: 65,
      alpha: {
        w1: [0.78, 0.32],
        w2: [0.58, 0.2],
        tint: [0.26, 0.1],
      },
    },
    cream: {
      name: '柔雾奶油',
      defaultTint: '#ffbe85',
      defaultTransparency: 55,
      alpha: {
        w1: [0.86, 0.46],
        w2: [0.7, 0.34],
        tint: [0.22, 0.08],
      },
    },
    aurora: {
      name: '虹彩玻璃',
      defaultTint: '#b6a0ff',
      defaultTransparency: 70,
      alpha: {
        w1: [0.68, 0.24],
        w2: [0.5, 0.16],
        tint: [0.36, 0.12],
      },
    },
  };

  const SWATCHES = [
    { name: '冰蓝', hex: '#7aa7ff' },
    { name: '樱粉', hex: '#ff9fc8' },
    { name: '蜜桃', hex: '#ffbe85' },
    { name: '薄荷', hex: '#8fe4d1' },
    { name: '鸢尾紫', hex: '#b6a0ff' },
    { name: '雾银', hex: '#9fb4c7' },
  ];

  const themeKey = document.body.dataset.theme || 'crystal';
  const theme = THEMES[themeKey] || THEMES.crystal;

  const ICON_BRAND = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="5.2" y="5.2" width="5.4" height="5.4" rx="1.5"></rect>
    <rect x="13.4" y="5.2" width="5.4" height="5.4" rx="1.5"></rect>
    <rect x="5.2" y="13.4" width="5.4" height="5.4" rx="1.5"></rect>
    <rect x="13.4" y="13.4" width="5.4" height="5.4" rx="1.5"></rect>
  </svg>`;

  const ICON_SPARK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M12 3.5c.6 4.4 2.6 6.4 7 7-4.4.6-6.4 2.6-7 7-.6-4.4-2.6-6.4-7-7 4.4-.6 6.4-2.6 7-7Z"></path>
    <path d="M19 2.5v3M17.5 4h3"></path>
  </svg>`;

  const ICON_UP = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="m6 15 6-6 6 6"></path>
  </svg>`;

  const ICON_DOWN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="m6 9 6 6 6-6"></path>
  </svg>`;

  const metricSpecs = [
    { key: 'cpu', name: 'CPU', tone: '#0a84ff' },
    { key: 'gpu', name: 'GPU', tone: '#af52de' },
    { key: 'disk', name: '磁盘', tone: '#ff9f0a' },
  ];

  const metricsHTML = metricSpecs
    .map((metric) => {
      const value = window.Demo && window.Demo.METRICS ? window.Demo.METRICS[metric.key] : 0;
      return `<div class="metric">
        <span class="metric-name">${metric.name}</span>
        <div class="metric-track"><i style="--v:${value}%;--tone:${metric.tone}"></i></div>
        <span class="metric-val">${value}%</span>
      </div>`;
    })
    .join('');

  const markup = `<section class="widget g-widget" id="glassWidget" aria-label="程序小桌面 · ${theme.name}">
    <div class="g-full">
      <header class="g-head">
        <div class="g-brand">
          <span class="g-brand-mark" aria-hidden="true">${ICON_BRAND}</span>
          <div class="g-brand-copy">
            <h1>程序小桌面</h1>
            <p><span data-date></span> · 当日记忆</p>
          </div>
        </div>
        <div class="g-tabs" role="tablist" aria-label="界面切换">
          <button type="button" role="tab" id="tab-run" aria-controls="panel-run" aria-selected="true" tabindex="0" data-tab="run">运行</button>
          <button type="button" role="tab" id="tab-week" aria-controls="panel-week" aria-selected="false" tabindex="-1" data-tab="week">7 天</button>
          <button type="button" role="tab" id="tab-settings" aria-controls="panel-settings" aria-selected="false" tabindex="-1" data-tab="settings">设置</button>
        </div>
        <div class="g-head-actions">
          <span class="pill g-saved"><span class="dot" aria-hidden="true"></span>已保存</span>
          <button class="icon-btn" type="button" data-minimize aria-label="收起为迷你条" aria-expanded="true" title="收起为迷你条">${ICON_UP}</button>
        </div>
      </header>

      <div class="g-body">
        <div class="g-main">
          <section class="g-panel" id="panel-run" role="tabpanel" aria-labelledby="tab-run" data-panel="run">
            <div class="g-subhead">
              <h2>今日程序</h2>
              <span data-today-duration></span>
            </div>
            <div class="app-list g-app-list" id="runApps"></div>
          </section>

          <section class="g-panel" id="panel-week" role="tabpanel" aria-labelledby="tab-week" data-panel="week" hidden>
            <div class="g-subhead">
              <h2>过去 7 天记忆</h2>
              <span data-week-average></span>
            </div>
            <div class="bars g-bars" id="weekBars" role="img" aria-label="最近 7 天每日使用时长柱状图"></div>
            <div class="g-week-foot">
              <span>本周总计 <b data-week-total></b></span>
              <span>单日最高 <b data-week-max></b></span>
            </div>
          </section>

          <section class="g-panel" id="panel-settings" role="tabpanel" aria-labelledby="tab-settings" data-panel="settings" hidden>
            <div class="g-subhead">
              <h2>外观设置</h2>
              <button class="g-reset" type="button" data-reset>恢复默认</button>
            </div>
            <div class="g-settings">
              <div class="g-param-row">
                <span class="g-param-label">玻璃颜色</span>
                <div class="g-swatches" id="swatches" role="group" aria-label="预设玻璃颜色"></div>
              </div>
              <label class="g-param-row" for="opacityRange">
                <span class="g-param-label">玻璃透明度</span>
                <input class="g-range" id="opacityRange" type="range" min="0" max="100" step="1">
                <span class="g-range-val" id="opacityValue"></span>
              </label>
              <div class="g-param-row">
                <span class="g-param-label">窗口置顶</span>
                <label class="g-switch" title="窗口置顶（演示开关）">
                  <input id="topmost" type="checkbox">
                  <span class="g-switch-track" aria-hidden="true"></span>
                  <span class="sr-only">窗口置顶</span>
                </label>
                <span class="g-row-note">演示开关</span>
              </div>
              <div class="g-param-row">
                <span class="g-param-label">自定义颜色</span>
                <label class="g-custom-color" title="选择任意玻璃颜色">
                  <input id="customColor" type="color" aria-label="自定义玻璃颜色">
                </label>
                <span class="g-hex" id="tintHex"></span>
              </div>
            </div>
          </section>
        </div>

        <aside class="g-rail" aria-label="系统状态">
          <div class="g-rail-head">
            <h2>系统状态</h2>
            <span>实时</span>
          </div>
          <div class="g-memory">
            <div class="g-ring" id="ringMount"></div>
            <div class="g-mem-copy">
              <span data-mem-gb>11.8 / 15.7 GB</span>
              <span data-mem-free>可用 3.9 GB</span>
            </div>
          </div>
          <button class="opt-btn g-opt" type="button" data-optimize>
            ${ICON_SPARK}
            <span class="opt-label">快速优化内存</span>
          </button>
          <div class="metric-list g-metrics">${metricsHTML}</div>
        </aside>
      </div>
    </div>

    <div class="g-mini" id="miniHud" role="group" aria-label="程序小桌面迷你条" aria-hidden="true">
      <span class="g-mini-icon" id="miniIcon"></span>
      <div class="g-mini-copy">
        <strong>VS Code</strong>
        <span>今日 <span data-today-compact></span></span>
      </div>
      <div class="g-mini-actions">
        <span class="g-mini-mem"><em>内存</em><strong><span data-mem-pct>75</span>%</strong></span>
        <button class="opt-btn opt-btn--icon" type="button" data-optimize aria-label="快速优化内存" title="快速优化内存">${ICON_SPARK}</button>
        <button class="icon-btn" type="button" data-expand aria-label="展开程序小桌面" title="展开">${ICON_DOWN}</button>
      </div>
    </div>
  </section>`;

  const mount = document.getElementById('glassMount');
  if (!mount) return;
  mount.innerHTML = markup;

  const widget = document.getElementById('glassWidget');
  if (!widget) return;

  /* Reuse the first-round demo data/helpers. */
  const miniIcon = document.getElementById('miniIcon');
  if (miniIcon) miniIcon.innerHTML = window.Demo.appIcon(window.Demo.APPS[0]);

  const ringMount = document.getElementById('ringMount');
  if (ringMount) ringMount.innerHTML = window.Demo.ringHTML();

  window.Demo.mountApps('#runApps', { bar: true, meta: true });
  window.Demo.mountWeekBars('#weekBars');

  const week = window.Demo.weekData();
  const weekTotalHours = week.reduce((sum, day) => sum + day.hours, 0);
  const weekMaxHours = Math.max(...week.map((day) => day.hours));
  document.querySelectorAll('[data-week-total]').forEach((el) => {
    el.textContent = window.Demo.formatHours(weekTotalHours);
  });
  document.querySelectorAll('[data-week-max]').forEach((el) => {
    el.textContent = window.Demo.formatHours(weekMaxHours);
  });

  window.Demo.init();

  /* ---------- Tabs ---------- */

  const tabs = Array.from(widget.querySelectorAll('[role="tab"]'));
  const panels = Array.from(widget.querySelectorAll('[role="tabpanel"]'));

  function selectTab(name, focus = false) {
    if (!tabs.some((tab) => tab.dataset.tab === name)) return;
    tabs.forEach((tab) => {
      const active = tab.dataset.tab === name;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active && focus) tab.focus({ preventScroll: true });
    });
    panels.forEach((panel) => {
      panel.hidden = panel.dataset.panel !== name;
    });
  }

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => selectTab(tab.dataset.tab));
  });

  const tablist = widget.querySelector('.g-tabs');
  if (tablist) {
    tablist.addEventListener('keydown', (event) => {
      const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
      if (!keys.includes(event.key)) return;
      const current = tabs.indexOf(document.activeElement);
      if (current < 0) return;
      event.preventDefault();
      let next = current;
      if (event.key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length;
      if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = tabs.length - 1;
      selectTab(tabs[next].dataset.tab, true);
    });
  }

  const query = new URLSearchParams(window.location.search);
  selectTab(query.get('tab') || 'run');

  /* ---------- Glass settings ---------- */

  const STORAGE_KEY = `program-desktop-glass-demo-v1:${themeKey}`;

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function normalizeHex(value) {
    if (typeof value !== 'string') return null;
    const v = value.trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(v)) return v;
    if (/^#[0-9a-f]{3}$/.test(v)) {
      return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
    }
    return null;
  }

  function hexToRgbString(hex) {
    const value = hex.replace('#', '');
    return `${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(
      value.slice(4, 6),
      16
    )}`;
  }

  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch (error) {
    stored = {};
  }
  if (!stored || typeof stored !== 'object') stored = {};

  const storedTransparency = Number(stored.transparency);
  const state = {
    tint: normalizeHex(stored.tint) || theme.defaultTint,
    transparency: Number.isFinite(storedTransparency)
      ? clamp(storedTransparency, 0, 100)
      : theme.defaultTransparency,
    topmost: typeof stored.topmost === 'boolean' ? stored.topmost : true,
  };

  function persistState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          tint: state.tint,
          transparency: state.transparency,
          topmost: state.topmost,
        })
      );
    } catch (error) {
      /* localStorage may be unavailable (e.g. file:// restrictions); demo still works. */
    }
  }

  const swatchWrap = document.getElementById('swatches');
  SWATCHES.forEach((swatch) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'g-swatch';
    button.dataset.tint = swatch.hex;
    button.style.setProperty('--swatch', swatch.hex);
    button.title = swatch.name;
    button.setAttribute('aria-label', `玻璃颜色：${swatch.name}`);
    button.setAttribute('aria-pressed', 'false');
    if (swatchWrap) swatchWrap.appendChild(button);
  });

  const swatches = swatchWrap ? Array.from(swatchWrap.querySelectorAll('.g-swatch')) : [];
  const opacityRange = document.getElementById('opacityRange');
  const opacityValue = document.getElementById('opacityValue');
  const customColor = document.getElementById('customColor');
  const tintHex = document.getElementById('tintHex');
  const topmostToggle = document.getElementById('topmost');
  const resetButton = widget.querySelector('[data-reset]');

  function setTint(value, persist = true) {
    const hex = normalizeHex(value);
    if (!hex) return;
    state.tint = hex;
    widget.style.setProperty('--tint-rgb', hexToRgbString(hex));
    if (customColor) customColor.value = hex;
    if (tintHex) tintHex.textContent = hex.toUpperCase();
    swatches.forEach((swatch) => {
      const active = swatch.dataset.tint === hex;
      swatch.classList.toggle('is-active', active);
      swatch.setAttribute('aria-pressed', String(active));
    });
    if (persist) persistState();
  }

  function setTransparency(value, persist = true) {
    const next = clamp(Number(value), 0, 100);
    state.transparency = next;
    if (opacityRange) opacityRange.value = String(next);
    if (opacityValue) opacityValue.textContent = `${next}%`;

    const t = next / 100;
    const mix = (range) => range[0] + (range[1] - range[0]) * t;
    widget.style.setProperty('--g-w1', mix(theme.alpha.w1).toFixed(3));
    widget.style.setProperty('--g-w2', mix(theme.alpha.w2).toFixed(3));
    widget.style.setProperty('--g-tint', mix(theme.alpha.tint).toFixed(3));

    if (persist) persistState();
  }

  function setTopmost(value, persist = true) {
    state.topmost = Boolean(value);
    if (topmostToggle) topmostToggle.checked = state.topmost;
    if (persist) persistState();
  }

  function resetToDefaults() {
    setTint(theme.defaultTint, false);
    setTransparency(theme.defaultTransparency, false);
    setTopmost(true, false);
    persistState();
    window.Demo.showToast('已恢复默认玻璃质感');
  }

  swatches.forEach((swatch) => {
    swatch.addEventListener('click', () => setTint(swatch.dataset.tint));
  });

  if (customColor) {
    customColor.addEventListener('input', () => setTint(customColor.value));
  }

  if (opacityRange) {
    opacityRange.addEventListener('input', () => setTransparency(Number(opacityRange.value)));
  }

  if (topmostToggle) {
    topmostToggle.addEventListener('change', () => {
      setTopmost(topmostToggle.checked);
      window.Demo.showToast(
        topmostToggle.checked ? '演示：窗口置顶已开启' : '演示：窗口置顶已关闭'
      );
    });
  }

  if (resetButton) {
    resetButton.addEventListener('click', resetToDefaults);
  }

  setTint(state.tint, false);
  setTransparency(state.transparency, false);
  setTopmost(state.topmost, false);

  /* ---------- Compact / expand ---------- */

  const fullHud = widget.querySelector('.g-full');
  const miniHud = document.getElementById('miniHud');
  let compact = false;

  function setCompact(next, moveFocus = false) {
    compact = Boolean(next);
    widget.classList.toggle('is-compact', compact);
    if (fullHud) fullHud.setAttribute('aria-hidden', String(compact));
    if (miniHud) miniHud.setAttribute('aria-hidden', String(!compact));

    widget.querySelectorAll('[data-minimize], [data-expand]').forEach((button) => {
      button.setAttribute('aria-expanded', String(!compact));
    });

    if (moveFocus) {
      window.requestAnimationFrame(() => {
        const target = compact
          ? widget.querySelector('[data-expand]')
          : widget.querySelector('[data-minimize]');
        if (target) target.focus({ preventScroll: true });
      });
    }
  }

  const minimizeButton = widget.querySelector('[data-minimize]');
  if (minimizeButton) {
    minimizeButton.addEventListener('click', () => setCompact(true, true));
  }

  const expandButton = widget.querySelector('[data-expand]');
  if (expandButton) {
    expandButton.addEventListener('click', (event) => {
      event.stopPropagation();
      setCompact(false, true);
    });
  }

  if (miniHud) {
    miniHud.addEventListener('click', (event) => {
      if (event.target.closest('button')) return;
      setCompact(false, true);
    });
  }

  setCompact(query.has('compact'), false);

  window.GlassDemo = {
    selectTab,
    setCompact,
    setTint,
    setTransparency,
    setTopmost,
    resetToDefaults,
    getState: () => ({ ...state }),
  };
})();
