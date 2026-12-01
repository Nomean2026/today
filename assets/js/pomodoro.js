/* pomodoro.js —— 悬浮计时器
   · 一只钟可以切成「番茄钟（倒计时）」或「正计时（秒表）」
   · 可以同时开多个，各自独立计时、独立位置
   · 右下角拖动可以调整大小（120 ~ 340px） */
(function () {
  'use strict';
  const App = (window.App = window.App || {});
  const U = App.util;

  const LS = 'index.pomo.clocks';
  const MIN_SIZE = 96;
  const MAX_SIZE = 340;
  const CAPSULE_BELOW = 128;
  const DEFAULTS = [
    { label: '25 / 5', focus: 25, break: 5 },
    { label: '45 / 10', focus: 45, break: 10 },
    { label: '50 / 10', focus: 50, break: 10 },
  ];

  /* ================= 单只钟 ================= */
  function Clock(state, host) {
    state = state || {};
    this.id = state.id || 'pomo-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e4);
    this.mode = state.mode === 'stopwatch' ? 'stopwatch' : 'countdown';
    this.phase = state.phase || 'focus';
    this.running = false;
    this.remain = typeof state.remain === 'number' ? state.remain : 25 * 60;
    this.elapsed = typeof state.elapsed === 'number' ? state.elapsed : 0;
    this.round = state.round || 1;
    this.endAt = 0;
    this.startAt = 0;
    this.acc = typeof state.acc === 'number' ? state.acc : 0;
    this.size = U.clamp(state.size || 168, MIN_SIZE, MAX_SIZE);
    this.pos = state.pos || { left: 20, bottom: 20 };
    this.timer = null;
    this.build(host);
    this.render();
    if (state.running && state.endAt && state.endAt > Date.now()) {
      this.endAt = state.endAt;
      this.resume();
    }
  }

  Clock.prototype.build = function (host) {
    const el = host || U.el('div', { class: 'pomodoro' });
    el.className = 'pomodoro';
    el.innerHTML =
      '<div class="pomo-drag" title="按住拖动位置 · 右键设置">' +
      '<button class="pomo-act pomo-reset" data-act="reset" title="重置">↺</button>' +
      '<button class="pomo-act pomo-hide" data-act="hide" title="隐藏这个计时器">×</button>' +
      '<div class="pomo-ring-wrap">' +
      '<svg class="pomo-ring" viewBox="0 0 100 100">' +
      '<circle class="pomo-ring-bg" cx="50" cy="50" r="44"></circle>' +
      '<circle class="pomo-ring-fg" cx="50" cy="50" r="44"></circle>' +
      '</svg>' +
      '<div class="pomo-center" data-act="toggle" title="点一下开始，再点暂停">' +
      '<div class="pomo-phase">专注</div>' +
      '<div class="pomo-time">25:00</div>' +
      '</div></div>' +
      '<div class="pomo-info">' +
      '<div class="pomo-count">第 1 个番茄</div>' +
      '</div>' +
      '</div>' +
      '<div class="pomo-resize" title="拖动调整大小"></div>';

    this.el = el;
    this.timeEl = el.querySelector('.pomo-time');
    this.phaseEl = el.querySelector('.pomo-phase');
    this.countEl = el.querySelector('.pomo-count');
    this.ringEl = el.querySelector('.pomo-ring-fg');
    this.btnToggle = el.querySelector('[data-act="toggle"]');

    document.body.appendChild(el);
    this.applySize();
    this.applyPos();

    const c = this.ringEl;
    const len = 2 * Math.PI * 44;
    c.style.strokeDasharray = len + ' ' + len;
    c.style.strokeDashoffset = '0';
    this._ringLen = len;

    el.addEventListener('click', (ev) => {
      const act = ev.target.closest('[data-act]');
      if (!act) return;
      // 刚拖动过就不算点击，避免拖完顺手把计时器点开/点停
      if (this._justDragged) { this._justDragged = false; return; }
      const a = act.dataset.act;
      if (a === 'toggle') this.toggle();
      if (a === 'reset') this.reset();
      if (a === 'hide') App.pomodoro.remove(this);
    });

    const drag = el.querySelector('.pomo-drag');
    drag.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      App.pomodoro.showMenu(this, ev.clientX, ev.clientY);
    });
    this.bindDrag(drag);
    this.bindResize(el.querySelector('.pomo-resize'));
  };

  Clock.prototype.applyPos = function () {
    this.el.style.left = Math.round(this.pos.left) + 'px';
    this.el.style.bottom = Math.round(this.pos.bottom) + 'px';
    this.el.style.right = 'auto';
    this.el.style.top = 'auto';
  };

  Clock.prototype.applySize = function () {
    this.el.style.setProperty('--pomo-size', this.size + 'px');
    this.el.classList.toggle('capsule', this.size < CAPSULE_BELOW);
  };

  Clock.prototype.phaseTotal = function () {
    const cfg = App.config.data.pomodoro || {};
    if (this.phase === 'focus') return (cfg.focus || 25) * 60;
    if (this.phase === 'break') return (cfg.break || 5) * 60;
    return (cfg.longBreak || 15) * 60;
  };

  Clock.prototype.toggle = function () {
    if (this.running) this.pause();
    else this.start();
  };

  Clock.prototype.start = function () {
    if (this.running) return;
    if (this.mode === 'countdown' && this.remain <= 0) this.remain = this.phaseTotal();
    this.running = true;
    if (this.mode === 'countdown') this.endAt = Date.now() + this.remain * 1000;
    else this.startAt = Date.now();
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 250);
    this.el.classList.add('running');
    this.render();
    App.pomodoro.syncTitle();
  };

  Clock.prototype.resume = function () {
    this.running = true;
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 250);
    this.el.classList.add('running');
    this.render();
  };

  Clock.prototype.pause = function () {
    if (!this.running) return;
    if (this.mode === 'countdown') {
      this.remain = Math.max(0, Math.round((this.endAt - Date.now()) / 1000));
    } else {
      this.acc += Math.max(0, Math.floor((Date.now() - this.startAt) / 1000));
      this.elapsed = this.acc;
    }
    this.running = false;
    this.endAt = 0;
    clearInterval(this.timer);
    this.timer = null;
    this.el.classList.remove('running');
    this.render();
    App.pomodoro.syncTitle();
  };

  Clock.prototype.reset = function () {
    this.pause();
    if (this.mode === 'countdown') this.remain = this.phaseTotal();
    else { this.acc = 0; this.elapsed = 0; }
    this.render();
  };

  Clock.prototype.tick = function () {
    if (this.mode === 'countdown') {
      this.remain = Math.max(0, Math.round((this.endAt - Date.now()) / 1000));
      this.render();
      if (this.remain <= 0) this.finish();
    } else {
      this.elapsed = this.acc + Math.floor((Date.now() - this.startAt) / 1000);
      this.render();
    }
  };

  Clock.prototype.finish = function () {
    clearInterval(this.timer);
    this.timer = null;
    this.running = false;
    this.endAt = 0;
    this.el.classList.remove('running');
    this.playSound();
    const cfg = App.config.data.pomodoro || {};
    if (this.phase === 'focus') {
      this.phase = (this.round % (cfg.longEvery || 4) === 0) ? 'longbreak' : 'break';
    } else {
      this.phase = 'focus';
      this.round += 1;
    }
    this.remain = this.phaseTotal();
    this.render();
    U.toast(this.phase === 'focus'
      ? '开始新的番茄：专注 ' + (cfg.focus || 25) + ' 分钟'
      : '休息一下：' + (this.phase === 'break' ? (cfg.break || 5) : (cfg.longBreak || 15)) + ' 分钟', 'info', 4000);
    if (cfg.autoStart) this.start();
  };

  Clock.prototype.playSound = function () {
    if (!App.config.data.pomodoro || App.config.data.pomodoro.sound === false) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const now = ctx.currentTime;
      for (let i = 0; i < 3; i++) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = 880;
        g.gain.setValueAtTime(0.0001, now + i * 0.25);
        g.gain.exponentialRampToValueAtTime(0.35, now + i * 0.25 + 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.25 + 0.22);
        o.connect(g).connect(ctx.destination);
        o.start(now + i * 0.25);
        o.stop(now + i * 0.25 + 0.25);
      }
      setTimeout(() => ctx.close(), 1200);
    } catch (e) { /* ignore */ }
  };

  Clock.prototype.fmt = function () {
    if (this.mode === 'stopwatch') {
      const t = Math.max(0, this.elapsed);
      const h = Math.floor(t / 3600);
      const m = Math.floor((t % 3600) / 60);
      const s = t % 60;
      return h ? (h + ':' + U.pad(m) + ':' + U.pad(s)) : (U.pad(m) + ':' + U.pad(s));
    }
    const t = Math.max(0, this.remain);
    const m = Math.floor(t / 60);
    const s = t % 60;
    return U.pad(m) + ':' + U.pad(s);
  };

  Clock.prototype.render = function () {
    const txt = this.fmt();
    this.timeEl.textContent = txt;
    this.el.dataset.phase = this.mode === 'stopwatch' ? 'stopwatch' : this.phase;
    if (this.mode === 'stopwatch') {
      this.phaseEl.textContent = '正计时';
      this.countEl.textContent = this.running ? '计时中' : (this.elapsed ? '已暂停' : '准备');
    } else {
      this.phaseEl.textContent = this.phase === 'focus' ? '专注' : (this.phase === 'break' ? '短休息' : '长休息');
      this.countEl.textContent = '第 ' + this.round + ' 个番茄';
    }
    this.btnToggle.title = this.running ? '点一下暂停' : '点一下开始';

    let pct;
    if (this.mode === 'stopwatch') pct = (this.elapsed % 60) / 60;
    else pct = this.remain / (this.phaseTotal() || 1);
    if (this._ringLen) this.ringEl.style.strokeDashoffset = String(this._ringLen * (1 - Math.max(0, Math.min(1, pct))));
  };

  Clock.prototype.bindDrag = function (handle) {
    let sx = 0, sy = 0, ox = 0, oy = 0, dragging = false, moved = false;
    handle.addEventListener('mousedown', (ev) => {
      if (ev.target.closest('button')) return;
      if (ev.button !== 0) return;
      const rect = this.el.getBoundingClientRect();
      sx = ev.clientX; sy = ev.clientY;
      ox = rect.left; oy = window.innerHeight - rect.bottom;
      dragging = true;
      moved = false;
      this.el.classList.add('dragging');
      ev.preventDefault();
    });
    window.addEventListener('mousemove', (ev) => {
      if (!dragging) return;
      if (!moved && Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 3) moved = true;
      if (!moved) return;
      const left = U.clamp(ox + (ev.clientX - sx), 4, Math.max(4, window.innerWidth - this.el.offsetWidth - 4));
      const bottom = U.clamp(oy - (ev.clientY - sy), 4, Math.max(4, window.innerHeight - this.el.offsetHeight - 4));
      this.el.style.left = left + 'px';
      this.el.style.bottom = bottom + 'px';
      this.pos = { left: left, bottom: bottom };
    });
    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      this.el.classList.remove('dragging');
      if (!moved) return;
      this._justDragged = true;
      setTimeout(() => { this._justDragged = false; }, 260);
      App.pomodoro.saveState();
    });
  };

  /* 右下角把手：向右下拖变大，向左上拖变小。
     关键点是元素以「左上角」为锚点生长，否则元素会因为 bottom 固定而往上窜。 */
  Clock.prototype.bindResize = function (grip) {
    let sx = 0, sy = 0, size0 = 0, on = false, top0 = 0, left0 = 0;
    grip.addEventListener('mousedown', (ev) => {
      if (ev.button !== 0) return;
      const r = this.el.getBoundingClientRect();
      sx = ev.clientX; sy = ev.clientY;
      size0 = this.size;
      top0 = r.top; left0 = r.left;
      on = true;
      this.el.classList.add('resizing');
      ev.preventDefault();
      ev.stopPropagation();
    });
    window.addEventListener('mousemove', (ev) => {
      if (!on) return;
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      const delta = Math.max(dx, dy);
      const next = U.clamp(Math.round(size0 + delta), MIN_SIZE, MAX_SIZE);
      if (next === this.size) return;
      this.size = next;
      this.applySize();
      // 顶边保持不动，把新增的高度从 bottom 里扣掉
      this.pos = {
        left: U.clamp(left0, 4, Math.max(4, window.innerWidth - this.el.offsetWidth - 4)),
        bottom: window.innerHeight - top0 - this.el.offsetHeight,
      };
      this.applyPos();
    });
    window.addEventListener('mouseup', () => {
      if (!on) return;
      on = false;
      this.el.classList.remove('resizing');
      this.keepInView();
      App.pomodoro.saveState();
    });
  };

  /* 缩放后跑出视口时拉回来 */
  Clock.prototype.keepInView = function () {
    const r = this.el.getBoundingClientRect();
    let left = r.left;
    let bottom = window.innerHeight - r.bottom;
    left = U.clamp(left, 4, Math.max(4, window.innerWidth - r.width - 4));
    bottom = U.clamp(bottom, 4, Math.max(4, window.innerHeight - r.height - 4));
    this.pos = { left: Math.round(left), bottom: Math.round(bottom) };
    this.applyPos();
  };

  Clock.prototype.state = function () {
    return {
      id: this.id, mode: this.mode, phase: this.phase, running: this.running,
      remain: this.remain, elapsed: this.elapsed, round: this.round,
      endAt: this.endAt, acc: this.acc, pos: this.pos, size: this.size,
    };
  };

  /* ================= 管理器 ================= */
  const pomo = {
    clocks: [],
    menuEl: null,

    init() {
      this.menuEl = document.getElementById('pomoMenu');
      const old = document.getElementById('pomodoro');

      let saved = [];
      try { saved = JSON.parse(localStorage.getItem(LS) || '[]'); } catch (e) { saved = []; }
      if (!Array.isArray(saved) || !saved.length) {
        const cfg = App.config.data.pomodoro || {};
        saved = [{
          mode: 'countdown',
          remain: (cfg.focus || 25) * 60,
          pos: cfg.pos || { left: 20, bottom: 20 },
          size: 168,
        }];
      }
      saved.forEach((s, i) => {
        const host = i === 0 ? old : null;
        this.clocks.push(new Clock(s, host));
      });
      if (old && old.parentNode) old.dataset.multi = 'on';
      this.applyVisibility(!(App.config.data.pomodoro && App.config.data.pomodoro.visible === false));

      document.addEventListener('click', (ev) => {
        if (!this.menuEl || this.menuEl.classList.contains('hidden')) return;
        if (!this.menuEl.contains(ev.target)) this.menuEl.classList.add('hidden');
      });
      window.addEventListener('beforeunload', () => this.saveState());
      this.syncTitle();
    },

    /* 新建一只钟：mode = countdown | stopwatch */
    create(mode) {
      const last = this.clocks[this.clocks.length - 1];
      const size = last ? last.size : 168;
      const gap = 12;
      let left = last ? last.pos.left : 20;
      let bottom = last ? last.pos.bottom : 20;

      const c = new Clock({
        mode: mode || 'stopwatch',
        remain: 25 * 60,
        size: size,
        pos: { left: left, bottom: bottom },
      });

      // 用真实高度排版：优先并排到右侧，放不下就往上叠
      const h = c.el.offsetHeight || size;
      if (last) {
        const nextLeft = last.pos.left + size + gap;
        if (nextLeft + size <= window.innerWidth - 8) {
          left = nextLeft;
          bottom = last.pos.bottom;
        } else {
          left = last.pos.left;
          bottom = last.pos.bottom + h + gap;
        }
      }
      left = U.clamp(left, 4, Math.max(4, window.innerWidth - size - 8));
      bottom = U.clamp(bottom, 4, Math.max(4, window.innerHeight - h - 8));
      c.pos = { left: left, bottom: bottom };
      c.applyPos();

      this.clocks.push(c);
      this.applyVisibility(true);
      this.saveState();
      U.toast(mode === 'countdown' ? '新加了一个番茄钟' : '新加了一个正计时', 'success');
      return c;
    },

    remove(clock) {
      if (this.clocks.length <= 1) {
        this.setVisible(false);
        U.toast('已隐藏计时器（点左侧栏顶部的时钟图标可再显示）', 'info', 3000);
        return;
      }
      clock.pause();
      if (clock.el && clock.el.parentNode) clock.el.parentNode.removeChild(clock.el);
      this.clocks = this.clocks.filter((c) => c !== clock);
      this.saveState();
    },

    applyVisibility(show) {
      this.clocks.forEach((c) => c.el.classList.toggle('hidden', !show));
      document.body.classList.toggle('pomo-hidden', !show);
      if (App.ui && App.ui.syncPomoBtn) App.ui.syncPomoBtn();
    },

    visible() {
      return !(App.config.data.pomodoro && App.config.data.pomodoro.visible === false);
    },

    setVisible(v) {
      const cfg = App.config.data.pomodoro || (App.config.data.pomodoro = {});
      cfg.visible = !!v;
      App.config.save();
      this.applyVisibility(!!v);
    },

    /* 顶部时钟按钮 / 快捷键都走这里 */
    toggleVisible() {
      const next = !this.visible();
      if (next && !this.clocks.length) this.create('countdown');
      this.setVisible(next);
      if (next) this.clocks.forEach((c) => c.keepInView());
      U.toast(next ? '已显示悬浮计时器' : '已隐藏悬浮计时器（点顶部时钟图标可再显示）', 'info', 2600);
    },

    applyPosition(pos) {
      const c = this.clocks[0];
      if (!c || !pos) return;
      c.pos = { left: pos.left, bottom: pos.bottom };
      c.applyPos();
    },

    applySize(size) {
      this.clocks.forEach((c) => {
        c.size = U.clamp(size, MIN_SIZE, MAX_SIZE);
        c.applySize();
      });
      this.saveState();
    },

    /* 兼容旧调用：任何一只在跑就算 running */
    get running() { return this.clocks.some((c) => c.running); },
    get remain() { return this.clocks[0] ? this.clocks[0].remain : 0; },
    set remain(v) { if (this.clocks[0]) this.clocks[0].remain = v; },

    phaseTotal() { return this.clocks[0] ? this.clocks[0].phaseTotal() : 25 * 60; },
    render() { this.clocks.forEach((c) => c.render()); },

    syncTitle() {
      const active = this.clocks.filter((c) => c.running);
      if (!active.length) {
        document.title = document.title.replace(/^⏳[^·]*·\s*/, '');
        return;
      }
      const base = document.title.replace(/^⏳[^·]*·\s*/, '');
      document.title = '⏳ ' + active[0].fmt() + ' · ' + base;
    },

    saveState() {
      try {
        localStorage.setItem(LS, JSON.stringify(this.clocks.map((c) => c.state())));
      } catch (e) { /* ignore */ }
    },

    showMenu(clock, x, y) {
      const menu = this.menuEl || document.getElementById('pomoMenu');
      if (!menu) return;
      const cfg = App.config.data.pomodoro || (App.config.data.pomodoro = {});
      menu.innerHTML = '';
      const add = (label, fn, active) => {
        const item = U.el('button', { class: 'ctx-item' + (active ? ' active' : ''), text: label });
        item.addEventListener('click', () => { menu.classList.add('hidden'); fn(); });
        menu.appendChild(item);
        return item;
      };
      const sep = () => menu.appendChild(U.el('div', { class: 'ctx-sep' }));

      if (clock.mode === 'countdown') {
        DEFAULTS.forEach((p) => add(p.label + ' 分钟', () => {
          cfg.focus = p.focus; cfg.break = p.break;
          App.config.save();
          if (clock.phase === 'focus') { clock.remain = p.focus * 60; clock.el.classList.remove('running'); clock.running = false; clearInterval(clock.timer); clock.render(); }
          U.toast('已切换到 ' + p.focus + ' / ' + p.break + ' 分钟', 'info');
        }, cfg.focus === p.focus));
        add('自定义时长…', () => App.settings.open('pomodoro'));
        sep();
      }

      add(clock.mode === 'countdown' ? '切换为正计时' : '切换为番茄钟', () => {
        clock.pause();
        if (clock.mode === 'countdown') {
          clock.mode = 'stopwatch';
          clock.acc = 0;
          clock.elapsed = 0;
        } else {
          clock.mode = 'countdown';
          clock.phase = 'focus';
          clock.remain = clock.phaseTotal();
        }
        clock.render();
        this.saveState();
      });
      add('新建一个正计时', () => this.create('stopwatch'));
      add('新建一个番茄钟', () => this.create('countdown'));
      sep();
      add('尺寸：胶囊（只显示时间）', () => { clock.size = 104; clock.applySize(); clock.keepInView(); this.saveState(); }, clock.size < CAPSULE_BELOW);
      add('尺寸：小', () => { clock.size = 140; clock.applySize(); clock.keepInView(); this.saveState(); }, clock.size === 140);
      add('尺寸：中', () => { clock.size = 168; clock.applySize(); clock.keepInView(); this.saveState(); }, clock.size === 168);
      add('尺寸：大', () => { clock.size = 232; clock.applySize(); clock.keepInView(); this.saveState(); }, clock.size === 232);
      sep();
      add(cfg.sound === false ? '打开提示音' : '关闭提示音', () => {
        cfg.sound = cfg.sound === false;
        App.config.save();
        U.toast('提示音已' + (cfg.sound === false ? '关闭' : '打开'), 'info');
      });
      add(this.clocks.length > 1 ? '移除这个计时器' : '隐藏计时器', () => this.remove(clock));

      menu.classList.remove('hidden');
      const w = 220, h = 340;
      menu.style.left = Math.min(x, window.innerWidth - w - 10) + 'px';
      menu.style.top = Math.min(y, window.innerHeight - h - 10) + 'px';
    },
  };

  App.pomodoro = pomo;
})();
