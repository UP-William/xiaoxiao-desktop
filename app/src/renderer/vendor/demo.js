/* Shared data, tiny renderers and interaction for the layout demos. */
(function () {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const ICONS = {
    code: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 7-5 5 5 5M15 7l5 5-5 5M13.5 5.5l-3 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    browser:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 12h16M12 3.8c2.2 2.3 3.4 5 3.4 8.2s-1.2 5.9-3.4 8.2c-2.2-2.3-3.4-5-3.4-8.2S9.8 6.1 12 3.8Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7.2A2.7 2.7 0 0 1 7.7 4.5h8.6A2.7 2.7 0 0 1 19 7.2v5.6a2.7 2.7 0 0 1-2.7 2.7h-5.1l-3.7 2.8V15.2A2.7 2.7 0 0 1 5 12.5Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="9.2" cy="10" r="1" fill="currentColor"/><circle cx="12" cy="10" r="1" fill="currentColor"/><circle cx="14.8" cy="10" r="1" fill="currentColor"/></svg>',
    folder:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.4A2.2 2.2 0 0 1 5.7 5.2h3.7l1.8 2h7.1a2.2 2.2 0 0 1 2.2 2.2v7.2a2.2 2.2 0 0 1-2.2 2.2H5.7a2.2 2.2 0 0 1-2.2-2.2Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    music:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.2 17.5V6.3l9.3-1.8v11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6.7" cy="17.8" r="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="16" cy="15.8" r="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
    terminal:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5.2 7.2 4.8 4.8-4.8 4.8M12.2 17h6.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };

  const APPS = [
    { name: 'VS Code', meta: '正在运行', minutes: 128, icon: 'code', tone: '#0a84ff' },
    { name: '浏览器', meta: '正在运行', minutes: 72, icon: 'browser', tone: '#64d2ff' },
    { name: '微信', meta: '后台运行', minutes: 54, icon: 'chat', tone: '#34c759' },
    { name: '文件资源管理器', meta: '正在运行', minutes: 38, icon: 'folder', tone: '#ff9f0a' },
    { name: '音乐', meta: '后台运行', minutes: 20, icon: 'music', tone: '#ff375f' },
    { name: '终端', meta: '后台运行', minutes: 12, icon: 'terminal', tone: '#8e8e93' },
  ];

  const TODAY_MINUTES = 324;
  const WEEK_HOURS = [3.2, 4.1, 3.6, 5.0, 4.4, 5.7, 5.4];
  const METRICS = { cpu: 18, gpu: 12, disk: 23 };
  const WD_LONG = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const WD_SHORT = ['日', '一', '二', '三', '四', '五', '六'];

  const state = {
    busy: false,
    optimized: false,
    toastTimer: 0,
    memory: 75,
  };

  function weekData() {
    const now = new Date();
    const out = [];
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const index = 6 - i;
      out.push({
        hours: WEEK_HOURS[index],
        label: i === 0 ? '今' : WD_SHORT[d.getDay()],
        date: `${d.getMonth() + 1}/${d.getDate()}`,
        isToday: i === 0,
      });
    }
    return out;
  }

  function formatMinutes(totalMinutes) {
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    if (h <= 0) return `${m} 分钟`;
    return m === 0 ? `${h} 小时` : `${h} 小时 ${String(m).padStart(2, '0')} 分`;
  }

  function compactMinutes(totalMinutes) {
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
  }

  function formatHours(hours) {
    return formatMinutes(Math.round(hours * 60));
  }

  function dateLabel() {
    const d = new Date();
    return `${d.getMonth() + 1}月${d.getDate()}日 ${WD_LONG[d.getDay()]}`;
  }

  function appIcon(app) {
    return `<span class="app-icon icon-${app.icon}" aria-hidden="true">${ICONS[app.icon] || ''}</span>`;
  }

  function appRow(app, options = {}) {
    const classes = ['app-row'];
    if (options.bar) classes.push('has-bar');
    if (options.slim) classes.push('slim');
    const barWidth = Math.max(8, Math.round((app.minutes / 128) * 100));
    const time = options.compactTime ? compactMinutes(app.minutes) : formatMinutes(app.minutes);
    return `<div class="${classes.join(' ')}">
      ${appIcon(app)}
      <div class="app-info">
        <div class="app-name">${app.name}</div>
        ${options.meta ? `<div class="app-meta">${app.meta}</div>` : ''}
      </div>
      ${options.bar ? `<div class="app-bar" aria-hidden="true"><i style="width:${barWidth}%;background:${app.tone}"></i></div>` : ''}
      <span class="app-time">${time}</span>
    </div>`;
  }

  function mountApps(selector, options = {}) {
    const container = $(selector);
    if (!container) return;
    const list = options.limit ? APPS.slice(0, options.limit) : APPS;
    container.innerHTML = list.map((app) => appRow(app, options)).join('');
  }

  function weekBarsHTML() {
    const data = weekData();
    const max = 6;
    return data
      .map((day) => {
        const height = Math.max(10, Math.round((day.hours / max) * 100));
        return `<div class="bar-col${day.isToday ? ' is-today' : ''}" title="${day.date} · ${formatHours(day.hours)}">
          <div class="bar-track"><span class="bar" style="--h:${height}%"></span></div>
          <span class="bar-day">${day.label}</span>
        </div>`;
      })
      .join('');
  }

  function mountWeekBars(selector) {
    const container = $(selector);
    if (!container) return;
    container.innerHTML = weekBarsHTML();
  }

  function sparkHTML() {
    const data = weekData();
    const max = 6;
    return data
      .map((day) => {
        const height = Math.max(12, Math.round((day.hours / max) * 100));
        return `<span class="spark-bar${day.isToday ? ' is-today' : ''}" style="--h:${height}%" title="${day.date} · ${formatHours(day.hours)}"></span>`;
      })
      .join('');
  }

  function mountSpark(selector) {
    const container = $(selector);
    if (!container) return;
    container.innerHTML = sparkHTML();
  }

  function ringHTML(extraClass = '') {
    return `<div class="ring ${extraClass}" style="--p:75" role="img" aria-label="内存占用 75%">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle class="ring-track" cx="60" cy="60" r="52" pathLength="100"></circle>
        <circle class="ring-val" cx="60" cy="60" r="52" pathLength="100"></circle>
      </svg>
      <div class="ring-center">
        <div class="ring-number"><strong data-mem-pct>75</strong><em>%</em></div>
        <span class="ring-label">内存</span>
      </div>
    </div>`;
  }

  function applyMemory(value) {
    state.memory = value;
    $$('.ring').forEach((ring) => {
      ring.style.setProperty('--p', value);
      ring.setAttribute('aria-label', `内存占用 ${value}%`);
    });
    $$('[data-mem-pct]').forEach((el) => {
      el.textContent = String(value);
    });
    $$('[data-mem-gb]').forEach((el) => {
      el.textContent = value >= 70 ? '11.8 / 15.7 GB' : '9.7 / 15.7 GB';
    });
    $$('[data-mem-free]').forEach((el) => {
      el.textContent = value >= 70 ? '可用 3.9 GB' : '可用 6.0 GB';
    });
  }

  function getToast() {
    let toast = $('.demo-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.className = 'demo-toast';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      document.body.appendChild(toast);
    }
    return toast;
  }

  function showToast(message, duration = 2800) {
    const toast = getToast();
    toast.textContent = message;
    toast.classList.add('is-visible');
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), duration);
  }

  function setOptimizeBusy(isBusy, labelText) {
    $$('[data-optimize]').forEach((button) => {
      button.disabled = isBusy;
      button.classList.toggle('is-busy', isBusy);
      const label = button.querySelector('.opt-label');
      if (label && labelText) label.textContent = labelText;
      if (isBusy) {
        button.setAttribute('aria-label', '正在优化内存');
      } else {
        button.setAttribute('aria-label', '快速优化内存');
      }
    });
  }

  function optimize() {
    if (state.busy) return;
    if (state.optimized) {
      showToast('演示：内存已优化到 62%，当前效果已经展示过了');
      return;
    }
    state.busy = true;
    setOptimizeBusy(true, '正在优化…');
    window.setTimeout(() => {
      state.busy = false;
      state.optimized = true;
      applyMemory(62);
      setOptimizeBusy(false, '已优化');
      showToast('演示反馈：内存 75% → 62%，已模拟释放约 2.1 GB');
      window.setTimeout(() => {
        $$('[data-optimize] .opt-label').forEach((label) => {
          label.textContent = '快速优化内存';
        });
      }, 1900);
    }, 680);
  }

  function initCollapse(widget) {
    const button = $('[data-collapse]', widget);
    if (!button) return;
    button.addEventListener('click', () => {
      const collapsing = !widget.classList.contains('is-collapsed');
      if (collapsing) {
        widget.dataset.prevHeight = widget.style.height || '';
        widget.classList.add('is-collapsed');
      } else {
        widget.classList.remove('is-collapsed');
        if (widget.dataset.prevHeight) {
          widget.style.height = widget.dataset.prevHeight;
        }
      }
      button.setAttribute('aria-expanded', String(!collapsing));
      button.setAttribute('aria-label', collapsing ? '展开面板' : '收起面板');
    });
  }

  function initResize(widget) {
    const grip = $('.resize-grip', widget);
    if (!grip) return;
    const minWidth = Number(widget.dataset.minWidth || 360);
    const minHeight = Number(widget.dataset.minHeight || 220);

    const reset = () => {
      widget.style.position = '';
      widget.style.left = '';
      widget.style.top = '';
      widget.style.width = '';
      widget.style.height = '';
      widget.style.zIndex = '';
    };

    grip.addEventListener('dblclick', reset);

    grip.addEventListener('pointerdown', (event) => {
      if (widget.classList.contains('is-collapsed')) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      grip.setPointerCapture(event.pointerId);
      const rect = widget.getBoundingClientRect();
      const startWidth = rect.width;
      const startHeight = rect.height;
      const startX = event.clientX;
      const startY = event.clientY;

      // Anchor the top-left corner while resizing so the grip tracks the pointer 1:1.
      widget.style.position = 'fixed';
      widget.style.left = `${rect.left}px`;
      widget.style.top = `${rect.top}px`;
      widget.style.width = `${startWidth}px`;
      widget.style.height = `${startHeight}px`;
      widget.style.zIndex = '5';

      const onMove = (moveEvent) => {
        const maxWidth = Math.max(minWidth, window.innerWidth - 24);
        const maxHeight = Math.max(minHeight, window.innerHeight - 24);
        const width = Math.min(maxWidth, Math.max(minWidth, startWidth + moveEvent.clientX - startX));
        const height = Math.min(maxHeight, Math.max(minHeight, startHeight + moveEvent.clientY - startY));
        widget.style.width = `${width}px`;
        widget.style.height = `${height}px`;
      };

      const onEnd = () => {
        grip.removeEventListener('pointermove', onMove);
        grip.removeEventListener('pointerup', onEnd);
        grip.removeEventListener('pointercancel', onEnd);
      };

      grip.addEventListener('pointermove', onMove);
      grip.addEventListener('pointerup', onEnd);
      grip.addEventListener('pointercancel', onEnd);
    });
  }

  function setPageText() {
    $$('[data-date]').forEach((el) => {
      el.textContent = dateLabel();
    });
    $$('[data-today-duration]').forEach((el) => {
      el.textContent = formatMinutes(TODAY_MINUTES);
    });
    $$('[data-today-compact]').forEach((el) => {
      el.textContent = compactMinutes(TODAY_MINUTES);
    });
    $$('[data-week-average]').forEach((el) => {
      const average = Math.round((WEEK_HOURS.reduce((sum, h) => sum + h, 0) / WEEK_HOURS.length) * 60);
      el.textContent = `日均 ${formatMinutes(average)}`;
    });
    $$('[data-week-range]').forEach((el) => {
      const data = weekData();
      el.textContent = `${data[0].date} – ${data[data.length - 1].date}`;
    });
    $$('[data-metric-pct]').forEach((el) => {
      const key = el.dataset.metricPct;
      if (key && key in METRICS) el.textContent = `${METRICS[key]}%`;
    });
  }

  function init(widgetSelector) {
    if (new URLSearchParams(window.location.search).has('bare')) {
      document.documentElement.classList.add('bare');
    }
    setPageText();
    applyMemory(75);
    $$('[data-optimize]').forEach((button) => {
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        optimize();
      });
    });
    if (widgetSelector) {
      const widget = $(widgetSelector);
      if (widget) {
        initCollapse(widget);
        initResize(widget);
      }
    }
  }

  window.Demo = {
    APPS,
    ICONS,
    METRICS,
    TODAY_MINUTES,
    WEEK_HOURS,
    appIcon,
    appRow,
    mountApps,
    mountWeekBars,
    mountSpark,
    ringHTML,
    formatMinutes,
    compactMinutes,
    formatHours,
    dateLabel,
    weekData,
    showToast,
    applyMemory,
    init,
  };
})();
