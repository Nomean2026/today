/* outline.js —— 中间页面目录（TOC）区域 */
(function () {
  'use strict';
  const App = (window.App = window.App || {});
  const U = App.util;
  const LS_PREFIX = 'index.toc.';

  const outline = {
    doc: null,
    frame: null,
    pagePath: '',
    headings: [],
    checked: {},
    depth: 3,

    init() {
      this.depth = App.config.data.ui.tocDepth || 3;
      const input = document.getElementById('tocDepth');
      input.value = this.depth;
      input.addEventListener('change', () => {
        this.depth = U.clamp(parseInt(input.value, 10) || 3, 1, 6);
        input.value = this.depth;
        App.config.data.ui.tocDepth = this.depth;
        App.config.save();
        this.render();
      });
      document.getElementById('tocRefresh').addEventListener('click', () => {
        if (this.doc) this.setSource(this.doc, this.pagePath);
      });
    },

    storageKey() { return LS_PREFIX + this.pagePath; },

    loadChecked() {
      try { this.checked = JSON.parse(localStorage.getItem(this.storageKey()) || '{}'); } catch (e) { this.checked = {}; }
    },
    saveChecked() {
      try { localStorage.setItem(this.storageKey(), JSON.stringify(this.checked)); } catch (e) { /* ignore */ }
    },

    clear() {
      this.doc = null; this.headings = []; this.checked = {};
      document.getElementById('tocList').innerHTML = '';
      document.getElementById('tocEmpty').classList.remove('hidden');
      document.getElementById('tocCount').textContent = '0';
    },

    setSource(doc, pagePath) {
      this.doc = doc;
      this.pagePath = pagePath || '';
      this.loadChecked();
      this.collect();
      this.render();
      this.bindScroll();
    },

    collect() {
      const list = [];
      if (!this.doc) { this.headings = []; return; }
      const nodes = this.doc.querySelectorAll('h1,h2,h3,h4,h5,h6');
      nodes.forEach((h, idx) => {
        const level = parseInt(h.tagName.slice(1), 10);
        const text = (h.textContent || '').replace(/\s+/g, ' ').trim();
        if (!text) return;
        if (!h.id) h.id = 'sec-' + (idx + 1);
        list.push({ level: level, text: text, id: h.id, key: U.hash(level + ':' + text + ':' + idx) });
      });
      this.headings = list;
    },

    render() {
      const listEl = document.getElementById('tocList');
      const emptyEl = document.getElementById('tocEmpty');
      listEl.innerHTML = '';
      document.getElementById('tocCount').textContent = String(this.headings.filter((h) => h.level <= this.depth).length);

      const visible = this.headings.filter((h) => h.level <= this.depth);
      if (!visible.length) {
        emptyEl.classList.remove('hidden');
        emptyEl.textContent = this.headings.length
          ? '当前层级设置下没有标题（层级设为 ' + this.depth + '）'
          : '当前页面没有可读取的标题目录';
        return;
      }
      emptyEl.classList.add('hidden');

      const tree = this.buildTree(visible);
      listEl.appendChild(this.renderNodes(tree));
      this.highlight(this.currentIndex());
    },

    buildTree(items) {
      const root = { level: 0, children: [] };
      const stack = [root];
      items.forEach((h) => {
        while (stack.length > 1 && stack[stack.length - 1].level >= h.level) stack.pop();
        const node = { level: h.level, item: h, children: [] };
        stack[stack.length - 1].children.push(node);
        stack.push(node);
      });
      return root.children;
    },

    renderNodes(nodes) {
      const ol = U.el('ol', { class: 'toc-sub' });
      nodes.forEach((n) => {
        const h = n.item;
        const done = !!this.checked[h.key];
        const row = U.el('div', { class: 'toc-row' }, [
          U.el('label', { class: 'toc-check', title: '标记为已学习' }, [
            U.el('input', { type: 'checkbox', checked: done, on: {
              change: (ev) => {
                ev.stopPropagation();
                this.toggle(h.key, ev.target.checked, li);
              },
            } }),
          ]),
          U.el('span', { class: 'toc-label', text: h.text, title: h.text }),
        ]);
        const li = U.el('li', { class: 'toc-item level-' + h.level + (done ? ' done' : ''), data: { key: h.key, id: h.id } }, [row]);
        row.addEventListener('click', (ev) => {
          if (ev.target.tagName === 'INPUT') return;
          this.jump(h.id);
          document.querySelectorAll('.toc-item.active').forEach((n2) => n2.classList.remove('active'));
          li.classList.add('active');
        });
        if (n.children && n.children.length) li.appendChild(this.renderNodes(n.children));
        ol.appendChild(li);
      });
      return ol;
    },

    toggle(key, done, rowEl) {
      this.checked[key] = !!done;
      if (rowEl) rowEl.classList.toggle('done', !!done);
      this.saveChecked();
      const total = this.headings.filter((h) => h.level <= this.depth).length;
      const doneCount = Object.keys(this.checked).filter((k) => this.checked[k]).length;
      App.util.emit('toc-checked', { done: doneCount, total: total });
    },

    jump(id) {
      if (!this.doc) return;
      const target = this.doc.getElementById(id);
      if (!target) return;
      try {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        // 给被遮住的标题一点呼吸空间
        const w = this.doc.defaultView;
        if (w) setTimeout(() => { try { w.scrollBy(0, -12); } catch (e) {} }, 300);
      } catch (e) {
        if (this.doc.defaultView) this.doc.defaultView.scrollTo(0, target.offsetTop - 12);
      }
    },

    bindScroll() {
      if (!this.doc || !this.doc.defaultView) return;
      const w = this.doc.defaultView;
      if (this._scrollHandler) {
        try { w.removeEventListener('scroll', this._scrollHandler); } catch (e) {}
      }
      this._scrollHandler = U.throttle(() => {
        this.highlight(this.currentIndex());
      }, 150);
      w.addEventListener('scroll', this._scrollHandler, { passive: true });
    },

    currentIndex() {
      if (!this.doc || !this.doc.defaultView) return -1;
      const scrollTop = this.doc.defaultView.scrollY || this.doc.documentElement.scrollTop || 0;
      let idx = -1;
      this.headings.forEach((h, i) => {
        const node = this.doc.getElementById(h.id);
        if (!node) return;
        const top = node.getBoundingClientRect().top;
        if (top <= 60) idx = i;
      });
      return idx;
    },

    highlight(index) {
      const listEl = document.getElementById('tocList');
      if (!listEl) return;
      U.qsa('.toc-item.active', listEl).forEach((n) => n.classList.remove('active'));
      if (index < 0) return;
      const h = this.headings[index];
      if (!h) return;
      const row = listEl.querySelector('.toc-item[data-id="' + h.id + '"]');
      if (row) {
        row.classList.add('active');
        const body = document.getElementById('tocBody');
        const top = row.offsetTop - body.offsetTop;
        if (top < body.scrollTop || top > body.scrollTop + body.clientHeight - 28) {
          body.scrollTop = Math.max(0, top - body.clientHeight / 2);
        }
      }
    },

    /** 供 AI 引用：返回当前页标题与可选选区 */
    pageTitle() {
      if (!this.doc) return '';
      return (this.doc.title || '').trim();
    },
  };

  App.outline = outline;
})();
