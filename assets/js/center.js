/* center.js —— 中间主页面加载 */
(function () {
  'use strict';
  const App = (window.App = window.App || {});
  const U = App.util;

  const center = {
    frame: null,
    listingEl: null,
    hintEl: null,
    current: null,     // { kind:'page'|'url', path, url, title }
    pages: [],         // pages 目录缓存

    init() {
      this.frame = document.getElementById('pageFrame');
      this.listingEl = document.getElementById('pageListing');
      this.hintEl = document.getElementById('centerHint');

      this.frame.addEventListener('load', () => this.handleFrameLoad());

      document.getElementById('pageReload').addEventListener('click', () => this.reload());
      document.getElementById('openSettings').addEventListener('click', () => App.settings.open('page'));

      document.getElementById('listingRefresh').addEventListener('click', () => this.showListing(true));
      document.getElementById('listingNewPage').addEventListener('click', async () => {
        const date = U.today();
        const p = 'pages/' + date + '.html';
        const tpl =
          '<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="UTF-8">\n<title>' + date + ' 学习记录</title>\n' +
          '<style>\n  body{font-family:system-ui,"Segoe UI","PingFang SC",sans-serif;max-width:860px;margin:40px auto;padding:0 24px;line-height:1.8;color:#222}\n' +
          '  h1{font-size:26px;border-bottom:2px solid #eee;padding-bottom:8px}\n  h2{font-size:20px;margin-top:28px;color:#2d4bd8}\n' +
          '  h3{font-size:16px;color:#555}\n  p{color:#333}\n</style>\n</head>\n<body>\n' +
          '<h1>' + date + ' 学习记录</h1>\n<h2>今日目标</h2>\n<p>在这里写下今天的计划。</p>\n' +
          '<h2>学习内容</h2>\n<h3>要点一</h3>\n<p>内容…</p>\n<h2>复盘</h2>\n<p>今天的收获与问题。</p>\n' +
          '</body>\n</html>';
        try {
          await App.store.write(p, tpl);
          U.toast('已创建 ' + p, 'success');
          this.openPage(p, true);
        } catch (e) { U.toast(e.message, 'error'); }
      });
    },

    /* 默认文件匹配规则：支持占位符，其余按正则
       {today} / {date} → 2026-12-01
       {today2}         → 20261201
       {time}           → 14:35（文件名里不能有冒号，一般用于带时间标记的目录或文件）
       {time2} / {hhmm} → 1435
       不写 ^ $ 就是「包含」匹配；想按字面匹配点号请写 \. */
    defaultPattern() {
      const p = App.config && App.config.get ? String(App.config.get('ui.defaultPagePattern') || '').trim() : '';
      return p || '{today}\\.html$';
    },

    defaultMode() {
      const m = App.config && App.config.get ? String(App.config.get('ui.defaultPageMode') || '').trim() : '';
      return m === 'file' ? 'file' : 'pattern';
    },

    defaultFile() {
      const f = App.config && App.config.get ? String(App.config.get('ui.defaultPageFile') || '').trim() : '';
      return f;
    },

    /* 把占位符换成实际值（只做替换，不当正则处理） */
    expandPattern(str, when) {
      const d = when || new Date();
      const today = U.today(d);
      const hh = U.pad(d.getHours());
      const mm = U.pad(d.getMinutes());
      return String(str == null ? '' : str).replace(/\{(today2|today|date|time2|time|hhmm)\}/g, (m, k) => {
        if (k === 'today2') return today.replace(/-/g, '');
        if (k === 'today' || k === 'date') return today;
        if (k === 'time2' || k === 'hhmm') return hh + mm;
        return hh + ':' + mm;
      });
    },

    compilePattern(str, when) {
      const d = when || new Date();
      const today = U.today(d);
      const hh = U.pad(d.getHours());
      const mm = U.pad(d.getMinutes());
      const esc = (v) => String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const src = String(str == null ? '' : str).replace(/\{(today2|today|date|time2|time|hhmm)\}/g, (m, k) => {
        if (k === 'today2') return esc(today.replace(/-/g, ''));
        if (k === 'today' || k === 'date') return esc(today);
        if (k === 'time2' || k === 'hhmm') return esc(hh + mm);
        return esc(hh + ':' + mm);
      });
      try { return new RegExp(src); } catch (e) { return null; }
    },

    /* 在目录里找出默认要打开的那个文件；找不到返回 null */
    matchDefault(list, patternStr) {
      const files = (list || []).filter((e) => e.type === 'file' && /\.html?$/i.test(e.name));
      if (!files.length) return null;
      let re = this.compilePattern(patternStr || this.defaultPattern());
      if (!re) re = this.compilePattern('{today}\\.html$');
      if (!re) return files.find((e) => e.name === U.today() + '.html') || null;

      const hits = files.filter((e) => re.test(e.name) || re.test('pages/' + e.name));
      if (!hits.length) {
        return files.find((e) => e.name === U.today() + '.html') || null;
      }
      if (hits.length === 1) return hits[0];
      hits.sort((a, b) => ((b.mtime || 0) - (a.mtime || 0)) || String(a.name).localeCompare(String(b.name)));
      return hits[0];
    },

    /* 按「固定文件」设置找文件，路径和文件名都认 */
    findFixed(list, file) {
      const f = String(file || '').replace(/^\.\//, '');
      if (!f) return null;
      const files = (list || []).filter((e) => e.type === 'file');
      const name = U.basename(f);
      return files.find((e) => e.path === f) ||
        files.find((e) => e.name === name) ||
        files.find((e) => e.path === 'pages/' + f) || null;
    },

    /* 设置面板用的预览：给定 mode/pattern/file，返回会命中哪个文件 */
    async previewDefault(opts) {
      const o = opts || {};
      const mode = o.mode === 'file' ? 'file' : 'pattern';
      const pattern = String(o.pattern || this.defaultPattern()).trim();
      const file = String(o.file || '').trim();
      const list = await this.listPages(true);
      const re = this.compilePattern(pattern);
      const hit = mode === 'file' ? this.findFixed(list, file) : this.matchDefault(list, pattern);
      const files = list.filter((e) => e.type === 'file' && /\.html?$/i.test(e.name));
      return {
        mode: mode,
        pattern: pattern,
        expanded: this.expandPattern(pattern),
        reOk: !!re,
        matched: re ? files.filter((e) => re.test(e.name) || re.test('pages/' + e.name)).length : 0,
        hit: hit ? 'pages/' + hit.name : null,
        total: files.length,
      };
    },

    /* 启动：固定文件 → 规则匹配 → 今日页面 → 目录列表 */
    async start() {
      const list = await this.listPages();
      if (this.defaultMode() === 'file') {
        const fixed = this.findFixed(list, this.defaultFile());
        if (fixed) {
          this.openPage('pages/' + fixed.name, true);
          return;
        }
        if (this.defaultFile()) {
          U.toast('设置里指定的默认文件没找到，改按规则匹配', 'info', 3000);
        }
      }
      const target = this.matchDefault(list);
      if (target) {
        this.openPage('pages/' + target.name, true);
        return;
      }
      const date = U.today();
      this.setTitle('今日页面', 'pages/' + date + '.html（未匹配到默认文件）');
      this.showListing();
    },

    async listPages(force) {
      if (this.pages.length && !force) return this.pages;
      try {
        this.pages = await App.store.list('pages');
      } catch (e) {
        console.warn('[center] 目录读取失败', e);
        this.pages = [];
      }
      return this.pages;
    },

    setTitle(title, path) {
      document.getElementById('pageTitle').textContent = title || '未命名';
      document.getElementById('pagePath').textContent = path || '';
      document.title = (title ? title + ' · ' : '') + 'Index 学习工作台';
    },

    hideOverlays() {
      this.listingEl.classList.add('hidden');
      this.hintEl.classList.add('hidden');
    },

    /* ---------- 打开本地页面 ---------- */
    openPage(path, silent) {
      this.current = { kind: 'page', path: path.replace(/^\.\//, ''), title: '' };
      this.hideOverlays();
      this.frame.classList.remove('hidden');
      const bust = '?v=' + Date.now();
      this.frame.src = './' + this.current.path + (this.current.path.includes('?') ? '&' : '') + bust;
      this.setTitle(U.basename(path).replace(/\.html?$/i, ''), this.current.path);
      if (!silent) U.toast('已打开 ' + this.current.path, 'info');
      App.store.markClean(this.current.path);
    },

    /* ---------- 打开外部 URL ---------- */
    openUrl(url) {
      if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
      this.current = { kind: 'url', path: url, url: url, title: url };
      this.hideOverlays();
      this.frame.classList.remove('hidden');
      this.frame.src = url;
      let host = url;
      try { host = new URL(url).host; } catch (e) { /* ignore */ }
      this.setTitle(host, url);
      App.outline.clear();
      U.toast('外部页面无法读取目录与划词，其余功能正常', 'info');
    },

    reload() {
      if (!this.current) { this.start(); return; }
      if (this.current.kind === 'url') { this.openUrl(this.current.url); }
      else { this.openPage(this.current.path, true); }
    },

    handleFrameLoad() {
      const cur = this.current;
      if (!cur) return;

      if (cur.kind === 'url') {
        this.setTitle(cur.title || '外部页面', cur.url);
        App.outline.clear();
        App.ai && App.ai.setContextFromFrame && App.ai.setContextFromFrame(null);
        return;
      }

      let doc = null;
      try { doc = this.frame.contentDocument; } catch (e) { doc = null; }
      if (!doc || !doc.documentElement) {
        this.hintEl.textContent = '无法读取该页面内容（可能是跨域页面）。目录、划词与引用功能不可用。';
        this.hintEl.classList.remove('hidden');
        App.outline.clear();
        return;
      }
      this.hintEl.classList.add('hidden');

      const title = (doc.title || '').trim() || (doc.querySelector('h1') ? doc.querySelector('h1').textContent.trim() : '') || U.basename(cur.path).replace(/\.html?$/, '');
      cur.title = title;
      this.setTitle(title, cur.path);

      App.outline.setSource(doc, cur.path);
      App.ai.bindFrame(doc, this.frame);
    },

    /* ---------- 目录列表视图 ---------- */
    async showListing(force) {
      this.frame.classList.add('hidden');
      this.listingEl.classList.remove('hidden');
      const grid = document.getElementById('listingGrid');
      grid.innerHTML = '<div class="listing-loading">读取 pages 目录…</div>';

      const entries = await this.listPages(force);
      const files = entries.filter((e) => e.type === 'file' && /\.(html?|md)$/i.test(e.name));
      const dirs = entries.filter((e) => e.type === 'dir');

      document.getElementById('listingTitle').textContent = 'pages 目录';
      const ruleText = this.defaultMode() === 'file'
        ? ('固定文件：' + (this.defaultFile() || '（未填写）'))
        : ('规则：' + this.expandPattern(this.defaultPattern()));
      document.getElementById('listingHint').textContent =
        '没有匹配到默认页面（' + ruleText + '），下面是 pages 文件夹里的内容，双击打开。';

      grid.innerHTML = '';
      if (!files.length && !dirs.length) {
        const tip = App.store.persistent()
          ? '点击右上角「新建今日页面」，或把 HTML 文件放进 pages 文件夹后点刷新。'
          : '当前是静态模式（未启动本地服务、未授权本地文件夹），只能读取已发布的 pages 内容；可在设置 → 数据里选择本地文件夹以获得完整读写。';
        grid.innerHTML =
          '<div class="listing-empty">' +
          '<p>pages 目录还没有可显示的页面。</p>' +
          '<p class="muted">' + tip + '</p></div>';
        return;
      }

      files.sort((a, b) => (a.name < b.name ? 1 : -1));
      files.forEach((f) => grid.appendChild(this.fileCard(f)));
      dirs.forEach((d) => grid.appendChild(this.dirCard(d)));
    },

    fileCard(f) {
      const isToday = f.name === U.today() + '.html';
      const card = U.el('div', { class: 'listing-card' + (isToday ? ' today' : '') }, [
        U.el('div', { class: 'card-ico', text: /\.md$/i.test(f.name) ? 'MD' : 'HTML' }),
        U.el('div', { class: 'card-main' }, [
          U.el('div', { class: 'card-name', text: f.name }),
          U.el('div', { class: 'card-meta', text: [f.size ? U.fmtSize(f.size) : '', f.mtime ? fmtTime(f.mtime) : ''].filter(Boolean).join(' · ') }),
        ]),
      ]);
      card.addEventListener('click', () => {
        U.qsa('.listing-card.selected').forEach((n) => n.classList.remove('selected'));
        card.classList.add('selected');
      });
      card.addEventListener('dblclick', () => {
        if (/\.md$/i.test(f.name)) {
          App.settings.previewMarkdown('pages/' + f.name);
        } else {
          this.openPage('pages/' + f.name);
        }
      });
      const openBtn = U.el('button', { class: 'btn tiny', text: '打开' });
      openBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (/\.md$/i.test(f.name)) App.settings.previewMarkdown('pages/' + f.name);
        else this.openPage('pages/' + f.name);
      });
      const favBtn = U.el('button', { class: 'btn tiny', text: '设为默认' });
      favBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        App.config.data.ui.defaultPageMode = 'file';
        App.config.data.ui.defaultPageFile = f.path || ('pages/' + f.name);
        App.config.save();
        U.toast('默认页已设为 ' + f.name + '，下次启动中间栏直接打开它', 'success', 3200);
      });
      card.appendChild(favBtn);
      card.appendChild(openBtn);
      return card;
    },

    dirCard(d) {
      const card = U.el('div', { class: 'listing-card dir' }, [
        U.el('div', { class: 'card-ico', text: '📁' }),
        U.el('div', { class: 'card-main' }, [
          U.el('div', { class: 'card-name', text: d.name + '/' }),
          U.el('div', { class: 'card-meta', text: '文件夹' }),
        ]),
      ]);
      card.addEventListener('dblclick', () => {
        const html = this.pages.filter((e) => e.type === 'file' && /\.html?$/i.test(e.name));
        if (html.length) this.openPage('pages/' + html[0].name);
      });
      return card;
    },

    /* ---------- 目录树（供设置面板使用） ---------- */
    async buildTree(path, depth) {
      const root = { name: path, path: path, type: 'dir', children: [] };
      if (depth <= 0) return root;
      let entries = [];
      try { entries = await App.store.list(path); } catch (e) { return root; }
      const sorted = entries.slice().sort((a, b) => {
        if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
        return a.name.localeCompare(b.name, 'zh');
      });
      for (const e of sorted) {
        if (e.name.startsWith('.') || e.name === 'manifest.json') continue;
        if (e.type === 'dir') {
          root.children.push(await this.buildTree(e.path, depth - 1));
        } else if (/\.(html?|md|json)$/i.test(e.name)) {
          root.children.push({ name: e.name, path: e.path, type: 'file' });
        }
      }
      return root;
    },
  };

  function fmtTime(t) {
    if (!t) return '';
    const d = new Date(t);
    if (isNaN(d.getTime())) return '';
    const diff = Date.now() - d.getTime();
    if (diff < 3600 * 1000) return Math.max(1, Math.round(diff / 60000)) + ' 分钟前';
    if (diff < 86400 * 1000) return Math.round(diff / 3600000) + ' 小时前';
    return U.pad(d.getMonth() + 1) + '-' + U.pad(d.getDate()) + ' ' + U.pad(d.getHours()) + ':' + U.pad(d.getMinutes());
  }

  App.center = center;
})();
