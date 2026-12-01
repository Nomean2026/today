/* main.js —— 布局、启动流程、侧栏折叠、拖拽、快捷键 */
(function () {
  'use strict';
  const App = (window.App = window.App || {});
  const U = App.util;
  const LS_PANES = 'index.panes';

  const ui = {
    /* ---------- 保存状态提示 ---------- */
    setSaveFlag(text) {
      const el = document.getElementById('saveFlag');
      if (!el) return;
      el.textContent = text;
      el.classList.add('flash');
      setTimeout(() => el.classList.remove('flash'), 900);
    },

    /* ---------- 侧栏 ---------- */
    isLeftOpen() { return document.getElementById('app').classList.contains('left-open'); },
    isRightOpen() { return document.getElementById('app').classList.contains('right-open'); },

    setLeft(open) {
      const app = document.getElementById('app');
      app.classList.toggle('left-open', !!open);
      document.getElementById('leftToggle').classList.toggle('hidden', !!open);
      App.config.data.ui.leftOpen = !!open;
      App.config.save();
      this.applyMobileLayout();
    },

    setRight(open) {
      const app = document.getElementById('app');
      app.classList.toggle('right-open', !!open);
      document.getElementById('aiToggle').classList.toggle('hidden', !!open);
      App.config.data.ui.rightOpen = !!open;
      App.config.save();
      this.applyMobileLayout();
      if (open) {
        setTimeout(() => App.ai.updateStrip(), 50);
      }
    },

    /* ---------- 窄屏：中间页面 / AI 上下分屏 ---------- */
    isNarrow() { return window.matchMedia('(max-width: 860px)').matches; },
    mobileMode() { return App.config.data.ui.mobileAiMode === 'full' ? 'full' : 'split'; },

    applyMobileLayout() {
      const app = document.getElementById('app');
      if (!app) return;
      const narrow = this.isNarrow();
      const rightOpen = this.isRightOpen();
      const mode = this.mobileMode();
      app.classList.toggle('is-narrow', narrow);
      app.classList.toggle('mobile-split', narrow && rightOpen && mode === 'split');
      app.classList.toggle('mobile-full', narrow && rightOpen && mode === 'full');

      const div = document.getElementById('aiSplitMobile');
      if (div) div.classList.toggle('hidden', !(narrow && rightOpen && mode === 'split'));

      const h = App.config.data.ui.mobileAiHeight;
      if (narrow && h) app.style.setProperty('--ai-split-h', Math.round(h) + 'px');

      const btn = document.getElementById('aiMobileMode');
      if (btn) {
        btn.textContent = mode === 'full' ? '⤡' : '⤢';
        btn.title = mode === 'full' ? '切回上下分屏' : 'AI 全屏';
      }

      const mask = document.getElementById('sideMask');
      if (mask) mask.classList.toggle('on', narrow && this.isLeftOpen());

      this.placePomodoro();
    },

    /* 窄屏分屏时把番茄钟抬到 AI 面板之上；AI 太高时最多顶到顶栏下面，别跑出屏幕 */
    placePomodoro() {
      const el = document.getElementById('pomodoro');
      if (!el) return;
      const lifted = this.isNarrow() && this.isRightOpen() && this.mobileMode() === 'split';
      if (lifted) {
        const aiH = document.getElementById('sideRight').getBoundingClientRect().height || 0;
        const h = el.offsetHeight || 168;
        const maxBottom = window.innerHeight - 56 - h;
        const bottom = Math.max(0, Math.min(aiH + 12, maxBottom));
        el.style.left = '10px';
        el.style.top = 'auto';
        el.style.bottom = Math.round(bottom) + 'px';
        el.dataset.mobileLifted = '1';
      } else if (el.dataset.mobileLifted) {
        delete el.dataset.mobileLifted;
        const pos = (App.config.data.pomodoro && App.config.data.pomodoro.pos) || {};
        el.style.left = (parseInt(pos.left, 10) || 20) + 'px';
        el.style.top = 'auto';
        el.style.bottom = (parseInt(pos.bottom, 10) || 20) + 'px';
      }
    },

    toggleMobileAiMode() {
      App.config.data.ui.mobileAiMode = this.mobileMode() === 'full' ? 'split' : 'full';
      App.config.save();
      this.applyMobileLayout();
      if (this.mobileMode() === 'split') setTimeout(() => App.ai.updateStrip(), 60);
    },

    bindMobileSplit() {
      const div = document.getElementById('aiSplitMobile');
      if (!div) return;
      let dragging = false, startY = 0, startH = 0;
      const begin = (y) => {
        dragging = true;
        startY = y;
        startH = document.getElementById('sideRight').getBoundingClientRect().height;
        document.body.classList.add('row-resizing');
      };
      const move = (y) => {
        if (!dragging) return;
        const maxH = window.innerHeight - 150;
        const h = U.clamp(startH + (startY - y), 140, maxH);
        document.getElementById('app').style.setProperty('--ai-split-h', Math.round(h) + 'px');
        this.placePomodoro();
      };
      const end = () => {
        if (!dragging) return;
        dragging = false;
        document.body.classList.remove('row-resizing');
        const h = document.getElementById('sideRight').getBoundingClientRect().height;
        App.config.data.ui.mobileAiHeight = Math.round(h);
        App.config.save();
      };

      div.addEventListener('mousedown', (ev) => { begin(ev.clientY); ev.preventDefault(); });
      div.addEventListener('touchstart', (ev) => { if (ev.touches[0]) begin(ev.touches[0].clientY); }, { passive: true });
      window.addEventListener('mousemove', (ev) => move(ev.clientY));
      window.addEventListener('touchmove', (ev) => { if (ev.touches[0]) move(ev.touches[0].clientY); }, { passive: true });
      window.addEventListener('mouseup', end);
      window.addEventListener('touchend', end);
    },

    bindSideMask() {
      if (document.getElementById('sideMask')) return;
      const mask = U.el('div', { class: 'side-mask', id: 'sideMask' });
      mask.addEventListener('click', () => this.setLeft(false));
      document.getElementById('app').appendChild(mask);
    },

    /* ---------- 面板：顺序 / 折叠 / 高度 ---------- */
    paneKeys: ['toc', 'todo', 'notes'],

    paneOf(key) { return document.getElementById('pane' + cap(key)); },

    /* 用户拖拽出来的顺序，存在 localStorage */
    paneOrder() {
      let o = null;
      try { o = JSON.parse(localStorage.getItem('index.paneOrder') || 'null'); } catch (e) { o = null; }
      if (!Array.isArray(o)) o = this.paneKeys.slice();
      o = o.filter((k) => this.paneKeys.indexOf(k) >= 0);
      this.paneKeys.forEach((k) => { if (o.indexOf(k) < 0) o.push(k); });
      return o;
    },

    setPaneOrder(order) {
      try { localStorage.setItem('index.paneOrder', JSON.stringify(order)); } catch (e) { /* ignore */ }
      this._layoutSig = '';
      this.layoutPanes();
    },

    isPaneOpen(key) {
      const p = this.paneOf(key);
      if (!p) return false;
      return !p.classList.contains('collapsed');
    },

    /* 展开的（按用户顺序）在前，折叠 / 隐藏的沉底 */
    expandedKeys() {
      const order = this.paneOrder();
      return order.filter((k) => this.isPaneOpen(k));
    },

    layoutPanes() {
      const side = document.getElementById('sideLeft');
      if (!side) return;
      const order = this.paneOrder();
      const expanded = order.filter((k) => this.isPaneOpen(k));
      const folded = order.filter((k) => !this.isPaneOpen(k));
      const list = expanded.concat(folded);
      const needSplit = expanded.slice(1);

      let saved = null;
      try { saved = JSON.parse(localStorage.getItem(LS_PANES) || 'null'); } catch (e) { saved = null; }

      // 1) 只有顺序真的变了才重排 DOM，避免每次都重置滚动位置
      const sig = list.join('>') + '|' + needSplit.join('>');
      if (this._layoutSig !== sig) {
        this._layoutSig = sig;
        list.forEach((key) => {
          const pane = this.paneOf(key);
          if (!pane) return;
          const sp = this.splitterFor(key);
          if (needSplit.indexOf(key) >= 0) {
            sp.dataset.above = expanded[expanded.indexOf(key) - 1] || '';
            sp.style.display = '';
            side.appendChild(sp);
          } else {
            sp.style.display = 'none';
          }
          side.appendChild(pane);
        });
        this.paneKeys.forEach((k) => {
          const sp = this.splitterFor(k);
          if (needSplit.indexOf(k) < 0) sp.style.display = 'none';
        });
      }

      // 2) 高度：最后一个展开的吃掉剩余
      const last = expanded.length ? expanded[expanded.length - 1] : null;
      this.paneKeys.forEach((k) => {
        const p = this.paneOf(k);
        if (!p) return;
        if (!this.isPaneOpen(k)) { p.style.flex = '0 0 auto'; return; }
        if (k === last) { p.style.flex = '1 1 auto'; return; }
        const h = saved && typeof saved[k] === 'number' ? saved[k] : null;
        if (h) p.style.flex = '0 0 ' + Math.round(h) + 'px';
        else if (!p.style.flex || p.style.flex === '1 1 auto') p.style.flex = '0 0 auto';
      });

      this.syncFoldSwitch();
    },

    /* 每块面板上方一条分隔条（按需创建） */
    splitterFor(key) {
      let sp = document.getElementById('paneSplit-' + key);
      if (sp) return sp;
      sp = U.el('div', { class: 'splitter pane-split', id: 'paneSplit-' + key });
      sp.appendChild(U.el('span', { class: 'grip' }));
      const side = document.getElementById('sideLeft');
      if (side) side.appendChild(sp);
      this.bindPaneSplitter(sp, key);
      return sp;
    },

    /* ---------- 旧版写在 HTML 里的分隔条，现在全部按需创建 ---------- */
    cleanupLegacySplitters() {
      ['splitTodo', 'splitNotes'].forEach((id) => {
        const el = document.getElementById(id);
        if (el && el.parentNode) el.parentNode.removeChild(el);
      });
    },

    /* ---------- 统一展开 / 折叠 ---------- */
    foldAll(open) {
      this.paneKeys.forEach((k) => {
        const p = this.paneOf(k);
        if (!p) return;
        p.classList.toggle('collapsed', !open);
        const chev = p.querySelector('.pane-toggle .chev');
        if (chev) chev.textContent = open ? '▾' : '▸';
      });
      this._layoutSig = '';
      this.layoutPanes();
    },

    /* 顶部开关只反映"是否全部展开"，单独折叠某一块时也要跟着变 */
    syncFoldSwitch() {
      const cb = document.getElementById('foldAll');
      if (!cb) return;
      const anyOpen = this.paneKeys.some((k) => this.isPaneOpen(k));
      cb.checked = anyOpen;
      cb.title = anyOpen ? '全部折叠' : '全部展开';
    },

    /* ---------- 悬浮计时器开关 ---------- */
    syncPomoBtn() {
      const btn = document.getElementById('pomoToggle');
      if (!btn) return;
      const on = !(App.config.data.pomodoro && App.config.data.pomodoro.visible === false);
      btn.classList.toggle('active', on);
      btn.classList.toggle('off', !on);
      btn.title = on ? '隐藏悬浮计时器' : '显示悬浮计时器';
    },

    /* ---------- 面板内高度 ---------- */
    savePanes() {
      const out = {};
      this.paneKeys.forEach((k) => {
        const p = this.paneOf(k);
        if (!p) return;
        out[k] = this.isPaneOpen(k) ? Math.round(p.getBoundingClientRect().height) : null;
      });
      try { localStorage.setItem(LS_PANES, JSON.stringify(out)); } catch (e) { /* ignore */ }
      this._layoutSig = '';
      this.layoutPanes();
    },

    restorePanes() {
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem(LS_PANES) || 'null'); } catch (e) { saved = null; }
      const toc = this.paneOf('toc');
      const todo = this.paneOf('todo');
      if (!saved) {
        if (toc) toc.style.flex = '0 0 38%';
        if (todo) todo.style.flex = '0 0 28%';
        return;
      }
      ['toc', 'todo', 'notes'].forEach((k) => {
        const p = this.paneOf(k);
        if (p && typeof saved[k] === 'number') p.style.flex = '0 0 ' + Math.round(saved[k]) + 'px';
      });
    },

    /* ---------- 拖拽 ---------- */
    bindResizers() {
      this.dragResizer(document.getElementById('resizerLeft'), (dx) => {
        const next = U.clamp(App.config.data.ui.leftWidth + dx, 240, 620);
        App.config.data.ui.leftWidth = next;
        document.documentElement.style.setProperty('--left-width', next + 'px');
      }, () => App.config.save());

      this.dragResizer(document.getElementById('resizerRight'), (dx) => {
        const next = U.clamp(App.config.data.ui.rightWidth - dx, 300, 760);
        App.config.data.ui.rightWidth = next;
        document.documentElement.style.setProperty('--right-width', next + 'px');
      }, () => App.config.save());

      // 分隔条在 layoutPanes 里按需创建时各自绑定
    },

    dragResizer(el, onMove, onEnd) {
      if (!el) return;
      let startX = 0, dragging = false;
      el.addEventListener('mousedown', (ev) => {
        dragging = true;
        startX = ev.clientX;
        document.body.classList.add('col-resizing');
        ev.preventDefault();
      });
      window.addEventListener('mousemove', (ev) => {
        if (!dragging) return;
        onMove(ev.clientX - startX);
        startX = ev.clientX;
        App.outline && App.outline.bindScroll && App.ai.updateStrip();
      });
      window.addEventListener('mouseup', () => {
        if (!dragging) return;
        dragging = false;
        document.body.classList.remove('col-resizing');
        onEnd && onEnd();
      });
    },

    /* 拖动分隔条 = 调整它上面那块的高度 */
    bindPaneSplitter(splitter, key) {
      let startY = 0, startH = 0, dragging = false, target = null;

      splitter.addEventListener('mousedown', (ev) => {
        if (ev.button !== 0) return;
        const above = splitter.dataset.above;
        const pane = above ? this.paneOf(above) : null;
        if (!pane) return;
        target = pane;
        dragging = true;
        startY = ev.clientY;
        startH = pane.getBoundingClientRect().height;
        document.body.classList.add('row-resizing');
        ev.preventDefault();
      });

      window.addEventListener('mousemove', (ev) => {
        if (!dragging || !target) return;
        const max = Math.max(80, window.innerHeight - 140);
        const h = U.clamp(startH + (ev.clientY - startY), 56, max);
        target.style.flex = '0 0 ' + h + 'px';
      });

      window.addEventListener('mouseup', () => {
        if (!dragging) return;
        dragging = false;
        document.body.classList.remove('row-resizing');
        target = null;
        this.savePanes();
      });
    },

    /* ---------- 在标题上拖动 = 调整目录 / 待办 / 笔记的上下顺序 ---------- */
    bindPaneDrag() {
      let dragKey = null;
      const clearMarks = () => {
        U.qsa('.pane-drop-before, .pane-drop-after').forEach((n) => {
          n.classList.remove('pane-drop-before', 'pane-drop-after');
        });
      };

      this.paneKeys.forEach((key) => {
        const pane = this.paneOf(key);
        if (!pane) return;
        const head = pane.querySelector('.pane-head');
        if (!head) return;
        head.setAttribute('draggable', 'true');
        head.classList.add('pane-head-drag');
        head.title = '拖动这一行可以调整上下的位置';

        head.addEventListener('dragstart', (ev) => {
          if (ev.target.closest('button, input, select, textarea')) { ev.preventDefault(); return; }
          dragKey = key;
          pane.classList.add('pane-dragging');
          try {
            ev.dataTransfer.effectAllowed = 'move';
            ev.dataTransfer.setData('text/plain', key);
          } catch (e) { /* ignore */ }
        });

        head.addEventListener('dragend', () => {
          dragKey = null;
          pane.classList.remove('pane-dragging');
          clearMarks();
        });

        pane.addEventListener('dragover', (ev) => {
          if (!dragKey || dragKey === key) return;
          ev.preventDefault();
          const r = pane.getBoundingClientRect();
          const after = ev.clientY > r.top + r.height * 0.5;
          pane.classList.toggle('pane-drop-after', after);
          pane.classList.toggle('pane-drop-before', !after);
        });

        pane.addEventListener('dragleave', () => {
          pane.classList.remove('pane-drop-before', 'pane-drop-after');
        });

        pane.addEventListener('drop', (ev) => {
          ev.preventDefault();
          if (!dragKey || dragKey === key) { clearMarks(); return; }
          const r = pane.getBoundingClientRect();
          const after = ev.clientY > r.top + r.height * 0.5;
          const order = this.paneOrder().filter((k) => k !== dragKey);
          let at = order.indexOf(key);
          if (at < 0) at = order.length;
          order.splice(after ? at + 1 : at, 0, dragKey);
          clearMarks();
          this.setPaneOrder(order);
          U.toast('已调整「' + ({ toc: '目录', todo: '待办', notes: '笔记' }[dragKey] || '') + '」的位置', 'success');
          dragKey = null;
        });
      });
    },

    /* ---------- 面板折叠按钮 ---------- */
    bindPaneToggles() {
      U.qsa('.pane-toggle').forEach((btn) => {
        btn.addEventListener('click', () => {
          const pane = document.getElementById('pane' + cap(btn.dataset.pane));
          if (!pane) return;
          pane.classList.toggle('collapsed');
          btn.querySelector('.chev').textContent = pane.classList.contains('collapsed') ? '▸' : '▾';
          this._layoutSig = '';
          this.layoutPanes();
        });
      });
    },
  };

  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  /* ================= 启动 ================= */
  async function boot() {
    // 1. 存储层
    await App.store.init();

    // 2. 配置
    await App.config.load();
    App.config.applyTheme();

    // 3. 布局
    document.documentElement.style.setProperty('--left-width', (App.config.data.ui.leftWidth || 320) + 'px');
    document.documentElement.style.setProperty('--right-width', (App.config.data.ui.rightWidth || 400) + 'px');
    ui.cleanupLegacySplitters();
    ui.restorePanes();
    ui.bindResizers();
    ui.bindPaneToggles();
    ui.bindPaneDrag();
    ui.bindSideMask();
    ui.bindMobileSplit();
    window.addEventListener('resize', U.debounce(() => { ui.layoutPanes(); ui.applyMobileLayout(); }, 150));
    const mqNarrow = window.matchMedia('(max-width: 860px)');
    if (mqNarrow.addEventListener) mqNarrow.addEventListener('change', () => ui.applyMobileLayout());
    document.getElementById('aiMobileMode').addEventListener('click', () => ui.toggleMobileAiMode());

    document.getElementById('leftCollapse').addEventListener('click', () => ui.setLeft(false));
    document.getElementById('rightCollapse') && document.getElementById('rightCollapse').addEventListener('click', () => ui.setRight(false));
    document.getElementById('aiCollapse').addEventListener('click', () => ui.setRight(false));
    document.getElementById('leftToggle').addEventListener('click', () => ui.setLeft(true));
    document.getElementById('aiToggle').addEventListener('click', () => ui.setRight(true));

    // 4. 各模块
    App.outline.init();
    App.daily.init();
    App.ai.init();
    App.pomodoro.init();
    App.settings.init();
    App.center.init();

    // 顶部：全部展开 / 全部折叠
    document.getElementById('foldAll').addEventListener('change', (ev) => {
      ui.foldAll(ev.target.checked);
    });

    // 顶部：悬浮计时器显示 / 隐藏
    document.getElementById('pomoToggle').addEventListener('click', () => App.pomodoro.toggleVisible());
    ui.syncPomoBtn();

    // 左右栏初始状态
    const uiCfg = App.config.data.ui;
    if (uiCfg.leftOpen) ui.setLeft(true); else document.getElementById('leftToggle').classList.remove('hidden');
    if (uiCfg.rightOpen) ui.setRight(true); else document.getElementById('aiToggle').classList.remove('hidden');
    ui.foldAll(true);
    ui.layoutPanes();
    ui.applyMobileLayout();

    // 5. 加载内容（顺序关键：AI 已就绪后再加载页面，才能绑定划词）
    await App.center.start();
    await App.ai.start();

    // 6. 状态条
    ui.setSaveFlag(App.store.modeLabel ? App.store.modeLabel() : (App.store.mode === 'server' ? '本地服务' : '浏览器缓存'));

    // 7. 快捷键
    document.addEventListener('keydown', (ev) => {
      if (ev.ctrlKey && !ev.shiftKey && ev.key.toLowerCase() === 'b') {
        ev.preventDefault();
        ui.setLeft(!ui.isLeftOpen());
      }
      if (ev.ctrlKey && ev.key.toLowerCase() === 'j') {
        ev.preventDefault();
        ui.setRight(!ui.isRightOpen());
      }
      if (ev.ctrlKey && ev.key.toLowerCase() === 's') {
        ev.preventDefault();
        App.daily.save();
        App.ai.saveChatNow();
        U.toast('已保存', 'success');
      }
    });

    // 8. 退出时保存
    const flushAll = () => {
      try { App.daily.flush(); } catch (e) {}
      try { App.ai.flush(); } catch (e) {}
      try { App.pomodoro.saveState(); } catch (e) {}
      try { App.config.save(); } catch (e) {}
    };
    window.addEventListener('pagehide', flushAll);
    window.addEventListener('beforeunload', flushAll);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushAll();
    });

    // 打开就开始监听语音列表
    if (window.speechSynthesis) {
      try { speechSynthesis.getVoices(); } catch (e) {}
    }
  }

  /* ---------- PWA：独立于启动流程注册 Service Worker ---------- */
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    const registerPwa = () => {
      navigator.serviceWorker.register('./sw.js').then((reg) => {
        if (reg.waiting) reg.waiting.postMessage('SKIP_WAITING');
      }).catch((e) => {
        console.warn('[pwa] Service Worker 注册失败', e);
      });
    };
    if (document.readyState === 'complete') registerPwa();
    else window.addEventListener('load', registerPwa, { once: true });
  }

  App.ui = ui;
  App.boot = boot;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
