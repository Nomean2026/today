/* daily.js —— 待办（常驻 Todo.md + 当日 日期.md）/ 笔记（所见即所得编辑） */
(function () {
  'use strict';
  const App = (window.App = window.App || {});
  const U = App.util;

  const TODO_FILE = 'Todo.md';

  const daily = {
    date: '',
    path: '',
    todo: [],          // 当日待办 [{text, done}]
    persist: [],       // 常驻待办（Todo.md）
    notes: '',
    notesMode: 'wysiwyg',
    blocks: [],
    editingIndex: -1,
    saveTimer: null,
    persistTimer: null,
    pendingSave: false,
    pendingPersist: false,
    _committing: false,

    init() {
      this.date = U.today();
      this.path = 'pages/' + this.date + '.md';
      document.getElementById('dateChip').textContent = this.date;
      const chatPathEl = document.getElementById('chatEmptyPath');
      if (chatPathEl) chatPathEl.textContent = './pages/' + this.date + '/';

      // 待办输入
      const input = document.getElementById('todoInput');
      const target = document.getElementById('todoTarget');
      const add = () => {
        const text = input.value.trim();
        if (!text) { input.focus(); return; }
        this.addTodo(text, target && target.value === 'persist' ? 'persist' : 'daily');
        input.value = '';
        input.focus();
      };
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); add(); }
      });
      document.getElementById('todoAdd').addEventListener('click', add);
      document.getElementById('todoClearDone').addEventListener('click', () => this.clearDone());

      // 笔记
      const editor = document.getElementById('notesEditor');
      editor.addEventListener('input', () => {
        this.notes = editor.value;
        this.markDirty();
      });
      U.qsa('.seg-btn[data-notes-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.applyNotesMode(btn.dataset.notesMode);
          App.config.data.ui.notesMode = btn.dataset.notesMode;
          App.config.save();
        });
      });
      document.getElementById('notesWys').addEventListener('click', (ev) => {
        if (ev.target.id === 'notesWys') this.startNewBlock();
      });

      this.notesMode = App.config.data.ui.notesMode || 'wysiwyg';
      this.applyNotesMode(this.notesMode);

      this.load();
      return this;
    },

    /* ================= 笔记模式 ================= */
    applyNotesMode(mode) {
      this.notesMode = mode === 'source' ? 'source' : 'wysiwyg';
      const body = document.getElementById('notesBody');
      body.dataset.mode = this.notesMode;
      U.qsa('.seg-btn[data-notes-mode]').forEach((b) => b.classList.toggle('active', b.dataset.notesMode === this.notesMode));
      const wys = document.getElementById('notesWys');
      const editor = document.getElementById('notesEditor');
      if (this.notesMode === 'wysiwyg') {
        wys.classList.remove('hidden');
        editor.classList.add('hidden');
        editor.value = this.notes;
        this.renderWys();
      } else {
        wys.classList.add('hidden');
        editor.classList.remove('hidden');
        editor.value = this.notes;
        editor.style.height = 'auto';
        editor.style.height = editor.scrollHeight + 'px';
      }
    },

    /* ================= 载入 ================= */
    async load() {
      // 当日 md
      let text = null;
      try { text = await App.store.read(this.path); } catch (e) { console.warn('[daily] 读取失败', e); }
      if (text) this.parse(text);

      // 常驻 Todo.md
      let todoText = null;
      try { todoText = await App.store.read(TODO_FILE); } catch (e) { console.warn('[daily] Todo.md 读取失败', e); }
      if (todoText == null) {
        const tpl = '# 常驻待办\n\n> 这个文件不随日期变化。\n\n- [ ] 今天先看一眼 Todo.md\n';
        try { await App.store.write(TODO_FILE, tpl); } catch (e) { /* ignore */ }
        todoText = tpl;
      }
      this.parsePersist(todoText || '');

      this.renderTodo();
      this.applyNotesMode(this.notesMode);
      this.setBadge('已同步');
      this.pendingSave = false;
      this.pendingPersist = false;
    },

    parse(text) {
      this.todo = [];
      const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
      let section = '';
      let notesLines = [];
      let started = false;
      lines.forEach((line) => {
        const h = line.match(/^##\s+(.+?)\s*$/);
        if (h) {
          const name = h[1].trim();
          // 只把「待办 / 笔记」当成结构分节，笔记内部的小标题照常保留
          if (/^待办/.test(name) || /^笔记/.test(name)) {
            section = name;
            if (/^笔记/.test(name)) started = true;
            return;
          }
        }
        if (/^待办/.test(section)) {
          const m = line.match(/^\s*[-*+]\s*\[([ xX])\]\s*(.*)$/);
          if (m && m[2].trim()) this.todo.push({ text: m[2].trim(), done: !!m[1].trim() });
          else {
            const plain = line.match(/^\s*[-*+]\s+(.*)$/);
            if (plain && plain[1].trim()) this.todo.push({ text: plain[1].trim(), done: false });
          }
        } else if (started) {
          notesLines.push(line);
        }
      });
      while (notesLines.length && !notesLines[0].trim()) notesLines.shift();
      while (notesLines.length && !notesLines[notesLines.length - 1].trim()) notesLines.pop();
      this.notes = notesLines.join('\n');
    },

    parsePersist(text) {
      this.persist = [];
      String(text).replace(/\r\n?/g, '\n').split('\n').forEach((line) => {
        if (/^#/.test(line.trim())) return;
        if (/^>/.test(line.trim())) return;
        const m = line.match(/^\s*[-*+]\s*\[([ xX])\]\s*(.*)$/);
        if (m && m[2].trim()) { this.persist.push({ text: m[2].trim(), done: !!m[1].trim() }); return; }
        const plain = line.match(/^\s*[-*+]\s+(.*)$/);
        if (plain && plain[1].trim()) this.persist.push({ text: plain[1].trim(), done: false });
      });
    },

    serialize() {
      const todoLines = this.todo.map((t) => '- [' + (t.done ? 'x' : ' ') + '] ' + t.text);
      return [
        '# ' + this.date,
        '',
        '## 待办',
        '',
        todoLines.join('\n'),
        '',
        '## 笔记',
        '',
        this.notes,
        '',
      ].join('\n');
    },

    serializePersist() {
      return [
        '# 常驻待办',
        '',
        '> 这个文件不随日期变化，左边「常驻」分组就是它。',
        '',
        this.persist.map((t) => '- [' + (t.done ? 'x' : ' ') + '] ' + t.text).join('\n'),
        '',
      ].join('\n');
    },

    /* ================= 保存 ================= */
    markDirty() {
      this.pendingSave = true;
      this.setBadge('待保存');
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => this.save(), 800);
    },

    markPersistDirty() {
      this.pendingPersist = true;
      clearTimeout(this.persistTimer);
      this.persistTimer = setTimeout(() => this.savePersist(), 700);
    },

    setBadge(text) {
      const el = document.getElementById('notesState');
      if (el) el.textContent = text;
    },

    async save(opts) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
      const content = this.serialize();
      this.pendingSave = false;
      this.setBadge('保存中…');
      try {
        await App.store.write(this.path, content);
        this.setBadge('已保存');
        if (!opts || !opts.silent) App.ui.setSaveFlag('已保存 ' + U.now());
      } catch (e) {
        this.pendingSave = true;
        this.setBadge('保存失败');
        U.toast('保存失败：' + e.message, 'error');
      }
    },

    async savePersist() {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
      this.pendingPersist = false;
      try {
        await App.store.write(TODO_FILE, this.serializePersist());
        App.ui.setSaveFlag('Todo.md 已保存');
      } catch (e) {
        U.toast('Todo.md 保存失败：' + e.message, 'error');
      }
    },

    flush() {
      if (this.pendingSave || this.saveTimer) {
        const content = this.serialize();
        if (!App.store.beaconWrite(this.path, content)) {
          try { localStorage.setItem('index.fs.' + this.path, content); } catch (e) {}
        }
      }
      if (this.pendingPersist || this.persistTimer) {
        const content = this.serializePersist();
        if (!App.store.beaconWrite(TODO_FILE, content)) {
          try { localStorage.setItem('index.fs.' + TODO_FILE, content); } catch (e) {}
        }
      }
    },

    /* ================= 待办操作 ================= */
    addTodo(text, scope) {
      if (scope === 'persist') {
        this.persist.push({ text: text, done: false });
        this.markPersistDirty();
      } else {
        this.todo.push({ text: text, done: false });
        this.markDirty();
      }
      this.renderTodo();
    },

    toggleTodo(scope, idx) {
      const arr = scope === 'persist' ? this.persist : this.todo;
      if (!arr[idx]) return;
      arr[idx].done = !arr[idx].done;
      if (scope === 'persist') this.markPersistDirty(); else this.markDirty();
      this.renderTodo();
    },

    editTodo(scope, idx, text) {
      const arr = scope === 'persist' ? this.persist : this.todo;
      if (!arr[idx]) return;
      arr[idx].text = text;
      if (scope === 'persist') this.markPersistDirty(); else this.markDirty();
    },

    removeTodo(scope, idx) {
      const arr = scope === 'persist' ? this.persist : this.todo;
      arr.splice(idx, 1);
      if (scope === 'persist') this.markPersistDirty(); else this.markDirty();
      this.renderTodo();
    },

    clearDone() {
      const before = this.todo.length + this.persist.length;
      this.todo = this.todo.filter((t) => !t.done);
      this.persist = this.persist.filter((t) => !t.done);
      this.markDirty();
      this.markPersistDirty();
      this.renderTodo();
      const after = this.todo.length + this.persist.length;
      if (before !== after) U.toast('已清理 ' + (before - after) + ' 条已完成', 'info');
    },

    renderTodo() {
      const list = document.getElementById('todoList');
      list.innerHTML = '';

      const group = (label, subLabel, arr, scope) => {
        list.appendChild(U.el('li', { class: 'todo-group' }, [
          U.el('span', { class: 'todo-group-name', text: label }),
          U.el('span', { class: 'todo-group-sub', text: subLabel }),
        ]));
        if (!arr.length) {
          list.appendChild(U.el('li', {
            class: 'todo-empty',
            text: scope === 'persist' ? '还没有常驻待办，输入时选「常驻」即可添加' : '今天还没有待办',
          }));
          return;
        }
        arr.forEach((t, idx) => list.appendChild(this.todoRow(t, scope, idx)));
      };

      group('常驻', 'Todo.md', this.persist, 'persist');
      group('今日', this.date + '.md', this.todo, 'daily');

      const pending = this.todo.filter((t) => !t.done).length + this.persist.filter((t) => !t.done).length;
      const badge = document.getElementById('todoCount');
      badge.textContent = String(pending);
      badge.title = '未完成 ' + pending + ' / 共 ' + (this.todo.length + this.persist.length) + '（含常驻）';
    },

    todoRow(t, scope, idx) {
      const row = U.el('li', { class: 'todo-item' + (t.done ? ' done' : '') + ' scope-' + scope }, [
        U.el('label', { class: 'todo-check' }, [
          U.el('input', { type: 'checkbox', checked: t.done, on: { change: () => this.toggleTodo(scope, idx) } }),
        ]),
        U.el('span', { class: 'todo-text', text: t.text, title: '双击可编辑' }),
        U.el('button', { class: 'todo-del', text: '×', title: '删除', on: { click: (e) => { e.stopPropagation(); this.removeTodo(scope, idx); } } }),
      ]);
      row.querySelector('.todo-text').addEventListener('dblclick', () => {
        const span = row.querySelector('.todo-text');
        const input = U.el('input', { class: 'todo-edit', value: t.text });
        span.replaceWith(input);
        input.focus();
        const commit = () => {
          this.editTodo(scope, idx, input.value.trim() || t.text);
          this.renderTodo();
        };
        input.addEventListener('blur', commit);
        input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); commit(); } });
      });
      return row;
    },

    /* ================= 笔记：所见即所得 ================= */
    splitBlocks(text) {
      const lines = String(text || '').split('\n');
      const blocks = [];
      let i = 0;
      while (i < lines.length) {
        if (!lines[i].trim()) { i++; continue; }
        const start = i;
        if (/^```/.test(lines[i])) {
          i++;
          while (i < lines.length && !/^```/.test(lines[i])) i++;
          i++;
        } else if (/^\$\$/.test(lines[i]) && !/\$\$$/.test(lines[i].slice(2))) {
          i++;
          while (i < lines.length && !/\$\$/.test(lines[i])) i++;
          i++;
        } else {
          i++;
          while (i < lines.length && lines[i].trim()) i++;
        }
        blocks.push({ start: start, end: i - 1, raw: lines.slice(start, i).join('\n') });
      }
      return blocks;
    },

    renderWys() {
      const wrap = document.getElementById('notesWys');
      if (!wrap) return;
      this.blocks = this.splitBlocks(this.notes);
      wrap.innerHTML = '';

      if (!this.blocks.length && this.editingIndex < 0) {
        const empty = U.el('div', {
          class: 'note-empty',
          text: '点击这里开始记笔记，支持 Markdown 与公式，自动保存到 ./pages/' + this.date + '.md',
        });
        empty.addEventListener('click', () => this.startNewBlock());
        wrap.appendChild(empty);
        return;
      }

      this.blocks.forEach((b, idx) => {
        if (this.editingIndex === idx) {
          wrap.appendChild(this.blockEditor(b.raw, idx));
        } else {
          const div = U.el('div', { class: 'note-block' });
          div.innerHTML = b.raw.trim() ? App.md.render(b.raw) : '<span class="note-placeholder">（空段落）</span>';
          div.addEventListener('click', (ev) => {
            if (ev.target.tagName === 'INPUT') return;
            this.startEdit(idx);
          });
          wrap.appendChild(div);
        }
      });

      if (this.editingIndex === this.blocks.length) {
        wrap.appendChild(this.blockEditor('', this.blocks.length));
      } else if (this.editingIndex < 0) {
        const add = U.el('div', { class: 'note-add', text: '＋ 新增段落' });
        add.addEventListener('click', (ev) => { ev.stopPropagation(); this.startNewBlock(); });
        wrap.appendChild(add);
      }
    },

    blockEditor(value, idx) {
      const ta = U.el('textarea', { class: 'note-block-editor', spellcheck: 'false' });
      ta.value = value;
      const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.max(28, ta.scrollHeight) + 'px'; };
      ta.addEventListener('input', fit);
      ta.addEventListener('blur', () => {
        if (ta.dataset.done) return;
        ta.dataset.done = '1';
        this.commitBlock(idx, ta.value);
      });
      ta.addEventListener('keydown', (ev) => {
        if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
          ev.preventDefault();
          if (ta.dataset.done) return;
          ta.dataset.done = '1';
          this.commitBlock(idx, ta.value);
        }
        if (ev.key === 'Escape') {
          ev.preventDefault();
          if (ta.dataset.done) return;
          ta.dataset.done = '1';
          this.commitBlock(idx, ta.value);
        }
      });
      setTimeout(() => {
        ta.focus();
        ta.selectionStart = ta.selectionEnd = ta.value.length;
        fit();
      }, 0);
      return ta;
    },

    startEdit(idx) {
      if (this._committing) return;
      if (this.editingIndex >= 0) { this.renderWys(); return; }
      this.editingIndex = idx;
      this.renderWys();
    },

    startNewBlock() {
      if (this.editingIndex >= 0) return;
      this.editingIndex = this.splitBlocks(this.notes).length;
      this.renderWys();
    },

    commitBlock(idx, value) {
      if (this._committing) return;
      this._committing = true;
      const blocks = this.splitBlocks(this.notes);
      const lines = this.notes.split('\n');
      const clean = String(value || '').replace(/\s+$/, '');

      if (idx >= blocks.length) {
        const base = this.notes.replace(/\s+$/, '');
        this.notes = (base ? base + '\n\n' : '') + clean;
      } else {
        const b = blocks[idx];
        const newLines = clean ? clean.split('\n') : [];
        lines.splice(b.start, b.end - b.start + 1, ...newLines);
        this.notes = lines.join('\n');
      }
      this.notes = this.notes.replace(/\n{4,}/g, '\n\n\n').replace(/\s+$/, '');
      this.editingIndex = -1;
      const editor = document.getElementById('notesEditor');
      if (editor) editor.value = this.notes;
      this.markDirty();
      this.renderWys();
      this._committing = false;
    },
  };

  App.daily = daily;
})();
