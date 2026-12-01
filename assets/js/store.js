/* store.js —— 文件读写层
   三种模式（init 时自动判定）：
     server  本地 server.py 提供 /api 接口（可读写磁盘、列目录）
     dir     浏览器「选择本地文件夹」授权（File System Access），部署到 GitHub Pages 也能真正落盘
     static  纯静态打开：读用 fetch / GitHub API，写入落到 localStorage 并可导出
   判定顺序：/api/ping 通 → server；有目录句柄且已授权 → dir；否则 static。 */
(function () {
  'use strict';
  const App = (window.App = window.App || {});
  const U = App.util;
  const API = './api';
  const CACHE = 'index.fs.';       // 静态模式下的文件内容缓存
  const DIRTY = 'index.fs.dirty';  // 尚未写回磁盘的文件列表

  /* ---------- IndexedDB：存目录句柄（FileSystemHandle 可直接结构化克隆） ---------- */
  const idb = {
    _db: null,
    db() {
      if (this._db) return Promise.resolve(this._db);
      return new Promise((res, rej) => {
        let req;
        try { req = indexedDB.open('index-workspace', 1); } catch (e) { rej(e); return; }
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        };
        req.onsuccess = () => { idb._db = req.result; res(idb._db); };
        req.onerror = () => rej(req.error);
      });
    },
    async get(k) {
      try {
        const db = await this.db();
        return await new Promise((res, rej) => {
          const tx = db.transaction('kv', 'readonly');
          const r = tx.objectStore('kv').get(k);
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
      } catch (e) { return null; }
    },
    async set(k, v) {
      const db = await this.db();
      return await new Promise((res, rej) => {
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(v, k);
        tx.oncomplete = () => res(true);
        tx.onerror = () => rej(tx.error);
      });
    },
    async del(k) {
      try {
        const db = await this.db();
        await new Promise((res, rej) => {
          const tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').delete(k);
          tx.oncomplete = () => res(true);
          tx.onerror = () => rej(tx.error);
        });
      } catch (e) { /* ignore */ }
    },
  };

  const splitPath = (p) => String(p == null ? '' : p)
    .replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '')
    .split('/').filter((s) => s && s !== '.');

  const joinPath = (dir, name) => (dir ? dir.replace(/\/+$/, '') + '/' + name : name);

  const store = {
    mode: 'static',
    dirHandle: null,
    dirName: '',
    dirPerm: 'unknown',   // granted | prompt | denied

    /* ---------- 能力判断 ---------- */
    supportsDir() { return typeof window.showDirectoryPicker === 'function'; },
    persistent() { return this.mode === 'server' || this.mode === 'dir'; },
    modeLabel() {
      if (this.mode === 'server') return '本地服务';
      if (this.mode === 'dir') return '本地文件夹（' + (this.dirName || '已授权') + '）';
      return '浏览器缓存';
    },

    async ping() {
      try {
        const r = await fetch(API + '/ping', { cache: 'no-store' });
        if (!r.ok) return false;
        const j = await r.json();
        return !!(j && j.ok);
      } catch (e) { return false; }
    },

    async init() {
      this.mode = (await this.ping()) ? 'server' : 'static';
      if (this.mode === 'static') await this.restoreDir();
      return this.mode;
    },

    /* ---------- 目录授权（dir 模式） ---------- */
    async restoreDir() {
      const saved = await idb.get('root');
      if (!saved || !saved.name) return false;
      this.dirHandle = saved;
      this.dirName = saved.name;
      try {
        this.dirPerm = await saved.queryPermission({ mode: 'readwrite' });
      } catch (e) { this.dirPerm = 'prompt'; }
      if (this.dirPerm === 'granted') { this.mode = 'dir'; return true; }
      return false;
    },

    /** 必须由用户手势触发 */
    async pickDir() {
      if (!this.supportsDir()) {
        throw new Error('当前浏览器不支持选择文件夹（请用 Chrome / Edge 桌面版）');
      }
      const handle = await window.showDirectoryPicker({ id: 'index-workspace', mode: 'readwrite' });
      const perm = await handle.requestPermission({ mode: 'readwrite' });
      if (perm !== 'granted') throw new Error('没有拿到写入权限');
      this.dirHandle = handle;
      this.dirName = handle.name;
      this.dirPerm = 'granted';
      this.mode = 'dir';
      await idb.set('root', handle);
      return handle.name;
    },

    /** 刷新后权限会退回 prompt，需要一次点击重新授权 */
    async reauthorize() {
      if (!this.dirHandle) await this.restoreDir();
      if (!this.dirHandle) throw new Error('还没有选过文件夹');
      const perm = await this.dirHandle.requestPermission({ mode: 'readwrite' });
      this.dirPerm = perm;
      if (perm !== 'granted') throw new Error('授权被拒绝');
      this.mode = 'dir';
      return true;
    },

    async forgetDir() {
      this.dirHandle = null;
      this.dirName = '';
      this.dirPerm = 'unknown';
      await idb.del('root');
      this.mode = (await this.ping()) ? 'server' : 'static';
    },

    /* ---------- 目录句柄解析 ---------- */
    async _resolveDir(path, create) {
      const parts = splitPath(path);
      let dir = this.dirHandle;
      if (!dir) throw new Error('还没有选择本地文件夹');
      for (let i = 0; i < parts.length - 1; i++) {
        dir = await dir.getDirectoryHandle(parts[i], { create: !!create });
      }
      return { dir: dir, name: parts[parts.length - 1] || '' };
    },

    async _dirRead(path) {
      const r = await this._resolveDir(path, false);
      const fh = await r.dir.getFileHandle(r.name, { create: false });
      const f = await fh.getFile();
      return await f.text();
    },

    async _dirWrite(path, content) {
      const r = await this._resolveDir(path, true);
      const fh = await r.dir.getFileHandle(r.name, { create: true });
      const w = await fh.createWritable();
      await w.write(content);
      await w.close();
      return true;
    },

    async _dirList(path) {
      let dir = this.dirHandle;
      if (!dir) throw new Error('还没有选择本地文件夹');
      const parts = splitPath(path);
      for (const p of parts) dir = await dir.getDirectoryHandle(p, { create: false });
      const base = parts.join('/');
      const out = [];
      for await (const entry of dir.values()) {
        if (entry.name.startsWith('.') || entry.name === 'manifest.json') continue;
        const item = { name: entry.name, path: joinPath(base, entry.name) };
        if (entry.kind === 'directory') {
          item.type = 'dir';
        } else {
          item.type = 'file';
          try {
            const f = await entry.getFile();
            item.size = f.size;
            item.mtime = f.lastModified;
          } catch (e) { /* ignore */ }
        }
        out.push(item);
      }
      return out;
    },

    /* ---------- GitHub（静态模式下列目录） ---------- */
    githubCfg() {
      const src = (App.config && App.config.data && App.config.data.source) || {};
      const g = Object.assign({}, src.github || {});
      const gs = guessGithubPages();
      if (!g.owner && gs.owner) g.owner = gs.owner;
      if (!g.repo && gs.repo) g.repo = gs.repo;
      if (!g.branch) g.branch = 'main';
      if (!g.path) g.path = 'pages';
      return g;
    },

    async _githubList(path) {
      const g = this.githubCfg();
      if (!g.owner || !g.repo) return null;
      const rel = splitPath(path).join('/');
      const branch = g.branch || 'main';
      const memoKey = 'index.gh.' + g.owner + '/' + g.repo + '@' + branch + '/' + rel;
      try {
        const memo = sessionStorage.getItem(memoKey);
        if (memo) {
          const j = JSON.parse(memo);
          if (j && j.t && Date.now() - j.t < 120000) return j.v;
        }
      } catch (e) { /* ignore */ }

      const url = 'https://api.github.com/repos/' + encodeURIComponent(g.owner) + '/' + encodeURIComponent(g.repo) +
        '/contents/' + rel.split('/').map(encodeURIComponent).join('/') +
        '?ref=' + encodeURIComponent(branch);
      const headers = { Accept: 'application/vnd.github+json' };
      if (g.token) headers.Authorization = 'Bearer ' + g.token;
      const r = await fetch(url, { headers: headers, cache: 'no-store' });
      if (r.status === 404) return [];
      if (!r.ok) {
        throw new Error('GitHub 目录读取失败 HTTP ' + r.status +
          (r.status === 403 ? '（匿名 API 可能被限流，可在设置里填只读 Token）' : ''));
      }
      const arr = await r.json();
      if (!Array.isArray(arr)) return null;
      const list = arr
        .filter((e) => e && e.name && !e.name.startsWith('.'))
        .map((e) => ({
          name: e.name,
          path: e.path || joinPath(rel, e.name),
          type: e.type === 'dir' ? 'dir' : 'file',
          size: e.size,
          mtime: undefined,
        }));
      try { sessionStorage.setItem(memoKey, JSON.stringify({ t: Date.now(), v: list })); } catch (e) { /* ignore */ }
      return list;
    },

    /* ---------- 目录列表 ---------- */
    async list(path) {
      const p = splitPath(path).join('/');
      if (this.mode === 'server') {
        const r = await fetch(API + '/list?path=' + encodeURIComponent(p), { cache: 'no-store' });
        if (!r.ok) throw new Error('目录读取失败（' + r.status + '）');
        const j = await r.json();
        return (j.entries || []).map((e) => ({
          name: e.name, path: e.path, type: e.type, size: e.size, mtime: e.mtime,
        }));
      }
      if (this.mode === 'dir') return await this._dirList(p);

      // 静态模式：GitHub → index.json → manifest.json → 目录页解析
      try {
        const gh = await this._githubList(p);
        if (gh) return gh;
      } catch (e) { console.warn('[store] GitHub 目录读取失败', e); }

      for (const name of ['index.json', 'manifest.json']) {
        try {
          const r = await fetch('./' + joinPath(p, name), { cache: 'no-store' });
          if (!r.ok) continue;
          const j = await r.json();
          const arr = Array.isArray(j) ? j : (j.entries || []);
          if (!arr.length) continue;
          return arr.map((e) => {
            const item = typeof e === 'string' ? { name: e } : e;
            return {
              name: item.name,
              path: item.path || joinPath(p, item.name),
              type: item.type || (/\/$/.test(item.name) ? 'dir' : 'file'),
              size: item.size, mtime: item.mtime,
            };
          });
        } catch (e) { /* ignore */ }
      }

      // python http.server 之类的目录索引页
      try {
        const r = await fetch('./' + p + '/', { cache: 'no-store' });
        if (!r.ok) return [];
        const text = await r.text();
        const found = [];
        const re = /href\s*=\s*["']([^"'#?]+)["']/gi;
        let m;
        while ((m = re.exec(text))) {
          let href = m[1];
          try { href = decodeURIComponent(href); } catch (e) { /* ignore */ }
          const name = href.replace(/\/$/, '').split('/').pop();
          if (!name || name === '..' || name.startsWith('.')) continue;
          if (found.some((f) => f.name === name)) continue;
          found.push({ name: name, path: joinPath(p, name), type: /\/$/.test(href) ? 'dir' : 'file' });
        }
        return found;
      } catch (e) {
        return [];
      }
    },

    /* ---------- 读文件 ---------- */
    async read(path) {
      if (this.mode === 'server') {
        const r = await fetch(API + '/file?path=' + encodeURIComponent(path), { cache: 'no-store' });
        if (r.status === 404) return null;
        if (!r.ok) throw new Error('读取失败（' + r.status + '）：' + path);
        return await r.text();
      }
      if (this.mode === 'dir') {
        try { return await this._dirRead(path); }
        catch (e) { if (e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return null; throw e; }
      }
      const cached = localStorage.getItem(CACHE + path);
      if (cached !== null) return cached;
      try {
        const r = await fetch('./' + splitPath(path).join('/'), { cache: 'no-store' });
        if (!r.ok) return null;
        return await r.text();
      } catch (e) {
        return null;
      }
    },

    /* ---------- 写文件 ---------- */
    async write(path, content) {
      if (this.mode === 'server') {
        const r = await fetch(API + '/file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: path, content: content }),
        });
        if (!r.ok) throw new Error('写入失败（' + r.status + '）：' + path);
        App.ui && App.ui.setSaveFlag && App.ui.setSaveFlag('已保存 ' + U.now());
        return true;
      }
      if (this.mode === 'dir') {
        await this._dirWrite(path, content);
        localStorage.setItem(CACHE + path, content);
        App.ui && App.ui.setSaveFlag && App.ui.setSaveFlag('已写入授权文件夹 ' + U.now());
        return true;
      }
      localStorage.setItem(CACHE + path, content);
      const dirty = this.dirtyList();
      if (!dirty.includes(path)) { dirty.push(path); localStorage.setItem(DIRTY, JSON.stringify(dirty)); }
      App.ui && App.ui.setSaveFlag && App.ui.setSaveFlag('已存本地缓存');
      return true;
    },

    dirtyList() {
      try { return JSON.parse(localStorage.getItem(DIRTY) || '[]'); } catch (e) { return []; }
    },
    markClean(path) {
      const dirty = this.dirtyList().filter((p) => p !== path);
      localStorage.setItem(DIRTY, JSON.stringify(dirty));
    },

    async move(from, to) {
      if (this.mode === 'server') {
        const r = await fetch(API + '/move', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: from, to: to }),
        });
        if (!r.ok) throw new Error('重命名失败（' + r.status + '）');
        return true;
      }
      if (this.mode === 'dir') {
        const text = await this.read(from);
        if (text === null) throw new Error('源文件不存在：' + from);
        await this._dirWrite(to, text);
        await this.remove(from);
        return true;
      }
      const data = localStorage.getItem(CACHE + from);
      if (data !== null) {
        localStorage.setItem(CACHE + to, data);
        localStorage.removeItem(CACHE + from);
        const dirty = this.dirtyList().map((p) => (p === from ? to : p));
        localStorage.setItem(DIRTY, JSON.stringify(dirty));
      }
      return true;
    },

    async remove(path) {
      if (this.mode === 'server') {
        const r = await fetch(API + '/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: path }),
        });
        if (!r.ok) throw new Error('删除失败（' + r.status + '）');
        return true;
      }
      if (this.mode === 'dir') {
        try {
          const r = await this._resolveDir(path, false);
          await r.dir.removeEntry(r.name);
        } catch (e) {
          if (!e || e.name !== 'NotFoundError') throw e;
        }
        localStorage.removeItem(CACHE + path);
        return true;
      }
      localStorage.removeItem(CACHE + path);
      localStorage.setItem(DIRTY, JSON.stringify(this.dirtyList().filter((p) => p !== path)));
      return true;
    },

    async mkdir(path) {
      if (this.mode === 'server') {
        const r = await fetch(API + '/mkdir', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: path }),
        });
        if (!r.ok) throw new Error('创建目录失败（' + r.status + '）');
        return true;
      }
      if (this.mode === 'dir') {
        let dir = this.dirHandle;
        for (const p of splitPath(path)) dir = await dir.getDirectoryHandle(p, { create: true });
        return true;
      }
      return false;
    },

    /** 页面卸载时，用 sendBeacon 兜底写入（仅 server 模式；dir 模式只能靠异步写） */
    beaconWrite(path, content) {
      if (this.mode !== 'server') return false;
      try {
        const blob = new Blob([JSON.stringify({ path: path, content: content })], { type: 'application/json' });
        return navigator.sendBeacon(API + '/file', blob);
      } catch (e) { return false; }
    },

    /** 导出静态模式下所有有改动的文件 */
    exportDirty() {
      const dirty = this.dirtyList();
      if (!dirty.length) { U.toast('没有待导出的文件', 'info'); return; }
      dirty.forEach((p, idx) => {
        const content = localStorage.getItem(CACHE + p);
        if (content == null) return;
        setTimeout(() => U.download(U.basename(p), content), idx * 250);
      });
      U.toast('已导出 ' + dirty.length + ' 个文件（放到对应目录即可）', 'success');
    },

    /** 把缓存里的文件一次性写进已授权的文件夹（迁移用） */
    async flushToDir() {
      if (this.mode !== 'dir') throw new Error('请先选择本地文件夹');
      const dirty = this.dirtyList();
      const targets = dirty.length ? dirty : Object.keys(localStorage)
        .filter((k) => k.startsWith(CACHE))
        .map((k) => k.slice(CACHE.length));
      let n = 0;
      for (const p of targets) {
        const content = localStorage.getItem(CACHE + p);
        if (content == null) continue;
        await this._dirWrite(p, content);
        this.markClean(p);
        n++;
      }
      U.toast(n ? ('已写入 ' + n + ' 个文件到文件夹') : '没有需要迁移的缓存文件', n ? 'success' : 'info');
      return n;
    },
  };

  /* 部署在 GitHub Pages 上时，从域名反推 owner / repo，省掉手填 */
  function guessGithubPages() {
    try {
      const host = location.hostname || '';
      if (!/\.github\.io$/i.test(host)) return {};
      const owner = host.split('.')[0];
      const first = location.pathname.split('/').filter(Boolean)[0] || '';
      const repo = first || (owner + '.github.io');
      return { owner: owner, repo: repo };
    } catch (e) { return {}; }
  }

  App.store = store;
  App.store.guessGithubPages = guessGithubPages;
  App.store.idb = idb;
})();
