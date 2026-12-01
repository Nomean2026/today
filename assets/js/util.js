/* util.js —— 基础工具（无依赖） */
(function () {
  'use strict';
  const App = (window.App = window.App || {});
  const pad = (n) => String(n).padStart(2, '0');

  const util = {
    pad,
    qs(sel, root) { return (root || document).querySelector(sel); },
    qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); },

    el(tag, props, children) {
      const node = document.createElement(tag);
      if (props) {
        Object.keys(props).forEach((k) => {
          const v = props[k];
          if (v === undefined || v === null || v === false) return;
          if (k === 'class' || k === 'className') node.className = v;
          else if (k === 'text') node.textContent = v;
          else if (k === 'html') node.innerHTML = v;
          else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
          else if (k === 'on' && typeof v === 'object') {
            Object.keys(v).forEach((ev) => node.addEventListener(ev, v[ev]));
          } else if (k === 'data' && typeof v === 'object') {
            Object.keys(v).forEach((d) => { node.dataset[d] = v[d]; });
          } else if (k === 'value') node.value = v;
          else if (k === 'checked') node.checked = !!v;
          else node.setAttribute(k, v);
        });
      }
      if (children !== undefined && children !== null) {
        (Array.isArray(children) ? children : [children]).forEach((c) => {
          if (c === null || c === undefined || c === false) return;
          node.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
        });
      }
      return node;
    },

    /* ---------- 日期 ---------- */
    today(d) {
      const dt = d || new Date();
      return dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate());
    },
    now() {
      const d = new Date();
      return pad(d.getHours()) + ':' + pad(d.getMinutes());
    },
    nowFull() {
      const d = new Date();
      return util.today(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
    },

    /* ---------- 函数 ---------- */
    debounce(fn, wait) {
      let t = null;
      const wrapped = function (...args) {
        clearTimeout(t);
        t = setTimeout(() => fn.apply(this, args), wait);
      };
      wrapped.flush = function (...args) { clearTimeout(t); fn.apply(this, args); };
      return wrapped;
    },
    throttle(fn, wait) {
      let last = 0, timer = null;
      return function (...args) {
        const now = Date.now();
        const remain = wait - (now - last);
        if (remain <= 0) { last = now; fn.apply(this, args); }
        else if (!timer) {
          timer = setTimeout(() => { timer = null; last = Date.now(); fn.apply(this, args); }, remain);
        }
      };
    },
    clamp(v, min, max) { return Math.min(max, Math.max(min, v)); },
    uid(prefix) { return (prefix || 'id') + '-' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4); },
    hash(str) {
      let h = 2166136261;
      const s = String(str || '');
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
      return (h >>> 0).toString(36);
    },
    escapeHtml(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },
    /** 生成合法的文件名片段 */
    slug(text, max) {
      const limit = max || 24;
      let s = String(text || '')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/[\\/:*?"<>|#`]/g, '')
        .replace(/[（）()【】\[\]{}]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (s.length > limit) s = s.slice(0, limit);
      return s || '对话';
    },
    basename(p) { return String(p || '').split(/[\\/]/).filter(Boolean).pop() || ''; },
    dirname(p) {
      const parts = String(p || '').split(/[\\/]/);
      parts.pop();
      return parts.join('/');
    },
    ext(p) { const b = util.basename(p); const i = b.lastIndexOf('.'); return i < 0 ? '' : b.slice(i + 1).toLowerCase(); },

    /* ---------- 对象 ---------- */
    isPlainObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); },
    clone(v) { return JSON.parse(JSON.stringify(v)); },
    deepMerge(base, extra) {
      if (Array.isArray(extra)) return extra.slice();
      if (!util.isPlainObject(extra)) return extra === undefined ? base : extra;
      const out = util.isPlainObject(base) ? Object.assign({}, base) : {};
      Object.keys(extra).forEach((k) => {
        out[k] = util.deepMerge(out[k], extra[k]);
      });
      return out;
    },

    /* ---------- 提示 ---------- */
    toast(msg, type, ms) {
      const wrap = document.getElementById('toastWrap');
      if (!wrap) return;
      const node = document.createElement('div');
      node.className = 'toast ' + (type || 'info');
      node.textContent = msg;
      wrap.appendChild(node);
      setTimeout(() => {
        node.classList.add('out');
        setTimeout(() => node.remove(), 300);
      }, ms || 2600);
    },

    async copyText(text) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (e) {
        const ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
        ta.remove();
        return ok;
      }
    },

    download(filename, content, mime) {
      const blob = content instanceof Blob ? content : new Blob([content], { type: mime || 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    },

    fmtSize(n) {
      if (!n && n !== 0) return '';
      if (n < 1024) return n + ' B';
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
      return (n / 1024 / 1024).toFixed(1) + ' MB';
    },

    /* ---------- 简易事件总线 ---------- */
    on(evt, fn) { window.addEventListener('app:' + evt, fn); },
    emit(evt, detail) {
      window.dispatchEvent(new CustomEvent('app:' + evt, { detail: detail }));
    },
  };

  App.util = util;
})();
