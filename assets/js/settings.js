/* settings.js —— 统一设置面板 + 页面目录树 */
(function () {
  'use strict';
  const App = (window.App = window.App || {});
  const U = App.util;
  const esc = (s) => U.escapeHtml(s == null ? '' : String(s));

  const TABS = [
    { id: 'page', name: '页面' },
    { id: 'display', name: '显示' },
    { id: 'ai', name: 'AI' },
    { id: 'prompt', name: '提示词' },
    { id: 'tts', name: '语音' },
    { id: 'pomodoro', name: '番茄钟' },
    { id: 'data', name: '数据与样式' },
  ];

  const settings = {
    draft: null,
    tab: 'page',

    init() {
      document.getElementById('modalClose').addEventListener('click', () => this.close());
      document.getElementById('modalMask').addEventListener('mousedown', (ev) => {
        if (ev.target.id === 'modalMask') this.close();
      });
      document.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') this.close();
      });

      // 表单双向绑定
      const body = document.getElementById('modalBody');
      const onChange = (ev) => {
        const t = ev.target;
        if (!t.dataset || !t.dataset.path) return;
        let val;
        if (t.type === 'checkbox') val = t.checked;
        else if (t.type === 'number') val = Number(t.value);
        else val = t.value;
        setPath(this.draft, t.dataset.path, val);
      };
      body.addEventListener('input', onChange);
      body.addEventListener('change', onChange);

      // 点击动作
      body.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-action]');
        if (!btn) return;
        const action = btn.dataset.action;
        const idx = btn.dataset.idx != null ? Number(btn.dataset.idx) : null;
        if (action === 'search-models') this.searchModels(idx);
        if (action === 'add-provider') {
          this.draft.ai.providers.push({
            id: U.uid('prov'), name: '新供应商', type: 'openai-completions',
            baseUrl: 'https://api.openai.com/v1', apiKey: '', models: [],
          });
          this.renderAiTab();
        }
        if (action === 'del-provider') {
          if (this.draft.ai.providers.length <= 1) { U.toast('至少保留一个供应商', 'info'); return; }
          if (!window.confirm('删除供应商「' + this.draft.ai.providers[idx].name + '」？')) return;
          this.draft.ai.providers.splice(idx, 1);
          this.renderAiTab();
        }
        if (action === 'add-prompt') {
          this.draft.prompts.push({ id: U.uid('p'), name: '新提示词', prompt: '' });
          this.renderPromptTab();
        }
        if (action === 'del-prompt') {
          this.draft.prompts.splice(idx, 1);
          this.renderPromptTab();
        }
        if (action === 'add-engine') {
          if (!this.draft.search) this.draft.search = { engine: 'bing', openIn: 'panel', engines: [] };
          if (!this.draft.search.engines) this.draft.search.engines = [];
          this.draft.search.engines.push({ id: U.uid('eng'), name: '新引擎', url: 'https://example.com/search?q={q}' });
          this.renderPromptTab();
        }
        if (action === 'del-engine') {
          const arr = (this.draft.search && this.draft.search.engines) || [];
          if (arr.length <= 1) { U.toast('至少保留一个搜索引擎', 'info'); return; }
          arr.splice(idx, 1);
          this.renderPromptTab();
        }
        if (action === 'add-menu') {
          this.draft.selectionMenu.push({ id: U.uid('s'), label: '新动作', prompt: '' });
          this.renderPromptTab();
        }
        if (action === 'del-menu') {
          this.draft.selectionMenu.splice(idx, 1);
          this.renderPromptTab();
        }
        if (action === 'test-pattern') this.testPattern();
        if (action === 'open-default') this.openDefault();
        if (action === 'test-github') this.testGithub();
        if (action === 'pick-dir') this.pickDir();
        if (action === 'reauth-dir') this.reauthDir();
        if (action === 'forget-dir') this.forgetDir();
        if (action === 'flush-dir') this.flushDir();
        if (action === 'scrub-config') this.scrubConfig();
        if (action === 'export-dirty') App.store.exportDirty();
        if (action === 'write-config') this.scrubConfig();
        if (action === 'view-theme') window.open('./assets/css/theme-example.css', '_blank');
        if (action === 'open-css-help') {
          alert('主题变量（写在 assets/css/theme-example.css 里改这里就够了）：\n' +
            '--accent 主题色 / --accent-weak 浅色底\n--bg 页面背景 / --panel 面板底色 / --panel-2 次级面板\n' +
            '--text 正文 / --muted 次要文字 / --line 分隔线\n--radius 圆角 / --shadow 阴影\n' +
            '番茄钟：--pomo-bg / --pomo-focus / --pomo-break');
        }
        if (action === 'clear-cache') {
          if (!window.confirm('清空浏览器里的配置、笔记缓存与未落盘文件？磁盘文件不受影响。')) return;
          Object.keys(localStorage).filter((k) => k.startsWith('index.')).forEach((k) => localStorage.removeItem(k));
          U.toast('已清空本地缓存，刷新后生效', 'info');
        }
        if (action === 'open-chat-dir') {
          const dir = 'pages/' + U.today();
          alert('对话目录：./' + dir + '\n\n里面的 .md 文件就是对话记录，可直接用编辑器打开或删除。');
        }
      });
    },

    open(tab) {
      this.draft = U.clone(App.config.data);
      this.tab = tab || 'page';
      document.getElementById('modalTitle').textContent = '设置';
      document.getElementById('modalMask').classList.remove('hidden');
      this.renderTabs();
      this.renderTab();
      this.renderFoot();
    },

    close() {
      document.getElementById('modalMask').classList.add('hidden');
      this.draft = null;
    },

    renderTabs() {
      const body = document.getElementById('modalBody');
      const tabsEl = U.el('div', { class: 'settings-tabs' });
      TABS.forEach((t) => {
        const b = U.el('button', { class: 'tab' + (t.id === this.tab ? ' active' : ''), text: t.name });
        b.addEventListener('click', () => {
          this.tab = t.id;
          this.renderTabs();
          this.renderTab();
          this.renderFoot();
        });
        tabsEl.appendChild(b);
      });
      body.innerHTML = '';
      body.appendChild(tabsEl);
      body.appendChild(U.el('div', { class: 'settings-panel', id: 'settingsPanel' }));
    },

    renderTab() {
      const panel = document.getElementById('settingsPanel');
      panel.innerHTML = '';
      if (this.tab === 'page') return this.renderPageTab(panel);
      if (this.tab === 'display') return this.renderDisplayTab(panel);
      if (this.tab === 'ai') return this.renderAiTab(panel);
      if (this.tab === 'prompt') return this.renderPromptTab(panel);
      if (this.tab === 'tts') return this.renderTtsTab(panel);
      if (this.tab === 'pomodoro') return this.renderPomodoroTab(panel);
      return this.renderDataTab(panel);
    },

    renderFoot() {
      const foot = document.getElementById('modalFoot');
      foot.innerHTML = '';
      if (this.tab === 'page') {
        const reload = U.el('button', { class: 'btn ghost', text: '重新加载当前页' });
        reload.addEventListener('click', () => { App.center.reload(); this.close(); });
        foot.appendChild(reload);
      }
      const spacer = U.el('div', { class: 'grow' });
      foot.appendChild(spacer);
      const cancel = U.el('button', { class: 'btn ghost', text: '取消' });
      cancel.addEventListener('click', () => this.close());
      const save = U.el('button', { class: 'btn primary', text: '保存设置' });
      save.addEventListener('click', () => this.save());
      foot.appendChild(cancel);
      foot.appendChild(save);
    },

    /* ================= 页面 ================= */
    async renderPageTab(panel) {
      const ui = this.draft.ui;
      if (!this.draft.source) this.draft.source = { github: {} };
      if (!this.draft.source.github) this.draft.source.github = {};
      const gh = this.draft.source.github;

      panel.appendChild(U.el('h4', { class: 'section-title', text: '默认打开的页面' }));
      panel.insertAdjacentHTML('beforeend',
        this.row('怎么定这一页',
          this.select('ui.defaultPageMode', [['pattern', '按规则自动匹配'], ['file', '固定打开一个文件']], ui.defaultPageMode || 'pattern'),
          '按规则：每天自动打开当天那一页；固定：每次都开同一个文件，适合常驻索引页') +
        this.row('规则（正则 + 占位符）',
          '<input type="text" class="text-input" id="defaultPatternInput" data-path="ui.defaultPagePattern" value="' + esc(ui.defaultPagePattern || '{today}\\.html$') + '" placeholder="{today}\\.html$">',
          '占位符：{today} 今天（2026-12-01）、{today2} 20261201、{time} 现在（14:35）、{time2} 1435；其余照正则写，不写 ^ 和 $ 就是「包含」匹配，想匹配字面的点请写 \\.') +
        this.row('固定文件',
          '<input type="text" class="text-input" id="defaultFileInput" data-path="ui.defaultPageFile" list="pagesFileOptions" value="' + esc(ui.defaultPageFile || '') + '" placeholder="pages/2026-12-01.html">' +
          '<datalist id="pagesFileOptions"></datalist>',
          '留空则退回上面的规则；也可以在下面 pages 目录里点「设为默认」') +
        '<div class="row-inline"><button class="btn tiny" data-action="test-pattern">试一次</button>' +
        '<button class="btn tiny" data-action="open-default">现在就用它打开</button></div>' +
        '<div class="muted small pad-top" id="patternTestOut" style="margin:-6px 0 10px">正在预览…</div>'
      );

      panel.appendChild(U.el('h4', { class: 'section-title', text: 'pages 数据来源（静态部署时读取原仓库）' }));
      panel.insertAdjacentHTML('beforeend',
        this.row('仓库 owner', '<input type="text" data-path="source.github.owner" value="' + esc(gh.owner || '') + '" placeholder="例如 zhangsan">') +
        this.row('仓库名 repo', '<input type="text" data-path="source.github.repo" value="' + esc(gh.repo || '') + '" placeholder="例如 index-notes">') +
        this.row('分支 branch', '<input type="text" data-path="source.github.branch" value="' + esc(gh.branch || 'main') + '" placeholder="main">') +
        this.row('pages 路径', '<input type="text" data-path="source.github.path" value="' + esc(gh.path || 'pages') + '" placeholder="pages">') +
        this.row('只读 Token（可选）',
          '<input type="password" data-path="source.github.token" value="' + esc(gh.token || '') + '" placeholder="私有仓库才需要">',
          'Token 只保存在本机浏览器，不会写进 config.json') +
        '<div class="row-inline"><button class="btn tiny" data-action="test-github">测试读取 pages</button>' +
        '<span class="muted small" id="ghTestOut"></span></div>'
      );

      panel.appendChild(U.el('h4', { class: 'section-title', text: 'pages 目录（双击 / 单击可切换）' }));

      const tree = U.el('div', { class: 'tree' });
      panel.appendChild(tree);
      tree.innerHTML = '<div class="muted pad">读取目录…</div>';

      const urlRow = U.el('div', { class: 'url-row' });
      const urlInput = U.el('input', { type: 'url', placeholder: '输入 URL，例如 https://example.com', class: 'text-input' });
      const openBtn = U.el('button', { class: 'btn', text: '在中间打开' });
      openBtn.addEventListener('click', () => {
        const v = urlInput.value.trim();
        if (!v) return;
        App.center.openUrl(v);
        this.close();
      });
      urlInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') openBtn.click(); });
      urlRow.appendChild(urlInput);
      urlRow.appendChild(openBtn);
      panel.appendChild(U.el('h4', { class: 'section-title', text: '直接打开网址' }));
      panel.appendChild(urlRow);

      const rootTree = await App.center.buildTree('pages', 3);
      tree.innerHTML = '';
      tree.appendChild(this.renderTree(rootTree, true));
      tree.appendChild(U.el('div', { class: 'tree-hint muted', text: '只列出 html / md / json 文件；深层目录请到文件管理器查看。' }));

      // 固定文件的下拉候选
      const dl = document.getElementById('pagesFileOptions');
      if (dl) {
        const pages = await App.center.listPages();
        dl.innerHTML = pages
          .filter((e) => e.type === 'file' && /\.html?$/i.test(e.name))
          .map((e) => '<option value="' + esc('pages/' + e.name) + '"></option>')
          .join('');
      }
      this.bindDefaultPreview();
    },

    /* 默认页预览：输入停下来再读目录，避免每个按键都打一次接口 */
    bindDefaultPreview() {
      const out = document.getElementById('patternTestOut');
      const pin = document.getElementById('defaultPatternInput');
      const fin = document.getElementById('defaultFileInput');
      const modeSel = document.querySelector('#settingsPanel [data-path="ui.defaultPageMode"]');
      if (!out) return;

      const read = () => ({
        mode: modeSel ? modeSel.value : (this.draft.ui.defaultPageMode || 'pattern'),
        pattern: pin ? pin.value : (this.draft.ui.defaultPagePattern || ''),
        file: fin ? fin.value : (this.draft.ui.defaultPageFile || ''),
      });

      const run = async () => {
        const o = read();
        if (o.mode === 'file' && !String(o.file).trim()) {
          out.textContent = '还没填固定文件，会退回规则匹配';
          return;
        }
        out.textContent = '读取目录…';
        const r = await App.center.previewDefault(o);
        if (!r.reOk) {
          out.textContent = '规则无法编译成正则，请检查括号与转义';
          return;
        }
        if (r.mode === 'file') {
          out.textContent = r.hit ? ('固定文件 → ' + r.hit) : '找不到这个文件，会退回规则匹配';
          return;
        }
        out.textContent = '今天展开为「' + r.expanded + '」，命中 ' + r.matched + ' / ' + r.total + ' 个页面' +
          (r.hit ? '，会打开 ' + r.hit : '，没有命中就回退到今日页面');
      };

      const deb = U.debounce(run, 320);
      [pin, fin, modeSel].forEach((el) => {
        if (!el) return;
        el.addEventListener('input', deb);
        el.addEventListener('change', deb);
      });
      run();
    },

    /* 不保存也先看一眼效果 */
    async openDefault() {
      const modeSel = document.querySelector('#settingsPanel [data-path="ui.defaultPageMode"]');
      const pin = document.getElementById('defaultPatternInput');
      const fin = document.getElementById('defaultFileInput');
      const o = {
        mode: modeSel ? modeSel.value : 'pattern',
        pattern: pin ? pin.value : '',
        file: fin ? fin.value : '',
      };
      const r = await App.center.previewDefault(o);
      if (!r.hit) { U.toast('这个设置现在没有命中任何页面', 'error'); return; }
      App.center.openPage(r.hit);
      this.close();
    },

    async testPattern() {
      const out = document.getElementById('patternTestOut');
      const modeSel = document.querySelector('#settingsPanel [data-path="ui.defaultPageMode"]');
      const pin = document.getElementById('defaultPatternInput');
      const fin = document.getElementById('defaultFileInput');
      const o = {
        mode: modeSel ? modeSel.value : 'pattern',
        pattern: pin ? pin.value : '',
        file: fin ? fin.value : '',
      };
      const r = await App.center.previewDefault(o);
      if (!r.reOk) { if (out) out.textContent = '规则无法编译成正则'; U.toast('规则写错了', 'error'); return; }
      const ok = !!r.hit;
      if (out) {
        out.textContent = ok
          ? ('命中 → ' + r.hit + '（今天展开为「' + r.expanded + '」）')
          : ('没有命中：展开为「' + r.expanded + '」，共 ' + r.total + ' 个页面，会回退到今日页面');
      }
      U.toast(ok ? '会打开 ' + r.hit : '没有命中', ok ? 'success' : 'info');
    },

    async testGithub() {
      const out = document.getElementById('ghTestOut');
      const g = this.draft.source && this.draft.source.github;
      if (!g || !g.owner || !g.repo) { U.toast('先填 owner 和 repo', 'error'); return; }
      if (out) out.textContent = '读取中…';
      const keep = App.config.data.source;
      App.config.data.source = this.draft.source;
      try {
        const list = await App.store._githubList(g.path || 'pages');
        const n = (list || []).length;
        if (out) out.textContent = n ? ('读取成功，' + n + ' 个条目') : '目录为空或路径不存在（404）';
        U.toast(n ? 'GitHub 读取成功' : '没读到内容', n ? 'success' : 'info');
      } catch (e) {
        if (out) out.textContent = e.message;
        U.toast(e.message, 'error');
      } finally {
        App.config.data.source = keep;
      }
    },

    async pickDir() {
      try {
        const name = await App.store.pickDir();
        U.toast('已连接本地文件夹：' + name, 'success');
        this.renderTab();
        App.center.listPages(true);
      } catch (e) {
        if (e && e.name === 'AbortError') return;
        U.toast(e.message, 'error');
      }
    },

    async reauthDir() {
      try {
        await App.store.reauthorize();
        U.toast('授权已恢复', 'success');
        this.renderTab();
      } catch (e) { U.toast(e.message, 'error'); }
    },

    async forgetDir() {
      if (!window.confirm('断开本地文件夹？浏览器里的缓存文件会保留，可再用「导出未落盘文件」取回。')) return;
      await App.store.forgetDir();
      U.toast('已断开本地文件夹', 'info');
      this.renderTab();
      App.center.listPages(true);
    },

    async flushDir() {
      try {
        const n = await App.store.flushToDir();
        U.toast('已写入 ' + n + ' 个文件', 'success');
        App.center.listPages(true);
      } catch (e) { U.toast(e.message, 'error'); }
    },

    async scrubConfig() {
      try {
        await App.config.writeToFile();
        U.toast('config.json 已重写，其中的密钥字段已清空', 'success');
      } catch (e) { U.toast(e.message, 'error'); }
    },

    renderTree(node, isRoot) {
      const wrap = U.el('div', { class: 'tree-node' });
      const row = U.el('div', { class: 'tree-row ' + (node.type === 'dir' ? 'dir' : 'file') }, [
        U.el('span', { class: 'tree-ico', text: node.type === 'dir' ? (isRoot ? '▾' : '▸') : '·' }),
        U.el('span', { class: 'tree-name', text: node.name || node.path }),
      ]);
      wrap.appendChild(row);
      const kids = U.el('div', { class: 'tree-kids' + (isRoot ? '' : ' collapsed') });
      wrap.appendChild(kids);

      let loaded = false;
      const fill = () => {
        if (loaded) return;
        loaded = true;
        (node.children || []).forEach((c) => kids.appendChild(this.renderTree(c, false)));
        if (!node.children || !node.children.length) {
          kids.appendChild(U.el('div', { class: 'tree-empty muted', text: '（空目录）' }));
        }
      };
      if (isRoot) fill();

      if (node.type === 'dir') {
        row.addEventListener('click', () => {
          fill();
          kids.classList.toggle('collapsed');
          const ico = row.querySelector('.tree-ico');
          if (ico) ico.textContent = kids.classList.contains('collapsed') ? '▸' : '▾';
        });
      } else {
        row.addEventListener('click', async () => {
          if (/\.md$/i.test(node.name)) { this.previewMarkdown(node.path); return; }
          if (/\.html?$/i.test(node.name)) {
            App.center.openPage(node.path);
            this.close();
          }
        });
      }
      return wrap;
    },

    async previewMarkdown(path) {
      let text = '';
      try { text = (await App.store.read(path)) || ''; } catch (e) { U.toast(e.message, 'error'); return; }
      document.getElementById('modalMask').classList.remove('hidden');
      this.tab = 'page';
      this.draft = this.draft || U.clone(App.config.data);
      this.renderTabs();
      const panel = document.getElementById('settingsPanel');
      panel.innerHTML = '';
      panel.appendChild(U.el('h4', { class: 'section-title', text: path }));
      const box = U.el('div', { class: 'md-body preview-box', html: App.md.render(text) });
      panel.appendChild(box);
      this.renderFoot();
      document.getElementById('modalTitle').textContent = 'Markdown 预览';
    },

    /* ================= 显示 ================= */
    renderDisplayTab(panel) {
      const ui = this.draft.ui;
      const pomo = this.draft.pomodoro || {};
      panel.innerHTML = [
        this.row('目录显示层级', '<input type="number" min="1" max="6" data-path="ui.tocDepth" value="' + ui.tocDepth + '">', '目录区域最多显示到 H 几'),
        this.row('显示悬浮计时器', this.check('pomodoro.visible', pomo.visible !== false), '也可以在左侧栏顶部点时钟按钮随时切换'),
        this.row('中间页面划词 AI', this.check('ui.selectionAI', ui.selectionAI), '选中文字后弹出快捷菜单'),
        this.row('左侧栏默认打开', this.check('ui.leftOpen', ui.leftOpen)),
        this.row('右侧 AI 栏默认打开', this.check('ui.rightOpen', ui.rightOpen)),
        this.row('左侧栏宽度', '<input type="number" min="220" max="600" step="10" data-path="ui.leftWidth" value="' + ui.leftWidth + '">'),
        this.row('右侧栏宽度', '<input type="number" min="280" max="720" step="10" data-path="ui.rightWidth" value="' + ui.rightWidth + '">'),
        this.row('主题', this.select('ui.theme', [['light', '浅色'], ['dark', '深色'], ['auto', '跟随系统']], ui.theme)),
        this.row('主题色', '<input type="color" data-path="ui.accent" value="' + esc(ui.accent) + '">'),
        this.section('自定义 CSS（即时生效，写入 localStorage；保存时可选择同步到 config.json 的 ui.customCss）'),
        '<textarea class="code-input" rows="10" data-path="ui.customCss" placeholder="/* 例如：.pomo-time{font-weight:700} */">' + esc(ui.customCss) + '</textarea>',
      ].join('');
    },

    /* ================= AI ================= */
    renderAiTab(panel) {
      panel = panel || document.getElementById('settingsPanel');
      const ai = this.draft.ai;
      const typeOptions = [
        ['openai-completions', 'OpenAI Chat Completions'],
        ['openai-responses', 'OpenAI Responses'],
        ['claude-messages', 'Claude Messages'],
      ];
      let html = [];
      html.push(this.section('通用'));
      html.push(this.row('默认模型', this.modelSelectHtml('ai.defaultModel', ai.defaultModel)));
      html.push(this.row('系统提示词', '<textarea class="code-input small" rows="3" data-path="ai.systemPrompt">' + esc(ai.systemPrompt) + '</textarea>'));
      html.push(this.row('流式输出', this.check('ai.stream', ai.stream), '关闭后使用一次性返回'));
      html.push(this.row('温度 temperature', '<input type="number" step="0.1" min="0" max="2" data-path="ai.temperature" value="' + ai.temperature + '">'));
      html.push(this.row('最大 tokens', '<input type="number" min="128" max="32000" step="128" data-path="ai.maxTokens" value="' + ai.maxTokens + '">'));

      html.push(this.section('API 供应商'));
      html.push('<div class="info-box"><p class="small">API Key 只保存在这台电脑的浏览器本地存储里，<b>不会写进 config.json</b>；换设备或换浏览器需要重新填一次。</p>' +
        (App.config.fileHadSecrets ? '<p class="small">检测到 <code>config.json</code> 里还留着明文密钥，建议点下面按钮清掉。</p>' : '') +
        '<div class="row-inline"><button class="btn tiny" data-action="scrub-config">清除 config.json 里的密钥</button></div></div>');
      ai.providers.forEach((p, idx) => {
        html.push('<div class="provider-card">');
        html.push('<div class="provider-head"><b>' + esc(p.name || ('供应商 ' + (idx + 1))) + '</b>' +
          '<span class="provider-type">' + esc(p.type) + '</span>' +
          '<button class="mini-btn" data-action="del-provider" data-idx="' + idx + '">删除</button></div>');
        html.push('<div class="grid-2">');
        html.push(this.row('名称', '<input type="text" data-path="ai.providers.' + idx + '.name" value="' + esc(p.name) + '">'));
        html.push(this.row('API 类型', this.select('ai.providers.' + idx + '.type', typeOptions, p.type)));
        html.push(this.row('Base URL', '<input type="text" data-path="ai.providers.' + idx + '.baseUrl" value="' + esc(p.baseUrl) + '" placeholder="https://api.openai.com/v1">'));
        html.push(this.row('API Key', '<input type="password" data-path="ai.providers.' + idx + '.apiKey" value="' + esc(p.apiKey) + '" placeholder="sk-...">'));
        html.push('</div>');
        html.push(this.row('模型列表（每行一个）',
          '<textarea class="code-input small" rows="3" data-path="ai.providers.' + idx + '.modelsRaw">' + esc((p.models || []).join('\n')) + '</textarea>'));
        html.push('<div class="row-inline"><button class="btn tiny" data-action="search-models" data-idx="' + idx + '">自动搜索模型</button>' +
          '<span class="muted small" id="model-search-' + idx + '">请求 /models 接口后自动填充</span></div>');
        html.push('</div>');
      });
      html.push('<button class="btn dashed" data-action="add-provider">＋ 添加供应商</button>');
      panel.innerHTML = html.join('');
      // modelsRaw 需要特殊处理（换行 → 数组），在输入时同步
      panel.querySelectorAll('textarea[data-path$=".modelsRaw"]').forEach((ta) => {
        ta.addEventListener('input', () => {
          const m = ta.dataset.path.match(/providers\.(\d+)\.modelsRaw/);
          if (!m) return;
          const provider = this.draft.ai.providers[Number(m[1])];
          provider.models = ta.value.split('\n').map((s) => s.trim()).filter(Boolean);
        });
      });
    },

    async searchModels(idx) {
      const p = this.draft.ai.providers[idx];
      const statusEl = document.getElementById('model-search-' + idx);
      if (!p) return;
      if (!p.apiKey) { U.toast('请先填写 API Key', 'error'); return; }
      if (statusEl) statusEl.textContent = '请求中…';
      try {
        const base = (p.baseUrl || '').replace(/\/+$/, '');
        const headers = { 'Content-Type': 'application/json' };
        if (p.type === 'claude-messages') {
          headers['x-api-key'] = p.apiKey;
          headers['anthropic-version'] = '2023-06-01';
          headers['anthropic-dangerous-direct-browser-access'] = 'true';
        } else {
          headers.Authorization = 'Bearer ' + p.apiKey;
        }
        const r = await fetch(base + '/models', { headers: headers });
        if (!r.ok) throw new Error('HTTP ' + r.status + '（部分供应商不提供 /models 接口，请手动填写）');
        const j = await r.json();
        const list = (j.data || j.models || []).map((m) => m.id || m.name || m.model).filter(Boolean);
        if (!list.length) throw new Error('没有返回模型列表');
        p.models = list;
        const ta = document.querySelector('textarea[data-path="ai.providers.' + idx + '.modelsRaw"]');
        if (ta) ta.value = list.join('\n');
        if (statusEl) statusEl.textContent = '已获取 ' + list.length + ' 个模型';
        U.toast('已获取 ' + list.length + ' 个模型', 'success');
      } catch (e) {
        if (statusEl) statusEl.textContent = e.message;
        U.toast(e.message, 'error');
      }
    },

    /* ================= 提示词 ================= */
    renderPromptTab(panel) {
      panel = panel || document.getElementById('settingsPanel');
      const ui = this.draft.ui;
      const search = this.draft.search || (this.draft.search = { engine: 'bing', openIn: 'panel', engines: [] });
      if (!ui.builtinActions) ui.builtinActions = { speak: true, search: true };

      const html = [];
      html.push(this.section('提示词（输入 / 时快速选择）'));
      html.push('<div class="muted small">拖动左侧手柄调整顺序；关掉「启用」只是从菜单里隐藏，不会删除内容。</div>');
      html.push('<div class="drag-list" data-kind="prompts">');
      (this.draft.prompts || []).forEach((p, idx) => {
        html.push('<div class="drag-item' + (p.enabled === false ? ' off' : '') + '" draggable="true" data-idx="' + idx + '">');
        html.push('<span class="drag-handle" title="拖动排序">⠿</span>');
        html.push('<div class="drag-body">');
        html.push('<div class="prompt-row">');
        html.push('<input type="text" class="prompt-name" data-path="prompts.' + idx + '.name" value="' + esc(p.name) + '" placeholder="名称">');
        html.push('<label class="switch-inline"><input type="checkbox" data-path="prompts.' + idx + '.enabled"' + (p.enabled !== false ? ' checked' : '') + '> 启用</label>');
        html.push('<button class="mini-btn" data-action="del-prompt" data-idx="' + idx + '">删除</button>');
        html.push('</div>');
        html.push('<textarea class="code-input small" rows="2" data-path="prompts.' + idx + '.prompt" placeholder="提示词内容">' + esc(p.prompt) + '</textarea>');
        html.push('</div></div>');
      });
      html.push('</div>');
      html.push('<button class="btn dashed" data-action="add-prompt">＋ 添加提示词</button>');

      html.push(this.section('划词快捷菜单（选中文字后弹出）'));
      html.push(this.row('直接显示几个动作',
        '<input type="number" min="1" max="12" data-path="ui.selectionMenuCount" value="' + (ui.selectionMenuCount || 4) + '">',
        '超出的动作收进「⋯」，鼠标移上去展开'));
      html.push(this.row('内置：朗读', this.check('ui.builtinActions.speak', ui.builtinActions.speak !== false),
        '在菜单里加一个「朗读」，可暂停 / 继续 / 停止'));
      html.push(this.row('内置：搜索', this.check('ui.builtinActions.search', ui.builtinActions.search !== false),
        '在菜单里加一个「搜索」，用选中的文字搜网页'));
      html.push(this.row('默认搜索引擎',
        this.select('search.engine', (search.engines || []).map((e) => [e.id, e.name]), search.engine)));
      html.push(this.row('搜索在哪打开',
        this.select('search.openIn', [['panel', '弹出面板内'], ['tab', '新页面']], search.openIn)));

      html.push('<div class="drag-list" data-kind="selectionMenu">');
      (this.draft.selectionMenu || []).forEach((s, idx) => {
        html.push('<div class="drag-item' + (s.enabled === false ? ' off' : '') + '" draggable="true" data-idx="' + idx + '">');
        html.push('<span class="drag-handle" title="拖动排序">⠿</span>');
        html.push('<div class="drag-body">');
        html.push('<div class="prompt-row">');
        html.push('<input type="text" class="prompt-name" data-path="selectionMenu.' + idx + '.label" value="' + esc(s.label) + '" placeholder="按钮名称">');
        html.push('<label class="switch-inline"><input type="checkbox" data-path="selectionMenu.' + idx + '.enabled"' + (s.enabled !== false ? ' checked' : '') + '> 启用</label>');
        html.push('<button class="mini-btn" data-action="del-menu" data-idx="' + idx + '">删除</button>');
        html.push('</div>');
        html.push('<textarea class="code-input small" rows="2" data-path="selectionMenu.' + idx + '.prompt" placeholder="发送给模型的指令">' + esc(s.prompt) + '</textarea>');
        html.push('</div></div>');
      });
      html.push('</div>');
      html.push('<button class="btn dashed" data-action="add-menu">＋ 添加划词动作</button>');
      html.push('<div class="muted small pad-top">划词结果会自动追加到 ./pages/页面所在日期/日期-snaps.md</div>');

      html.push(this.section('搜索引擎'));
      html.push('<div class="muted small">URL 里的 <code>{q}</code> 会被替换成搜索词。</div>');
      (search.engines || []).forEach((e, idx) => {
        html.push('<div class="prompt-row engine-row">');
        html.push('<input type="text" class="prompt-name" data-path="search.engines.' + idx + '.name" value="' + esc(e.name) + '" placeholder="名称">');
        html.push('<input type="text" class="engine-url" data-path="search.engines.' + idx + '.url" value="' + esc(e.url) + '" placeholder="https://.../search?q={q}">');
        html.push('<button class="mini-btn" data-action="del-engine" data-idx="' + idx + '">删除</button>');
        html.push('</div>');
      });
      html.push('<button class="btn dashed" data-action="add-engine">＋ 添加搜索引擎</button>');

      panel.innerHTML = html.join('');
      this.bindDrag(panel);
    },

    bindDrag(panel) {
      panel.querySelectorAll('.drag-list').forEach((list) => {
        let from = null;
        list.addEventListener('dragstart', (e) => {
          const item = e.target.closest('.drag-item');
          if (!item) return;
          from = Number(item.dataset.idx);
          item.classList.add('dragging');
          try { e.dataTransfer.setData('text/plain', String(from)); e.dataTransfer.effectAllowed = 'move'; } catch (err) { /* ignore */ }
        });
        list.addEventListener('dragend', () => {
          list.querySelectorAll('.drag-item').forEach((n) => n.classList.remove('dragging', 'over'));
          from = null;
        });
        list.addEventListener('dragover', (e) => {
          e.preventDefault();
          const item = e.target.closest('.drag-item');
          list.querySelectorAll('.drag-item').forEach((n) => n.classList.toggle('over', n === item));
        });
        list.addEventListener('drop', (e) => {
          e.preventDefault();
          const item = e.target.closest('.drag-item');
          if (!item || from == null) return;
          const to = Number(item.dataset.idx);
          if (Number.isNaN(to) || to === from) return;
          const arr = this.draft[list.dataset.kind];
          if (!arr) return;
          const moved = arr.splice(from, 1)[0];
          arr.splice(to, 0, moved);
          from = null;
          this.renderPromptTab();
        });
      });
    },

    /* ================= 语音 ================= */
    renderTtsTab(panel) {
      const tts = this.draft.tts;
      const providers = this.draft.ai.providers;
      const voices = getVoices().map((v) => [v.name, v.name + '（' + v.lang + '）']);
      const voiceSel = this.select('tts.browserVoice', [['', '系统默认']].concat(voices), tts.browserVoice);
      const html = [
        this.section('朗读方式'),
        this.row('使用哪种语音', [
          '<div class="radio-group">',
          '<label><input type="radio" name="ttsMode" data-path="tts.mode" value="browser"' + (tts.mode === 'browser' ? ' checked' : '') + '> 浏览器自带</label>',
          '<label><input type="radio" name="ttsMode" data-path="tts.mode" value="openai"' + (tts.mode === 'openai' ? ' checked' : '') + '> OpenAI 兼容 /audio/speech</label>',
          '<label><input type="radio" name="ttsMode" data-path="tts.mode" value="custom"' + (tts.mode === 'custom' ? ' checked' : '') + '> 自定义 JS 注入</label>',
          '</div>',
        ].join('')),
        this.row('语速', '<input type="number" min="0.5" max="2" step="0.1" data-path="tts.rate" value="' + tts.rate + '">'),
        this.row('浏览器音色', voiceSel),
        this.section('OpenAI 兼容 TTS'),
        this.row('使用供应商', this.select('tts.openai.providerId', providers.map((p) => [p.id, p.name]), tts.openai.providerId)),
        this.row('模型', '<input type="text" data-path="tts.openai.model" value="' + esc(tts.openai.model) + '">'),
        this.row('音色 voice', '<input type="text" data-path="tts.openai.voice" value="' + esc(tts.openai.voice) + '">'),
        this.section('自定义语音脚本（适配火山 / 豆包 / DeepSeek 等任意 TTS）'),
        '<div class="muted small">脚本会被包进一个 async 函数里执行，参数 <code>text</code>（文本）、<code>ctx</code>（含 ctx.config 与 ctx.provider）。返回音频 URL 或 Blob 即可播放；也可以自己 new Audio(...) 播放。</div>',
        '<textarea class="code-input" rows="10" data-path="tts.customScript">' + esc(tts.customScript) + '</textarea>',
      ];
      panel.innerHTML = html.join('');
    },

    /* ================= 番茄钟 ================= */
    renderPomodoroTab(panel) {
      const p = this.draft.pomodoro;
      panel.innerHTML = [
        this.row('专注时长（分钟）', '<input type="number" min="1" max="180" data-path="pomodoro.focus" value="' + p.focus + '">'),
        this.row('短休息（分钟）', '<input type="number" min="1" max="60" data-path="pomodoro.break" value="' + p.break + '">'),
        this.row('长休息（分钟）', '<input type="number" min="1" max="120" data-path="pomodoro.longBreak" value="' + p.longBreak + '">'),
        this.row('几个番茄后长休息', '<input type="number" min="2" max="12" data-path="pomodoro.longEvery" value="' + p.longEvery + '">'),
        this.row('自动开始下一段', this.check('pomodoro.autoStart', p.autoStart)),
        this.row('结束提示音', this.check('pomodoro.sound', p.sound)),
        this.row('显示番茄钟', this.check('pomodoro.visible', p.visible !== false)),
        '<div class="muted small pad-top">番茄钟右键也可以快速切换 25/45/50 分钟方案。</div>',
      ].join('');
    },

    /* ================= 数据与样式 ================= */
    renderDataTab(panel) {
      panel = panel || document.getElementById('settingsPanel');
      const label = App.store.modeLabel ? App.store.modeLabel() : App.store.mode;
      const persistent = App.store.persistent ? App.store.persistent() : App.store.mode === 'server';

      panel.innerHTML = [
        this.section('存储方式'),
        '<div class="info-box">' +
        '<p>当前：<b>' + esc(label) + '</b></p>' +
        '<p class="muted small">' + (persistent
          ? '待办、笔记、对话与划词速记会直接写入磁盘文件。'
          : '现在是静态模式：内容只存在这台浏览器的本地存储里，刷新还在，但不会落盘。') + '</p>' +
        '</div>',

        this.section('用本地文件夹保存（部署到静态站点时）'),
        '<div class="info-box"><p class="small">在线打开（例如 GitHub Pages）也想真正存文件：点下面选一次你电脑上的项目文件夹，之后待办、笔记、划词速记都会写进去。浏览器只在你授权的这个文件夹里读写。</p></div>',
        '<div class="row-inline">',
        '<button class="btn" data-action="pick-dir">选择本地文件夹</button>',
        '<button class="btn ghost" data-action="reauth-dir">重新授权</button>',
        '<button class="btn ghost" data-action="flush-dir">把缓存写入文件夹</button>',
        '<button class="btn ghost" data-action="forget-dir">断开</button>',
        '</div>',

        this.section('文件'),
        '<div class="row-inline">',
        '<button class="btn" data-action="export-dirty">导出未落盘文件</button>',
        '<button class="btn" data-action="write-config">写入 config.json（不含密钥）</button>',
        '<button class="btn ghost" data-action="clear-cache">清空本地缓存</button>',
        '</div>',

        this.section('样式与主题'),
        '<div class="info-box">' +
        '<p class="small">主题变量写在 <code>assets/css/theme-example.css</code>，改这个文件就能换整套配色；<code>assets/css/custom.css</code> 放个人覆盖样式。</p>' +
        '<p class="small muted">截图、临时笔记等过程文件统一放在项目里的 <code>tmp/</code> 目录。</p>' +
        '</div>',
        '<div class="row-inline">',
        '<button class="btn tiny" data-action="view-theme">查看主题示例文件</button>',
        '<button class="btn tiny" data-action="open-css-help">CSS 变量速查</button>',
        '</div>',
      ].join('');
    },

    /* ================= 保存 ================= */
    async save() {
      if (!this.draft) { this.close(); return; }
      (this.draft.ai.providers || []).forEach((p) => { if ('modelsRaw' in p) delete p.modelsRaw; });
      App.config.data = this.draft;
      App.config.save();
      App.config.applyTheme();

      // 应用运行时设置
      App.outline.depth = App.config.data.ui.tocDepth;
      const depthInput = document.getElementById('tocDepth');
      if (depthInput) depthInput.value = App.outline.depth;
      App.outline.render();

      App.pomodoro.applyVisibility(App.config.data.pomodoro.visible !== false);
      App.pomodoro.applyPosition(App.config.data.pomodoro.pos);
      if (!App.pomodoro.running) {
        App.pomodoro.remain = App.pomodoro.phaseTotal();
        App.pomodoro.render();
      }

      App.ai.populateModels();

      U.toast('设置已保存在这台浏览器（API Key 不会写进 config.json）', 'success');
      this.close();
    },

    /* ================= 小工具 ================= */
    row(label, control, hint) {
      return '<label class="form-row"><span class="form-label">' + label + '</span>' +
        '<span class="form-ctl">' + control + '</span>' +
        (hint ? '<span class="form-hint">' + hint + '</span>' : '') + '</label>';
    },

    section(title) {
      return '<h4 class="section-title">' + title + '</h4>';
    },

    check(path, value) {
      return '<input type="checkbox" data-path="' + path + '"' + (value ? ' checked' : '') + '>';
    },

    select(path, options, value) {
      const opts = options.map(([v, label]) =>
        '<option value="' + esc(v) + '"' + (String(v) === String(value) ? ' selected' : '') + '>' + esc(label) + '</option>'
      ).join('');
      return '<select data-path="' + path + '">' + opts + '</select>';
    },

    modelSelectHtml(path, value) {
      const opts = [['', '（未设置）']];
      this.draft.ai.providers.forEach((p) => {
        (p.models || []).forEach((m) => opts.push([p.id + '::' + m, p.name + ' · ' + m]));
      });
      return this.select(path, opts, value);
    },
  };

  function setPath(obj, path, value) {
    const keys = String(path).split('.');
    let cur = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      const k = keys[i];
      if (cur[k] == null) cur[k] = /^\d+$/.test(keys[i + 1]) ? [] : {};
      cur = cur[k];
    }
    cur[keys[keys.length - 1]] = value;
  }

  function getVoices() {
    try { return window.speechSynthesis ? speechSynthesis.getVoices() : []; } catch (e) { return []; }
  }

  App.settings = settings;
})();
