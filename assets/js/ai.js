/* ai.js —— 右侧 AI 面板
   · 三种 API 形态：openai-completions / openai-responses / claude-messages
   · 流式输出、对话历史（pages/日期/日期-命题.md）、提示词与 @ 引用
   · 中间页面划词浮层、语音朗读、定位条 */
(function () {
  'use strict';
  const App = (window.App = window.App || {});
  const U = App.util;

  const ai = {
    messages: [],
    chatFile: '',
    chatTitle: '',
    streaming: false,
    abort: null,
    ctx: [],
    frameDoc: null,
    frame: null,
    selMenuEl: null,
    lastAssistantEl: null,
    _saveTimer: null,
    _ttsAudio: null,

    /* ================= 初始化 ================= */
    init() {
      this.logEl = document.getElementById('chatLog');
      this.emptyEl = document.getElementById('chatEmpty');
      this.input = document.getElementById('chatInput');
      this.strip = document.getElementById('aiStrip');

      document.getElementById('sendBtn').addEventListener('click', () => this.send());
      document.getElementById('stopBtn').addEventListener('click', () => this.stop());
      document.getElementById('newChatBtn').addEventListener('click', () => this.newChat(true));
      document.getElementById('historyBtn').addEventListener('click', () => this.toggleHistory(true));
      document.getElementById('historyClose').addEventListener('click', () => this.toggleHistory(false));
      document.getElementById('promptBtn').addEventListener('click', () => this.showPromptPicker());
      document.getElementById('mentionBtn').addEventListener('click', () => this.showMentionPicker());
      document.getElementById('aiSettingsBtn').addEventListener('click', () => App.settings.open('ai'));
      const topSettings = document.getElementById('aiSettingsTop');
      if (topSettings) topSettings.addEventListener('click', () => App.settings.open('ai'));

      this.input.addEventListener('input', () => {
        this.autosize();
        this.maybeFilterQuick();
      });
      this.input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
          ev.preventDefault();
          if (this.quickOpen) { this.pickQuickFirst(); return; }
          this.send();
          return;
        }
        if (ev.key === '/' && this.input.value === '') {
          setTimeout(() => this.showPromptPicker(), 0);
        }
        if (ev.key === '@') {
          setTimeout(() => this.showMentionPicker(), 0);
        }
        if (ev.key === 'Escape') this.hideQuick();
        if (ev.key === 'ArrowDown' && this.quickOpen) {
          ev.preventDefault();
          this.moveQuick(1);
        }
        if (ev.key === 'ArrowUp' && this.quickOpen) {
          ev.preventDefault();
          this.moveQuick(-1);
        }
      });

      const select = document.getElementById('modelSelect');
      select.addEventListener('change', () => {
        App.config.data.ai.defaultModel = select.value;
        App.config.save();
        U.toast('默认模型：' + select.value.replace('::', ' · '), 'info');
      });

      this.populateModels();
      this.logEl.addEventListener('scroll', U.throttle(() => this.updateStrip(), 200));
      window.addEventListener('resize', U.throttle(() => this.updateStrip(), 200));
      document.addEventListener('click', (e) => {
        const pop = document.getElementById('quickPop');
        if (pop && !pop.classList.contains('hidden') && !pop.contains(e.target) && !e.target.closest('#chatInput,#promptBtn,#mentionBtn')) {
          this.hideQuick();
        }
      });

      return this;
    },

    async start() {
      await this.loadTodayChat();
      this.populateModels();
    },

    populateModels() {
      const select = document.getElementById('modelSelect');
      const models = App.config.allModels();
      const current = App.config.data.ai.defaultModel || (models[0] && models[0].key) || '';
      select.innerHTML = '';
      if (!models.length) {
        select.appendChild(U.el('option', { value: '', text: '未配置模型' }));
        return;
      }
      models.forEach((m) => {
        select.appendChild(U.el('option', { value: m.key, text: m.label, selected: m.key === current }));
      });
      if (!models.some((m) => m.key === current)) select.value = models[0].key;
    },

    /* ================= 输入框 ================= */
    autosize() {
      const el = this.input;
      el.style.height = 'auto';
      el.style.height = Math.min(el.scrollHeight, 160) + 'px';
    },

    /* ================= 上下文（引用） ================= */
    addContext(item) {
      if (!item || !item.text) return;
      const exists = this.ctx.find((c) => c.label === item.label && c.text === item.text);
      if (!exists) this.ctx.push(Object.assign({ id: U.uid('ctx') }, item));
      this.renderContext();
    },

    removeContext(id) {
      this.ctx = this.ctx.filter((c) => c.id !== id);
      this.renderContext();
    },

    renderContext() {
      const bar = document.getElementById('contextBar');
      bar.innerHTML = '';
      if (!this.ctx.length) { bar.classList.add('hidden'); return; }
      bar.classList.remove('hidden');
      this.ctx.forEach((c) => {
        const chip = U.el('div', { class: 'ctx-chip', title: c.text.slice(0, 300) }, [
          U.el('span', { class: 'ctx-tag', text: c.label }),
          U.el('span', { class: 'ctx-text', text: c.text.replace(/\s+/g, ' ').slice(0, 60) + (c.text.length > 60 ? '…' : '') }),
          U.el('button', { class: 'ctx-del', text: '×', on: { click: () => this.removeContext(c.id) } }),
        ]);
        bar.appendChild(chip);
      });
    },

    /** 中间页面选中内容同步（selection → 引用条） */
    setSelectionContext(text, headingLabel) {
      this.ctx = this.ctx.filter((c) => c.kind !== 'selection');
      if (text && text.trim()) {
        this.ctx.push({
          id: U.uid('ctx'), kind: 'selection',
          label: headingLabel || '页面选中内容',
          text: text.trim(),
        });
      }
      this.renderContext();
    },

    setContextFromFrame() { this.setSelectionContext(''); },

    /* ================= 页面绑定（划词菜单 + 选中同步） ================= */
    bindFrame(doc, frame) {
      this.frameDoc = doc;
      this.frame = frame;
      this.setSelectionContext('');
      if (!doc) return;

      const onSelect = U.debounce(() => {
        const text = this.selectionText();
        if (text) {
          const heading = this.nearestHeadingLabel();
          this.setSelectionContext(text, heading);
        }
      }, 350);

      doc.addEventListener('selectionchange', () => onSelect());
      doc.addEventListener('mouseup', () => {
        const text = this.selectionText();
        if (!text) { this.hideSelMenu(); return; }
        this.setSelectionContext(text, this.nearestHeadingLabel());
        if (App.config.data.ui.selectionAI !== false) this.showSelMenu(text);
      });
      doc.addEventListener('scroll', () => { if (!this.selPopEl) this.hideSelMenu(); }, { passive: true });
      doc.addEventListener('mousedown', () => this.hideSelMenu());
    },

    selectionText() {
      if (!this.frameDoc) return '';
      try {
        const sel = this.frameDoc.getSelection ? this.frameDoc.getSelection() : null;
        if (!sel || sel.rangeCount === 0) return '';
        return String(sel.toString() || '').replace(/\s+/g, ' ').trim().slice(0, 2000);
      } catch (e) { return ''; }
    },

    nearestHeadingLabel() {
      if (!this.frameDoc) return '页面内容';
      try {
        const sel = this.frameDoc.getSelection();
        if (!sel || !sel.anchorNode) return '页面内容';
        let node = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
        while (node) {
          if (/^H[1-6]$/.test(node.tagName)) return node.textContent.replace(/\s+/g, ' ').trim();
          node = node.parentElement;
        }
        return (this.frameDoc.title || '页面内容').trim();
      } catch (e) { return '页面内容'; }
    },

    /* ---------- 划词浮层（渲染在父窗口，不受页面样式影响） ---------- */
    selLayer() {
      let layer = document.getElementById('selLayer');
      if (!layer) {
        layer = U.el('div', { class: 'sel-layer', id: 'selLayer' });
        document.body.appendChild(layer);
      }
      return layer;
    },

    selectionRect() {
      if (!this.frameDoc || !this.frame) return null;
      try {
        const sel = this.frameDoc.getSelection();
        if (!sel || !sel.rangeCount) return null;
        const r = sel.getRangeAt(0).getBoundingClientRect();
        const fr = this.frame.getBoundingClientRect();
        if (!r || (!r.width && !r.height)) return null;
        return { left: fr.left + r.left, top: fr.top + r.top, bottom: fr.top + r.bottom, width: r.width };
      } catch (e) { return null; }
    },

    /* 划词后可选的动作：先用户自定义提示词，再内置的朗读 / 搜索 */
    selActions() {
      const out = [];
      const items = App.config.selectionItems ? App.config.selectionItems() : (App.config.data.selectionMenu || []);
      items.forEach((it) => out.push({ id: it.id, label: it.label, kind: 'prompt', item: it }));
      const bi = App.config.builtins ? App.config.builtins() : { speak: true, search: true };
      if (bi.speak) out.push({ id: 'b-speak', label: '朗读', kind: 'speak' });
      if (bi.search) out.push({ id: 'b-search', label: '搜索', kind: 'search' });
      return out;
    },

    showSelMenu(text) {
      const actions = this.selActions();
      if (!actions.length) return;
      const rect = this.selectionRect();
      if (!rect) return;
      const layer = this.selLayer();
      layer.innerHTML = '';

      const menu = U.el('div', { class: 'sel-menu' });
      const max = Math.max(1, parseInt(App.config.get('ui.selectionMenuCount'), 10) || 4);
      const shown = actions.slice(0, max);
      const rest = actions.slice(max);

      const mkBtn = (a) => {
        const b = U.el('button', { class: 'sel-menu-btn', text: a.label });
        b.addEventListener('mousedown', (e) => e.preventDefault());
        b.addEventListener('click', () => { this.hideSelMenu(); this.runSelAction(text, a, rect); });
        return b;
      };
      shown.forEach((a) => menu.appendChild(mkBtn(a)));

      if (rest.length) {
        const wrap = U.el('div', { class: 'sel-menu-more' });
        const more = U.el('button', { class: 'sel-menu-btn more', text: '⋯' });
        more.title = '更多操作';
        const sub = U.el('div', { class: 'sel-menu-sub' });
        rest.forEach((a) => sub.appendChild(mkBtn(a)));
        let timer = null;
        const openSub = () => { clearTimeout(timer); wrap.classList.add('open'); };
        const closeSub = () => { clearTimeout(timer); timer = setTimeout(() => wrap.classList.remove('open'), 160); };
        wrap.addEventListener('mouseenter', openSub);
        wrap.addEventListener('mouseleave', closeSub);
        more.addEventListener('mousedown', (e) => e.preventDefault());
        more.addEventListener('click', (e) => { e.stopPropagation(); wrap.classList.toggle('open'); });
        wrap.appendChild(more);
        wrap.appendChild(sub);
        menu.appendChild(wrap);
      }

      const ask = U.el('button', { class: 'sel-menu-btn ask', text: '问 AI' });
      ask.addEventListener('mousedown', (e) => e.preventDefault());
      ask.addEventListener('click', () => {
        this.hideSelMenu();
        this.addContext({ label: this.nearestHeadingLabel() || '页面选中内容', text: text, kind: 'selection' });
        this.input.focus();
      });
      menu.appendChild(ask);

      layer.appendChild(menu);
      const estW = menu.offsetWidth || (shown.length * 54 + 96);
      const left = U.clamp(rect.left, 8, Math.max(8, window.innerWidth - estW - 8));
      let top = rect.bottom + 8;
      if (top + 40 > window.innerHeight) top = Math.max(8, rect.top - 42);
      menu.style.left = left + 'px';
      menu.style.top = top + 'px';
      this.selMenuEl = menu;
    },

    runSelAction(text, action, rect) {
      if (!action) return;
      if (action.kind === 'speak') { this.speakBar(text, rect); return; }
      if (action.kind === 'search') { this.openSearchPanel(text, rect); return; }
      this.runSelectionAI(text, action.item, rect);
    },

    /* 划词朗读：带暂停 / 继续 / 停止的小浮条 */
    speakBar(text, rect) {
      const layer = this.selLayer();
      layer.innerHTML = '';
      const bar = U.el('div', { class: 'sel-pop sel-tts' });
      bar.innerHTML =
        '<div class="sel-tts-inner">' +
        '<span class="sel-tts-label">朗读中</span>' +
        '<button class="mini-btn sel-tts-toggle">暂停</button>' +
        '<button class="mini-btn sel-tts-stop">停止</button>' +
        '<button class="sel-pop-x" title="关闭">×</button>' +
        '</div>';
      layer.appendChild(bar);
      this.selPopEl = bar;

      const toggle = bar.querySelector('.sel-tts-toggle');
      const stop = bar.querySelector('.sel-tts-stop');
      toggle.addEventListener('click', () => { this.speak(text, toggle); });
      stop.addEventListener('click', () => { this.stopSpeak(); this.hideSelMenu(); });
      bar.querySelector('.sel-pop-x').addEventListener('click', () => { this.stopSpeak(); this.hideSelMenu(); });

      const width = 240;
      bar.style.left = U.clamp(rect ? rect.left : 40, 8, Math.max(8, window.innerWidth - width - 8)) + 'px';
      bar.style.top = U.clamp(rect ? rect.bottom + 8 : 60, 8, Math.max(8, window.innerHeight - 60)) + 'px';

      this.speak(text, toggle);
    },

    /* ---------- 划词搜索 ---------- */
    openSearchPanel(text, rect) {
      const q = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
      if (!q) return;
      const engines = App.config.searchEngines ? App.config.searchEngines() : [];
      const cfg = App.config.data.search || {};
      const openIn = cfg.openIn === 'tab' ? 'tab' : 'panel';
      if (openIn === 'tab') {
        const eng = App.config.searchEngine(cfg.engine);
        window.open(App.config.buildSearchUrl(eng, q), '_blank', 'noopener');
        return;
      }

      const layer = this.selLayer();
      layer.innerHTML = '';
      const pop = U.el('div', { class: 'sel-pop sel-search' });
      pop.innerHTML =
        '<div class="sel-pop-head">' +
        '<span class="sel-pop-title"><b>搜索</b><span class="sel-pop-sub">' + U.escapeHtml(q.slice(0, 60)) + '</span></span>' +
        '<button class="sel-pop-x" title="关闭">×</button>' +
        '</div>' +
        '<div class="sel-search-bar">' +
        '<select class="sel-search-engine"></select>' +
        '<button class="mini-btn sel-search-go">搜索</button>' +
        '<button class="mini-btn sel-search-tab">新页面</button>' +
        '</div>' +
        '<div class="sel-search-body"><iframe class="sel-search-frame" referrerpolicy="no-referrer" loading="lazy"></iframe>' +
        '<div class="sel-search-tip">若下方空白，是该搜索引擎不允许被嵌入，点「新页面」即可。</div></div>';
      layer.appendChild(pop);
      this.selPopEl = pop;

      const sel = pop.querySelector('.sel-search-engine');
      let activeId = (cfg.engine && engines.some((e) => e.id === cfg.engine)) ? cfg.engine : (engines[0] && engines[0].id);
      engines.forEach((e) => {
        const o = document.createElement('option');
        o.value = e.id;
        o.textContent = e.name;
        if (e.id === activeId) o.selected = true;
        sel.appendChild(o);
      });

      const frame = pop.querySelector('.sel-search-frame');
      const go = (id) => {
        activeId = id;
        const url = App.config.buildSearchUrl(App.config.searchEngine(id), q);
        frame.src = url;
        pop.dataset.url = url;
      };
      const url0 = App.config.buildSearchUrl(App.config.searchEngine(activeId), q);
      frame.src = url0;
      pop.dataset.url = url0;

      sel.addEventListener('change', () => go(sel.value));
      pop.querySelector('.sel-search-go').addEventListener('click', () => go(activeId));
      pop.querySelector('.sel-search-tab').addEventListener('click', () => {
        window.open(pop.dataset.url || url0, '_blank', 'noopener');
      });
      pop.querySelector('.sel-pop-x').addEventListener('click', () => this.hideSelMenu());

      const head = pop.querySelector('.sel-pop-head');
      head.addEventListener('mousedown', (ev) => {
        if (ev.target.closest('button')) return;
        const sx = ev.clientX, sy = ev.clientY;
        const sl = parseFloat(pop.style.left) || 0, st = parseFloat(pop.style.top) || 0;
        const move = (e) => {
          pop.style.left = U.clamp(sl + e.clientX - sx, 0, window.innerWidth - pop.offsetWidth) + 'px';
          pop.style.top = U.clamp(st + e.clientY - sy, 0, window.innerHeight - 40) + 'px';
        };
        const up = () => {
          window.removeEventListener('mousemove', move);
          window.removeEventListener('mouseup', up);
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
        ev.preventDefault();
      });

      const width = Math.min(520, window.innerWidth - 24);
      pop.style.width = width + 'px';
      pop.style.height = Math.min(460, window.innerHeight - 40) + 'px';
      pop.style.left = U.clamp(rect ? rect.left : 40, 10, Math.max(10, window.innerWidth - width - 10)) + 'px';
      pop.style.top = U.clamp(rect ? rect.bottom + 10 : 60, 10, Math.max(10, window.innerHeight - 200)) + 'px';
    },

    hideSelMenu() {
      const layer = document.getElementById('selLayer');
      if (layer) layer.innerHTML = '';
      this.selMenuEl = null;
      this.selPopEl = null;
    },

    /* 划词提问 → 浮层（可拖动 / 可调整大小）→ 自动保存到 snaps.md */
    async runSelectionAI(text, item, rect) {
      const layer = this.selLayer();
      const pop = U.el('div', { class: 'sel-pop' });
      pop.innerHTML =
        '<div class="sel-pop-head">' +
        '<span class="sel-pop-title"><b>' + U.escapeHtml(item.label) + '</b><span class="sel-pop-sub">划词结果</span></span>' +
        '<button class="sel-pop-x" title="关闭">×</button>' +
        '</div>' +
        '<div class="sel-pop-body md-body"><span class="sel-pop-thinking">思考中…</span></div>' +
        '<div class="sel-pop-foot">' +
        '<span class="sel-pop-status">请求中…</span>' +
        '<button class="mini-btn sel-copy">复制</button>' +
        '<button class="mini-btn sel-tochat">加入对话</button>' +
        '</div>';
      layer.appendChild(pop);
      this.selPopEl = pop;

      const head = pop.querySelector('.sel-pop-head');
      const body = pop.querySelector('.sel-pop-body');
      const status = pop.querySelector('.sel-pop-status');
      let answer = '';
      this._selAnswer = '';
      this._selSavePath = '';

      // 初始位置与尺寸
      const width = Math.min(420, window.innerWidth - 24);
      pop.style.width = width + 'px';
      pop.style.maxHeight = Math.min(500, window.innerHeight - 20) + 'px';
      let left = U.clamp(rect.left, 10, Math.max(10, window.innerWidth - width - 10));
      let top = rect.bottom + 10;
      if (top + 240 > window.innerHeight) top = Math.max(10, rect.top - 260);
      pop.style.left = left + 'px';
      pop.style.top = top + 'px';

      // 拖动（拖标题栏）
      head.addEventListener('mousedown', (ev) => {
        if (ev.target.closest('button')) return;
        const startX = ev.clientX, startY = ev.clientY;
        const startLeft = parseFloat(pop.style.left) || 0;
        const startTop = parseFloat(pop.style.top) || 0;
        const move = (e) => {
          pop.style.left = U.clamp(startLeft + e.clientX - startX, 0, window.innerWidth - pop.offsetWidth) + 'px';
          pop.style.top = U.clamp(startTop + e.clientY - startY, 0, window.innerHeight - 40) + 'px';
        };
        const up = () => {
          window.removeEventListener('mousemove', move);
          window.removeEventListener('mouseup', up);
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
        ev.preventDefault();
      });

      pop.querySelector('.sel-pop-x').addEventListener('click', () => this.hideSelMenu());
      pop.querySelector('.sel-copy').addEventListener('click', async () => {
        if (await U.copyText(answer)) U.toast('已复制', 'success');
      });
      pop.querySelector('.sel-tochat').addEventListener('click', () => {
        this.addContext({ label: '划词：' + item.label, text: text, kind: 'selection' });
        this.input.focus();
        this.hideSelMenu();
      });

      const { provider, model } = App.config.resolveModel();
      if (!provider || !provider.apiKey) {
        body.innerHTML = '<span class="sel-pop-warn">还没配置可用的 API Key，先点右上角 ⚙ 在「AI」里填一个。</span>';
        status.textContent = '未配置 API';
        return;
      }

      const update = U.throttle(() => {
        body.innerHTML = App.md.render(answer || ' ');
        body.scrollTop = body.scrollHeight;
      }, 120);

      try {
        status.textContent = '生成中…';
        await callModel({
          provider: provider,
          model: model,
          messages: [{ role: 'user', content: item.prompt + '\n\n【选中的内容】\n' + text }],
          onDelta: (d) => { answer += d; this._selAnswer = answer; update(); },
        });
        body.innerHTML = App.md.render(answer);
        this._selAnswer = answer;
        const savedPath = await this.saveSnap(text, item.prompt, answer);
        if (savedPath) {
          if (App.store.persistent()) {
            status.textContent = '已保存 · ' + savedPath;
          } else {
            status.textContent = '已存浏览器缓存 · ' + savedPath;
            U.toast('当前未连接本地文件夹，划词结果存在浏览器缓存里，可在「设置 → 数据」导出', 'info', 3400);
          }
        } else {
          status.textContent = '已生成 · 保存失败';
        }
      } catch (e) {
        answer = '⚠️ ' + e.message;
        body.innerHTML = App.md.render(answer);
        status.textContent = '调用失败';
      }
    },

    /* ================= 提示词 / @ 引用 ================= */
    showPromptPicker() {
      const items = (App.config.data.prompts || []).map((p) => ({
        label: p.name, desc: p.prompt.replace(/\n/g, ' ').slice(0, 60), value: p.prompt, id: p.id, type: 'prompt',
      }));
      this.showQuick(items, '提示词', (item) => {
        const el = this.input;
        const caret = el.selectionStart || el.value.length;
        let before = el.value.slice(0, caret);
        // 去掉刚输入的 “/”
        if (before.slice(-1) === '/') before = before.slice(0, -1);
        const after = el.value.slice(caret);
        el.value = before + item.value + after;
        el.focus();
        el.selectionStart = el.selectionEnd = (before + item.value).length;
        this.autosize();
      });
      const filterVal = this.input.value.trim();
      if (filterVal.startsWith('/')) this.filterQuick(filterVal.slice(1));
    },

    showMentionPicker() {
      const items = [];
      const title = App.center.current && App.center.current.title;
      if (title) items.push({ label: '页面标题：' + title, desc: '引用整个页面主题', value: title, type: 'title' });
      (App.outline.headings || []).forEach((h) => {
        items.push({ label: 'H' + h.level + ' · ' + h.text, desc: '引用该标题段落', value: h.text, type: 'heading', level: h.level, id: h.id });
      });
      const selText = this.selectionText();
      if (selText) items.push({ label: '当前选中内容', desc: selText.slice(0, 60), value: selText, type: 'selection' });

      if (!items.length) { U.toast('中间页面还没有可引用的内容', 'info'); return; }

      this.showQuick(items, '引用中间页面内容', (item) => {
        const el = this.input;
        const caret = el.selectionStart || el.value.length;
        let before = el.value.slice(0, caret);
        if (before.slice(-1) === '@') before = before.slice(0, -1);
        const after = el.value.slice(caret);
        const token = '@' + (item.type === 'title' ? '页面' : item.type === 'heading' ? 'H' + item.level : '选中') + ' ';
        el.value = before + token + after;
        el.focus();
        el.selectionStart = el.selectionEnd = (before + token).length;
        this.autosize();

        this.addContext({ label: item.label, text: item.value, kind: item.type });
        if (item.type === 'heading' && item.id) App.outline.jump(item.id);
      });
    },

    /* ================= 快捷浮层 ================= */
    showQuick(items, title, onPick) {
      const pop = document.getElementById('quickPop');
      this.quickItems = items;
      this.quickOnPick = onPick;
      this.quickTitle = title;
      this.quickIndex = 0;
      pop.innerHTML = '';
      pop.appendChild(U.el('div', { class: 'quick-head', text: title }));
      const list = U.el('div', { class: 'quick-list' });
      items.forEach((it, idx) => {
        const row = U.el('div', { class: 'quick-item' + (idx === 0 ? ' active' : ''), data: { idx: idx } }, [
          U.el('span', { class: 'quick-label', text: it.label }),
          U.el('span', { class: 'quick-desc', text: it.desc || '' }),
        ]);
        row.addEventListener('mousedown', (e) => e.preventDefault());
        row.addEventListener('click', () => { this.hideQuick(); onPick(it); });
        row.addEventListener('mouseenter', () => {
          this.quickIndex = idx;
          U.qsa('.quick-item', pop).forEach((n) => n.classList.toggle('active', Number(n.dataset.idx) === idx));
        });
        list.appendChild(row);
      });
      pop.appendChild(list);
      pop.classList.remove('hidden');
      this.quickOpen = true;
    },

    filterQuick(keyword) {
      const kw = (keyword || '').toLowerCase();
      U.qsa('.quick-item', document.getElementById('quickPop')).forEach((n) => {
        const text = n.textContent.toLowerCase();
        n.classList.toggle('hidden', kw ? !text.includes(kw) : false);
      });
    },

    maybeFilterQuick() {
      if (!this.quickOpen) return;
      const v = this.input.value;
      if (v.startsWith('/')) this.filterQuick(v.slice(1));
      else if (v.startsWith('@')) this.filterQuick(v.slice(1));
    },

    hideQuick() {
      document.getElementById('quickPop').classList.add('hidden');
      this.quickOpen = false;
    },

    pickQuickFirst() {
      const visible = U.qsa('.quick-item', document.getElementById('quickPop')).filter((n) => !n.classList.contains('hidden'));
      if (!visible.length) { this.hideQuick(); return; }
      const item = this.quickItems[Number(visible[Math.min(this.quickIndex, visible.length - 1)].dataset.idx)];
      this.hideQuick();
      if (item && this.quickOnPick) this.quickOnPick(item);
    },

    moveQuick(dir) {
      const visible = U.qsa('.quick-item', document.getElementById('quickPop')).filter((n) => !n.classList.contains('hidden'));
      if (!visible.length) return;
      const cur = visible.findIndex((n) => n.classList.contains('active'));
      let next = (cur < 0 ? 0 : cur + dir);
      if (next < 0) next = visible.length - 1;
      if (next >= visible.length) next = 0;
      visible.forEach((n, i) => n.classList.toggle('active', i === next));
      this.quickIndex = Number(visible[next].dataset.idx);
    },

    /* ================= 发送 ================= */
    async send() {
      if (this.streaming) return;
      const raw = this.input.value.trim();
      const refs = this.ctx.slice();
      if (!raw && !refs.length) return;

      const { provider, model } = App.config.resolveModel(
        document.getElementById('modelSelect').value
      );
      if (!provider) {
        U.toast('请先在设置里配置 AI 供应商', 'error');
        App.settings.open('ai');
        return;
      }
      if (!provider.apiKey && provider.type !== 'custom') {
        U.toast('「' + provider.name + '」还没有填写 API Key', 'error');
        App.settings.open('ai');
        return;
      }

      const display = raw || '请阅读下面的引用内容并回答';
      const full = refs.length
        ? display + '\n\n' + refs.map((r) => '【引用 · ' + r.label + '】\n' + r.text).join('\n\n')
        : display;

      this.messages.push({
        id: U.uid('m'), role: 'user', content: full, display: display,
        refLabels: refs.map((r) => r.label), ts: U.now(),
      });
      this.ctx = [];
      this.renderContext();

      const assistant = { id: U.uid('m'), role: 'assistant', content: '', model: model, provider: provider.name, ts: U.now() };
      this.messages.push(assistant);

      this.input.value = '';
      this.autosize();
      this.hideQuick();
      this.renderAll();
      this.streaming = true;
      this.setBusy(true);

      if (!this.chatFile) this.chatFile = this.buildChatPath(display);

      const apiMessages = this.messages
        .filter((m) => m.role === 'user' || (m.role === 'assistant' && m.content))
        .map((m) => ({ role: m.role, content: m.content }));

      // 最后一条 assistant 是空占位，去掉
      if (apiMessages.length && apiMessages[apiMessages.length - 1].role === 'assistant' &&
          this.messages[this.messages.length - 1].content === '') {
        apiMessages.pop();
      }

      this.abort = new AbortController();
      let got = false;
      try {
        await callModel({
          provider: provider, model: model, messages: apiMessages, signal: this.abort.signal,
          onDelta: (d) => {
            got = true;
            assistant.content += d;
            this.updateAssistantStreaming();
          },
        });
        if (!got && !assistant.content) assistant.content = '（模型没有返回内容）';
      } catch (e) {
        if (e.name === 'AbortError') {
          assistant.content += '\n\n_（已停止）_';
        } else {
          assistant.content = (assistant.content ? assistant.content + '\n\n' : '') + '⚠️ ' + e.message;
        }
      } finally {
        this.streaming = false;
        this.abort = null;
        this.setBusy(false);
        this.renderAll();
        this.scheduleSave();
      }
    },

    stop() {
      if (this.abort) this.abort.abort();
    },

    setBusy(busy) {
      document.getElementById('sendBtn').classList.toggle('hidden', busy);
      document.getElementById('stopBtn').classList.toggle('hidden', !busy);
    },

    /** 流式过程中只更新最后一条 */
    updateAssistantStreaming() {
      const last = this.messages[this.messages.length - 1];
      if (!last) return;
      if (!this.lastAssistantEl) {
        this.renderAll();
        return;
      }
      const bodyEl = this.lastAssistantEl.querySelector('.msg-body');
      if (bodyEl) bodyEl.innerHTML = App.md.render(last.content);
      this.scrollToBottom();
    },

    /* ================= 渲染 ================= */
    renderAll() {
      this.logEl.innerHTML = '';
      const isEmpty = !this.messages.length;
      if (this.emptyEl) {
        this.logEl.appendChild(this.emptyEl);
        this.emptyEl.style.display = isEmpty ? '' : 'none';
      }
      this.lastAssistantEl = null;

      this.messages.forEach((m, idx) => {
        const node = this.renderMessage(m, idx);
        this.logEl.appendChild(node);
      });
      if (!isEmpty) this.scrollToBottom();
      this.updateStrip();
    },

    renderMessage(m, idx) {
      const isUser = m.role === 'user';
      const wrap = U.el('div', { class: 'msg ' + (isUser ? 'msg-user' : 'msg-assistant'), data: { idx: idx, id: m.id } });
      const head = U.el('div', { class: 'msg-head' }, [
        U.el('span', { class: 'msg-role', text: isUser ? '我' : (m.provider ? m.provider : 'AI') }),
        U.el('span', { class: 'msg-meta', text: [m.model, m.ts].filter(Boolean).join(' · ') }),
      ]);
      const body = U.el('div', { class: 'msg-body' });
      if (isUser) {
        body.textContent = m.display || m.content;
        body.classList.add('plain');
        if (m.refLabels && m.refLabels.length) {
          const refRow = U.el('div', { class: 'msg-refs' }, [
            U.el('span', { class: 'msg-refs-tag', text: '引用' }),
            U.el('span', { text: m.refLabels.join(' / ') }),
          ]);
          wrap.appendChild(head);
          wrap.appendChild(body);
          wrap.appendChild(refRow);
        } else {
          wrap.appendChild(head);
          wrap.appendChild(body);
        }
      } else {
        body.innerHTML = App.md.render(m.content);
        wrap.appendChild(head);
        wrap.appendChild(body);
        const actions = U.el('div', { class: 'msg-actions' }, [
          U.el('button', { class: 'mini-btn', text: '复制', on: { click: async () => {
            if (await U.copyText(m.content)) U.toast('已复制', 'success');
          } } }),
          U.el('button', { class: 'mini-btn', text: '引用', on: { click: () => {
            this.addContext({ label: '引用回复', text: m.content.slice(0, 1200) });
            this.input.focus();
          } } }),
          (function (self) {
            const btn = U.el('button', { class: 'mini-btn', text: '朗读', title: '点击朗读，再点一次暂停 / 继续' });
            btn.addEventListener('click', () => self.speak(m.content, btn));
            return btn;
          })(this),
          U.el('button', { class: 'mini-btn', text: '重答', on: { click: () => this.regenerate(idx) } }),
        ]);
        wrap.appendChild(actions);
        this.lastAssistantEl = wrap;
      }
      return wrap;
    },

    scrollToBottom() {
      this.logEl.scrollTop = this.logEl.scrollHeight;
    },

    updateStrip() {
      const strip = this.strip;
      strip.innerHTML = '';
      const userMsgs = [];
      U.qsa('.msg-user', this.logEl).forEach((el) => {
        userMsgs.push({ el: el, text: (el.querySelector('.msg-body') || {}).textContent || '' });
      });
      const total = this.logEl.scrollHeight || 1;
      userMsgs.forEach((um) => {
        const top = um.el.offsetTop / total * 100;
        const mark = U.el('div', { class: 'strip-mark', style: { top: Math.min(96, top) + '%' } }, [
          U.el('div', { class: 'strip-label' }, [
            U.el('div', { class: 'strip-label-text', text: um.text.replace(/\s+/g, ' ').slice(0, 60) }),
          ]),
        ]);
        mark.addEventListener('click', () => {
          um.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        strip.appendChild(mark);
      });
    },

    async regenerate(idx) {
      if (this.streaming) return;
      const m = this.messages[idx];
      if (!m || m.role !== 'assistant') return;
      // 截断到该条之前
      this.messages = this.messages.slice(0, idx);
      this.renderAll();
      // 重新发送上一个问题
      const prevUser = this.messages.filter((x) => x.role === 'user').pop();
      if (prevUser) {
        this.input.value = prevUser.display || prevUser.content;
        this.autosize();
        const keepFile = this.chatFile;
        const keepTitle = this.chatTitle;
        this.messages = this.messages.filter((x) => x !== prevUser);
        this.chatFile = keepFile; this.chatTitle = keepTitle;
        this.send();
      }
    },

    /* ================= 语音（朗读 / 暂停 / 继续） ================= */
    ttsLabel(btn, text) { if (btn) btn.textContent = text; },

    resetTts() {
      if (this._tts && this._tts.btn) this.ttsLabel(this._tts.btn, '朗读');
      this._tts = null;
    },

    async speak(text, btn) {
      const cur = this._tts;
      // 同一个按钮：播放中 → 暂停；已暂停 → 继续
      if (cur && btn && cur.btn === btn) {
        if (cur.status === 'playing') {
          if (cur.kind === 'speech') { try { speechSynthesis.pause(); } catch (e) {} }
          else if (cur.audio) { try { cur.audio.pause(); } catch (e) {} }
          cur.status = 'paused';
          this.ttsLabel(btn, '继续');
          return;
        }
        if (cur.status === 'paused') {
          if (cur.kind === 'speech') { try { speechSynthesis.resume(); } catch (e) {} }
          else if (cur.audio) { cur.audio.play().catch(function () {}); }
          cur.status = 'playing';
          this.ttsLabel(btn, '暂停');
          return;
        }
      }

      const tts = App.config.data.tts;
      const plain = String(text || '').replace(/```[\s\S]*?```/g, ' 代码块 ').replace(/[*_`#>]/g, '').slice(0, 4000);
      if (!plain) return;
      this.stopSpeak();
      this._tts = { btn: btn || null, status: 'loading', kind: null, audio: null, utter: null };
      if (btn) this.ttsLabel(btn, '加载中…');

      if (tts.mode === 'browser') {
        if (!('speechSynthesis' in window)) {
          U.toast('当前浏览器不支持语音合成', 'error');
          this.resetTts();
          return;
        }
        const u = new SpeechSynthesisUtterance(plain);
        u.lang = 'zh-CN';
        u.rate = tts.rate || 1;
        if (tts.browserVoice) {
          const v = speechSynthesis.getVoices().find(function (x) { return x.name === tts.browserVoice; });
          if (v) u.voice = v;
        }
        u.onend = () => { if (this._tts && this._tts.utter === u) this.resetTts(); };
        u.onerror = () => { if (this._tts && this._tts.utter === u) this.resetTts(); };
        if (this._tts) { this._tts.utter = u; this._tts.kind = 'speech'; this._tts.status = 'playing'; }
        speechSynthesis.speak(u);
        if (btn) this.ttsLabel(btn, '暂停');
        return;
      }

      if (tts.mode === 'openai') {
        try {
          const p = App.config.provider(tts.openai.providerId) || App.config.resolveModel().provider;
          if (!p) throw new Error('未配置 TTS 供应商');
          const base = p.baseUrl.replace(/\/+$/, '');
          const r = await fetch(base + '/audio/speech', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + p.apiKey },
            body: JSON.stringify({ model: tts.openai.model, input: plain, voice: tts.openai.voice, response_format: 'mp3' }),
          });
          if (!r.ok) throw new Error('TTS 失败 HTTP ' + r.status);
          const blob = await r.blob();
          this.playUrl(URL.createObjectURL(blob), btn);
        } catch (e) {
          U.toast(e.message, 'error');
          this.resetTts();
        }
        return;
      }

      if (tts.mode === 'custom') {
        try {
          const fn = new Function('text', 'ctx', '"use strict";return (async()=>{' + (tts.customScript || '') + '})();');
          const result = await fn(plain, { config: App.config.data.tts, provider: App.config.provider(tts.openai.providerId) });
          if (typeof result === 'string') this.playUrl(result, btn);
          else if (result instanceof Blob) this.playUrl(URL.createObjectURL(result), btn);
          else this.resetTts();
        } catch (e) {
          U.toast('自定义语音脚本出错：' + e.message, 'error');
          this.resetTts();
        }
      }
    },

    playUrl(url, btn) {
      const audio = new Audio(url);
      this._ttsAudio = audio;
      if (this._tts) {
        this._tts.audio = audio;
        this._tts.kind = 'audio';
        this._tts.status = 'playing';
        if (btn) this._tts.btn = btn;
      }
      if (btn) this.ttsLabel(btn, '暂停');
      audio.onended = () => { if (this._tts && this._tts.audio === audio) this.resetTts(); };
      audio.onerror = () => {
        U.toast('音频播放失败', 'error');
        if (this._tts && this._tts.audio === audio) this.resetTts();
      };
      audio.play().catch((e) => { U.toast('播放失败：' + e.message, 'error'); this.resetTts(); });
    },

    stopSpeak() {
      try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (e) {}
      if (this._ttsAudio) {
        try { this._ttsAudio.pause(); this._ttsAudio.currentTime = 0; } catch (e) {}
        this._ttsAudio = null;
      }
      this.resetTts();
    },

    /* ================= 历史 ================= */
    historyDir() { return 'pages/' + U.today(); },

    async listHistory() {
      const dir = this.historyDir();
      let entries = [];
      try { entries = await App.store.list(dir); } catch (e) { return []; }
      return entries
        .filter((e) => e.type === 'file' && /\.md$/i.test(e.name) && !/-snaps\.md$/i.test(e.name))
        .sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
    },

    async toggleHistory(open) {
      const drawer = document.getElementById('historyDrawer');
      const show = open === undefined ? drawer.classList.contains('hidden') : open;
      drawer.classList.toggle('hidden', !show);
      if (show) await this.renderHistory();
    },

    async renderHistory() {
      const list = document.getElementById('historyList');
      list.innerHTML = '<div class="muted pad">读取中…</div>';
      const files = await this.listHistory();
      document.getElementById('historyFoot').textContent = '共 ' + files.length + ' 个对话 · 目录 ' + this.historyDir();
      list.innerHTML = '';
      if (!files.length) {
        list.innerHTML = '<div class="muted pad">今天还没有对话记录</div>';
        return;
      }
      files.forEach((f) => {
        const title = f.name.replace(/^[0-9-]+-/, '').replace(/\.md$/, '');
        const row = U.el('div', { class: 'history-row' + (this.chatFile === f.path ? ' active' : '') }, [
          U.el('div', { class: 'history-main' }, [
            U.el('div', { class: 'history-title', text: title || f.name }),
            U.el('div', { class: 'history-meta', text: fmtTime(f.mtime) + ' · ' + f.name }),
          ]),
          U.el('div', { class: 'history-actions' }, [
            U.el('button', { class: 'mini-btn', text: '打开', on: { click: (e) => { e.stopPropagation(); this.openChatFile(f.path); } } }),
            U.el('button', { class: 'mini-btn', text: '改名', on: { click: (e) => { e.stopPropagation(); this.renameChat(f); } } }),
            U.el('button', { class: 'mini-btn', text: '删除', on: { click: (e) => { e.stopPropagation(); this.deleteChat(f); } } }),
          ]),
        ]);
        row.addEventListener('dblclick', () => this.openChatFile(f.path));
        list.appendChild(row);
      });
    },

    buildChatPath(firstText) {
      const date = U.today();
      const slug = U.slug(firstText, 20);
      return 'pages/' + date + '/' + date + '-' + slug + '.md';
    },

    async newChat(silent) {
      await this.saveChatNow();
      this.stopSpeak();
      this.messages = [];
      this.chatFile = '';
      this.chatTitle = '';
      this.ctx = [];
      this.renderContext();
      this.renderAll();
      this.updateStrip();
      if (!silent) U.toast('已新建对话', 'info');
      else U.toast('已新建对话', 'info');
      this.renderHistory && this.toggleHistory(false);
    },

    /* 序列化：用户问题为一级标题 */
    serializeChat() {
      const parts = [];
      this.messages.forEach((m) => {
        if (m.role === 'user') {
          const head = '# ' + (m.display || m.content);
          const meta = '> ' + [m.model, m.ts].filter(Boolean).join(' · ') + (m.refLabels && m.refLabels.length ? ' · 引用：' + m.refLabels.join(' / ') : '');
          parts.push(head + '\n\n' + meta + '\n');
        } else {
          parts.push((m.content || '').trim() + '\n');
        }
      });
      return parts.join('\n');
    },

    parseChat(text) {
      const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
      const out = [];
      let cur = null;
      lines.forEach((line) => {
        const h = line.match(/^#\s+(.*)$/);
        if (h) {
          cur = { role: 'user', content: h[1].trim(), display: h[1].trim(), ts: '', model: '', refLabels: [], ans: [], metaDone: false };
          out.push(cur);
          return;
        }
        if (!cur) return;
        const q = line.match(/^>\s*(.*)$/);
        if (q && !cur.metaDone) {
          const meta = q[1];
          const bits = meta.split('·').map((s) => s.trim());
          cur.model = bits[0] || '';
          cur.ts = (bits[1] || '').replace('引用：', '').trim();
          const refIdx = meta.indexOf('引用：');
          if (refIdx >= 0) {
            cur.refLabels = meta.slice(refIdx + 3).split('/').map((s) => s.trim()).filter(Boolean);
          }
          cur.metaDone = true;
          return;
        }
        if (!cur.metaDone) {
          if (!line.trim()) return;   // 跳过元信息前的空行
          cur.metaDone = true;
        }
        cur.ans.push(line);
      });
      const messages = [];
      out.forEach((c) => {
        let ans = c.ans.join('\n').trim();
        ans = ans.replace(/\n*---\s*$/, '').trim();
        messages.push({ id: U.uid('m'), role: 'user', content: c.content, display: c.display, ts: c.ts, model: c.model, refLabels: c.refLabels });
        if (ans) messages.push({ id: U.uid('m'), role: 'assistant', content: ans, ts: c.ts, model: c.model });
      });
      return messages;
    },

    async openChatFile(path) {
      await this.saveChatNow();
      let text = null;
      try { text = await App.store.read(path); } catch (e) { U.toast(e.message, 'error'); return; }
      if (text == null) { U.toast('文件不存在', 'error'); return; }
      this.chatFile = path;
      this.chatTitle = U.basename(path).replace(/^[0-9]+-[0-9]+-/, '').replace(/\.md$/, '');
      this.messages = this.parseChat(text);
      this.renderAll();
      this.toggleHistory(false);
      U.toast('已加载对话：' + this.chatTitle, 'info');
    },

    async loadTodayChat() {
      const files = await this.listHistory();
      if (files.length) {
        await this.openChatFile(files[0].path);
      }
    },

    scheduleSave() {
      clearTimeout(this._saveTimer);
      this._saveTimer = setTimeout(() => this.saveChatNow(), 600);
    },

    async saveChatNow() {
      clearTimeout(this._saveTimer);
      this._saveTimer = null;
      if (!this.chatFile || !this.messages.length) return;
      try {
        const dir = this.historyDir();
        await App.store.mkdir(dir).catch(() => {});
        await App.store.write(this.chatFile, this.serializeChat());
      } catch (e) {
        console.warn('[ai] 保存对话失败', e);
      }
    },

    flush() {
      if (!this.chatFile || !this.messages.length) return;
      const content = this.serializeChat();
      if (App.store.beaconWrite(this.chatFile, content)) return;
      try {
        localStorage.setItem('index.fs.' + this.chatFile, content);
        const dirty = App.store.dirtyList();
        if (!dirty.includes(this.chatFile)) { dirty.push(this.chatFile); localStorage.setItem('index.fs.dirty', JSON.stringify(dirty)); }
      } catch (e) { /* ignore */ }
    },

    async renameChat(file) {
      const oldTitle = file.name.replace(/^[0-9-]+-/, '').replace(/\.md$/, '');
      const input = window.prompt('新的对话名称（会同时修改文件名）', oldTitle);
      if (input === null) return;
      const newTitle = input.trim();
      if (!newTitle) return;
      const newName = U.today() + '-' + U.slug(newTitle, 20) + '.md';
      if (newName === file.name) return;
      const dir = this.historyDir();
      try {
        await App.store.move(file.path, dir + '/' + newName);
        if (this.chatFile === file.path) this.chatFile = dir + '/' + newName;
        U.toast('已重命名', 'success');
        this.renderHistory();
      } catch (e) { U.toast(e.message, 'error'); }
    },

    async deleteChat(file) {
      if (!window.confirm('删除对话「' + file.name + '」？此操作不可恢复。')) return;
      try {
        await App.store.remove(file.path);
        if (this.chatFile === file.path) {
          this.chatFile = '';
          this.messages = [];
          this.renderAll();
        }
        U.toast('已删除', 'info');
        this.renderHistory();
      } catch (e) { U.toast(e.message, 'error'); }
    },

    /* 划词结果保存到“当前页面所在日期”的 snaps.md，所有划词都追加到同一个文件 */
    snapDate() {
      const cur = (App.center && App.center.current && App.center.current.path) || '';
      const m = String(cur).match(/(\d{4}-\d{2}-\d{2})/);
      return m ? m[1] : U.today();
    },

    async saveSnap(selected, promptText, answer) {
      const date = this.snapDate();
      const dir = 'pages/' + date;
      const path = dir + '/' + date + '-snaps.md';
      let existing = '';
      try { existing = (await App.store.read(path)) || ''; } catch (e) { existing = ''; }
      if (!existing) existing = '# 划词速记 · ' + date + '\n';
      const block = [
        '',
        '# ' + String(selected).replace(/\s+/g, ' ').trim(),
        '',
        '> ' + String(promptText).replace(/\n/g, ' ').trim(),
        '',
        String(answer).trim(),
        '',
      ].join('\n');
      try {
        try { await App.store.mkdir(dir); } catch (e) { /* 已存在或无此能力 */ }
        await App.store.write(path, existing.replace(/\s+$/, '') + '\n' + block);
        this._selSavePath = path;
        return path;
      } catch (e) {
        console.warn('[ai] snaps 保存失败', e);
        return null;
      }
    },

    /* ================= 对外接口（给中间页面 / 其他脚本调用） ================= */
    /**
     * 一次性问答，返回完整字符串。
     * @param {string} prompt 用户内容
     * @param {{system?:string, model?:string, onDelta?:function}} opts
     */
    async ask(prompt, opts) {
      opts = opts || {};
      const picked = App.config.resolveModel(opts.model);
      const provider = picked.provider;
      const model = picked.model;
      if (!provider) throw new Error('还没有可用的模型，请先在设置 → AI 里配置供应商');
      if (!provider.apiKey) throw new Error('这个供应商还没有 API Key（设置 → AI，只存浏览器本地）');

      const messages = [];
      const sys = opts.system !== undefined ? opts.system : App.config.data.ai.systemPrompt;
      if (sys) messages.push({ role: 'system', content: sys });
      messages.push({ role: 'user', content: String(prompt || '') });

      let text = '';
      await callModel({
        provider: provider,
        model: model,
        messages: messages,
        onDelta: (d) => {
          text += d;
          if (typeof opts.onDelta === 'function') opts.onDelta(d, text);
        },
      });
      return text;
    },

    /* 朗读控制：pauseSpeak / resumeSpeak 给页面上的自定义按钮用 */
    pauseSpeak() {
      const cur = this._tts;
      if (!cur) return false;
      if (cur.kind === 'speech') { try { speechSynthesis.pause(); } catch (e) { /* ignore */ } }
      else if (cur.audio) { try { cur.audio.pause(); } catch (e) { /* ignore */ } }
      cur.status = 'paused';
      return true;
    },

    resumeSpeak() {
      const cur = this._tts;
      if (!cur) return false;
      if (cur.kind === 'speech') { try { speechSynthesis.resume(); } catch (e) { /* ignore */ } }
      else if (cur.audio) { try { cur.audio.play().catch(function () {}); } catch (e) { /* ignore */ } }
      cur.status = 'playing';
      return true;
    },

    speaking() {
      return !!(this._tts && this._tts.status === 'playing');
    },
  };

  /* =====================================================================
     模型调用：三种 API 形态
     ===================================================================== */
  async function callModel(opts) {
    const { provider, model, messages, onDelta, signal } = opts;
    const aiCfg = App.config.data.ai;
    const stream = aiCfg.stream !== false;
    const base = (provider.baseUrl || '').replace(/\/+$/, '');
    const headers = { 'Content-Type': 'application/json' };
    const type = provider.type || 'openai-completions';
    let url = '', body = {};

    if (provider.customHeaders && Object.keys(provider.customHeaders).length) {
      Object.assign(headers, provider.customHeaders);
    }

    if (type === 'openai-completions') {
      headers.Authorization = 'Bearer ' + provider.apiKey;
      url = base + '/chat/completions';
      const msgs = [];
      if (aiCfg.systemPrompt) msgs.push({ role: 'system', content: aiCfg.systemPrompt });
      messages.forEach((m) => msgs.push({ role: m.role, content: m.content }));
      body = {
        model: model, messages: msgs, stream: stream,
        temperature: aiCfg.temperature, max_tokens: aiCfg.maxTokens,
      };
    } else if (type === 'openai-responses') {
      headers.Authorization = 'Bearer ' + provider.apiKey;
      url = base + '/responses';
      body = {
        model: model,
        input: messages.map((m) => ({ role: m.role, content: m.content })),
        stream: stream,
        max_output_tokens: aiCfg.maxTokens,
      };
      if (aiCfg.systemPrompt) body.instructions = aiCfg.systemPrompt;
    } else if (type === 'claude-messages') {
      headers['x-api-key'] = provider.apiKey;
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
      url = base + '/messages';
      // Claude 要求 user/assistant 交替，且首条为 user
      const conv = [];
      messages.forEach((m) => {
        if (m.role !== 'user' && m.role !== 'assistant') return;
        if (conv.length && conv[conv.length - 1].role === m.role) {
          conv[conv.length - 1].content += '\n\n' + m.content;
        } else {
          conv.push({ role: m.role, content: m.content });
        }
      });
      while (conv.length && conv[0].role !== 'user') conv.shift();
      body = {
        model: model, max_tokens: aiCfg.maxTokens, messages: conv, stream: stream,
        temperature: aiCfg.temperature,
      };
      if (aiCfg.systemPrompt) body.system = aiCfg.systemPrompt;
    } else {
      throw new Error('不支持的 API 类型：' + type);
    }

    const resp = await fetch(url, {
      method: 'POST', headers: headers, body: JSON.stringify(body), signal: signal,
    });

    if (!resp.ok) {
      let detail = '';
      try { detail = (await resp.text()).slice(0, 400); } catch (e) {}
      if (resp.status === 401 || resp.status === 403) {
        throw new Error('API Key 无效或没填。点右上角 ⚙ →「AI」补一个 Key（只存在这台浏览器里，不会写进 config.json）。');
      }
      throw new Error('请求失败 HTTP ' + resp.status + (detail ? '：' + detail : ''));
    }

    if (!stream) {
      const data = await resp.json();
      const text = extractText(type, data);
      if (text && onDelta) onDelta(text);
      return text;
    }

    await readSSE(resp, (obj) => {
      const delta = extractDelta(type, obj);
      if (delta && onDelta) onDelta(delta);
    });
  }

  function extractText(type, data) {
    if (type === 'openai-completions') {
      return (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
    }
    if (type === 'openai-responses') {
      if (data.output_text) return data.output_text;
      if (Array.isArray(data.output)) {
        return data.output.filter((o) => o.type === 'message').map((o) =>
          (o.content || []).filter((c) => c.type === 'output_text').map((c) => c.text).join('')).join('');
      }
      return '';
    }
    if (type === 'claude-messages') {
      return (data.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
    }
    return '';
  }

  function extractDelta(type, obj) {
    if (type === 'openai-completions') {
      const c = obj.choices && obj.choices[0];
      if (!c) return '';
      return (c.delta && c.delta.content) || '';
    }
    if (type === 'openai-responses') {
      if (obj.type === 'response.output_text.delta') return obj.delta || '';
      if (obj.type === 'response.output_item.done') return '';
      return '';
    }
    if (type === 'claude-messages') {
      if (obj.type === 'content_block_delta' && obj.delta) {
        if (obj.delta.type === 'text_delta') return obj.delta.text || '';
      }
      return '';
    }
    return '';
  }

  async function readSSE(resp, onEvent) {
    if (!resp.body || !resp.body.getReader) {
      const txt = await resp.text();
      txt.split(/\n\n/).forEach((chunk) => {
        const data = chunk.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
        if (data && data !== '[DONE]') { try { onEvent(JSON.parse(data)); } catch (e) {} }
      });
      return;
    }
    const reader = resp.body.getReader();
    const dec = new TextDecoder('utf-8');
    let buf = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      buf = buf.replace(/\r\n/g, '\n');
      let idx;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        handleChunk(chunk);
      }
    }
    if (buf.trim()) handleChunk(buf);

    function handleChunk(chunk) {
      const dataLines = chunk.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart());
      if (!dataLines.length) return;
      const raw = dataLines.join('\n');
      if (raw === '[DONE]') return;
      try {
        const obj = JSON.parse(raw);
        onEvent(obj);
      } catch (e) { /* 忽略注释行 */ }
    }
  }

  function fmtTime(t) {
    if (!t) return '';
    const d = new Date(t);
    if (isNaN(d.getTime())) return '';
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    if (sameDay) return U.pad(d.getHours()) + ':' + U.pad(d.getMinutes());
    return U.pad(d.getMonth() + 1) + '-' + U.pad(d.getDate()) + ' ' + U.pad(d.getHours()) + ':' + U.pad(d.getMinutes());
  }

  App.ai = ai;
  App.ai.callModel = callModel;

  /* =============================================================
     window.Index —— 给中间页面（pages/*.html）用的统一入口
     页面在 iframe 里，同源，直接 window.Index / parent.Index 就能调
     ============================================================= */
  window.Index = {
    ask(prompt, opts) { return ai.ask(prompt, opts); },
    speak(text, btn) { return ai.speak(text, btn); },
    pauseSpeak() { return ai.pauseSpeak(); },
    resumeSpeak() { return ai.resumeSpeak(); },
    stopSpeak() { return ai.stopSpeak(); },
    speaking() { return ai.speaking(); },
    model() {
      const p = App.config.resolveModel();
      return p.provider ? (p.provider.id + '::' + p.model) : null;
    },
    toast(msg, type, ms) { App.util.toast(msg, type, ms); },
    render(md) { return App.md.render(md); },
    version: 1,
  };
})();
