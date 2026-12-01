/* md.js —— 轻量 Markdown 渲染器（离线、无依赖）
   支持：标题、段落、列表（含嵌套 / 任务列表）、表格、代码块（语法高亮）、
   行内代码、粗斜体、删除线、链接、图片、引用、分隔线、$…$ 与 $$…$$ 公式。 */
(function () {
  'use strict';
  const App = (window.App = window.App || {});
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  /* =========================================================
     代码高亮
     ========================================================= */
  const KEYWORDS = {
    js: ['const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'do', 'class', 'extends',
      'new', 'import', 'from', 'export', 'default', 'await', 'async', 'try', 'catch', 'finally', 'throw',
      'switch', 'case', 'break', 'continue', 'delete', 'typeof', 'instanceof', 'in', 'of', 'this', 'super',
      'null', 'undefined', 'true', 'false', 'yield', 'static', 'get', 'set'],
    py: ['def', 'class', 'return', 'if', 'elif', 'else', 'for', 'while', 'in', 'is', 'not', 'and', 'or',
      'import', 'from', 'as', 'with', 'try', 'except', 'finally', 'raise', 'pass', 'break', 'continue',
      'lambda', 'yield', 'global', 'nonlocal', 'assert', 'del', 'None', 'True', 'False', 'self', 'async', 'await'],
    ts: ['interface', 'type', 'enum', 'implements', 'public', 'private', 'protected', 'readonly', 'namespace',
      'declare', 'abstract', 'as', 'keyof', 'infer', 'let', 'const', 'function', 'return', 'class', 'new',
      'import', 'export', 'from', 'if', 'else', 'for', 'while', 'async', 'await', 'this', 'null', 'undefined',
      'true', 'false', 'extends', 'static'],
    go: ['package', 'import', 'func', 'var', 'const', 'type', 'struct', 'interface', 'map', 'chan', 'go',
      'defer', 'select', 'case', 'default', 'return', 'if', 'else', 'for', 'range', 'switch', 'nil', 'true', 'false'],
    rust: ['fn', 'let', 'mut', 'pub', 'impl', 'struct', 'enum', 'trait', 'use', 'mod', 'match', 'if', 'else',
      'for', 'while', 'loop', 'return', 'self', 'Self', 'crate', 'super', 'where', 'async', 'await', 'move',
      'ref', 'dyn', 'const', 'static', 'unsafe', 'true', 'false', 'Some', 'None', 'Ok', 'Err'],
    sql: ['select', 'from', 'where', 'join', 'inner', 'left', 'right', 'outer', 'on', 'group', 'by', 'order',
      'having', 'limit', 'offset', 'insert', 'into', 'values', 'update', 'set', 'delete', 'create', 'table',
      'alter', 'drop', 'and', 'or', 'not', 'null', 'as', 'distinct', 'union', 'all', 'case', 'when', 'then', 'end'],
    sh: ['if', 'then', 'else', 'elif', 'fi', 'for', 'while', 'do', 'done', 'case', 'esac', 'function', 'return',
      'echo', 'export', 'local', 'readonly', 'source', 'cd', 'sudo', 'python', 'pip', 'npm', 'git'],
    json: ['true', 'false', 'null'],
  };

  function highlight(code, lang) {
    const l = String(lang || '').toLowerCase();
    let kw = KEYWORDS[l];
    if (!kw) {
      if (/^(javascript|node|jsx)$/.test(l)) kw = KEYWORDS.js;
      else if (/^(typescript|tsx)$/.test(l)) kw = KEYWORDS.ts;
      else if (/^(python|py)$/.test(l)) kw = KEYWORDS.py;
      else if (/^(bash|shell|zsh|powershell|ps1|sh)$/.test(l)) kw = KEYWORDS.sh;
      else if (/^(golang)$/.test(l)) kw = KEYWORDS.go;
      else kw = KEYWORDS.js.concat(KEYWORDS.py).filter((v, idx, a) => a.indexOf(v) === idx);
    }
    const kwPart = kw.length ? kw.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') : '__(none)__';
    const isHashComment = /^(py|python|sh|bash|shell|zsh|yaml|yml|rb|ruby|toml|ini|conf|powershell|ps1)$/.test(l);
    const re = new RegExp(
      '(?<com>' + (isHashComment ? '#[^\\n]*' : '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/') + ')' +
      '|(?<str>"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|`(?:\\\\.|[^`\\\\])*`)' +
      '|(?<num>\\b\\d+(?:\\.\\d+)?[a-zA-Z%]*\\b)' +
      '|(?<kw>\\b(?:' + kwPart + ')\\b)' +
      '|(?<tag><[a-zA-Z][\\w:-]*)',
      'g'
    );
    let out = '', last = 0, m;
    while ((m = re.exec(code)) !== null) {
      out += esc(code.slice(last, m.index));
      const g = m.groups || {};
      if (g.com) out += '<span class="tk-com">' + esc(m[0]) + '</span>';
      else if (g.str) out += '<span class="tk-str">' + esc(m[0]) + '</span>';
      else if (g.num) out += '<span class="tk-num">' + esc(m[0]) + '</span>';
      else if (g.kw) out += '<span class="tk-kw">' + esc(m[0]) + '</span>';
      else if (g.tag) out += '<span class="tk-tag">' + esc(m[0]) + '</span>';
      else out += esc(m[0]);
      last = re.lastIndex;
      if (re.lastIndex === m.index) re.lastIndex++;
    }
    out += esc(code.slice(last));
    return out;
  }

  /* =========================================================
     公式（迷你 TeX → HTML）
     ========================================================= */
  const SYMBOLS = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ',
    eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ',
    pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
    cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
    odot: '⊙', otimes: '⊗', oplus: '⊕', bigcup: '⋃', bigcap: '⋂', setminus: '∖',
    approx: '≈', equiv: '≡', sim: '∼', propto: '∝', infty: '∞', partial: '∂', nabla: '∇',
    to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔', Rightarrow: '⇒', Leftarrow: '⇐',
    mapsto: '↦', uparrow: '↑', downarrow: '↓',
    in: '∈', notin: '∉', ni: '∋', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇',
    cup: '∪', cap: '∩', emptyset: '∅', forall: '∀', exists: '∃', neg: '¬', land: '∧', lor: '∨',
    sum: '∑', prod: '∏', int: '∫', oint: '∮', lim: 'lim', log: 'log', ln: 'ln', lg: 'lg',
    sin: 'sin', cos: 'cos', tan: 'tan', cot: 'cot', sec: 'sec', csc: 'csc',
    arcsin: 'arcsin', arccos: 'arccos', arctan: 'arctan', sinh: 'sinh', cosh: 'cosh', tanh: 'tanh',
    max: 'max', min: 'min', sup: 'sup', inf: 'inf', det: 'det', dim: 'dim', ker: 'ker',
    ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱', prime: '′', degree: '°', angle: '∠',
    perp: '⊥', parallel: '∥', therefore: '∴', because: '∵',
    lbrace: '{', rbrace: '}', langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉',
    vert: '|', Vert: '‖', '%': '%', '$': '$', '#': '#', '&': '&', '_': '_', '{': '{', '}': '}',
  };

  function texToHtml(src) {
    const s = String(src == null ? '' : src).replace(/\r/g, '');
    let i = 0;

    const readGroup = () => {
      while (i < s.length && s[i] === ' ') i++;
      if (s[i] === '{') {
        let depth = 0;
        const start = i + 1;
        while (i < s.length) {
          if (s[i] === '{') depth++;
          else if (s[i] === '}') {
            depth--;
            if (depth === 0) { const inner = s.slice(start, i); i++; return inner; }
          } else if (s[i] === '\\') { i++; }
          i++;
        }
        return s.slice(start);
      }
      if (s[i] === '\\') {
        const m = /^\\[a-zA-Z]+/.exec(s.slice(i));
        if (m) { i += m[0].length; return m[0]; }
        const one = s.slice(i, i + 2);
        i += 2;
        return one;
      }
      if (i < s.length) { const c = s[i]; i++; return c; }
      return '';
    };

    const frac = (a, b) => '<span class="m-frac"><span class="m-num">' + texToHtml(a) + '</span>' +
      '<span class="m-den">' + texToHtml(b) + '</span></span>';
    const sqrt = (a) => '<span class="m-sqrt"><span class="m-rad">√</span>' +
      '<span class="m-radicand">' + texToHtml(a) + '</span></span>';

    let out = '';
    while (i < s.length) {
      const ch = s[i];
      if (ch === '\\') {
        const rest = s.slice(i);
        const m = /^\\([a-zA-Z]+|.)/.exec(rest);
        if (!m) { i++; continue; }
        i += m[0].length;
        const name = m[1];
        if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
          out += frac(readGroup(), readGroup());
        } else if (name === 'sqrt') {
          out += sqrt(readGroup());
        } else if (name === 'text' || name === 'mathrm' || name === 'mbox' || name === 'operatorname') {
          out += '<span class="m-text">' + esc(readGroup()) + '</span>';
        } else if (name === 'mathbf') {
          out += '<span class="m-bold">' + texToHtml(readGroup()) + '</span>';
        } else if (name === 'left' || name === 'right') {
          const d = s[i] || '';
          i++;
          if (d && d !== '.') out += esc(d);
        } else if (name === 'begin' || name === 'end') {
          readGroup();
        } else if (SYMBOLS[name] !== undefined) {
          const fns = ['lim', 'log', 'ln', 'lg', 'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
            'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'max', 'min', 'sup', 'inf', 'det', 'dim'];
          if (fns.indexOf(name) >= 0) out += '<span class="m-fn">' + SYMBOLS[name] + '</span>';
          else if (name === 'sum' || name === 'prod' || name === 'int' || name === 'oint') {
            out += '<span class="m-bigop">' + SYMBOLS[name] + '</span>';
          } else if (name === 'quad' || name === 'qquad') {
            out += '<span class="m-space"></span>';
          } else out += SYMBOLS[name];
        } else if (name === ',' || name === ';' || name === ':' || name === '!' || name === ' ') {
          if (name === ' ') out += ' ';
        } else {
          out += '<span class="m-text">' + esc(name) + '</span>';
        }
        continue;
      }
      if (ch === '^' || ch === '_') {
        i++;
        const g = readGroup();
        out += ch === '^' ? '<sup>' + texToHtml(g) + '</sup>' : '<sub>' + texToHtml(g) + '</sub>';
        continue;
      }
      if (ch === '{' || ch === '}') { i++; continue; }
      if (ch === '&') { out += ' '; i++; continue; }
      if (ch === '~') { out += '&nbsp;'; i++; continue; }
      if (/[a-zA-Z]/.test(ch)) {
        let word = ch;
        i++;
        while (i < s.length && /[a-zA-Z]/.test(s[i])) { word += s[i]; i++; }
        out += '<i>' + esc(word) + '</i>';
        continue;
      }
      if (ch === '-' && s[i + 1] === '-') { out += '–'; i += 2; continue; }
      out += esc(ch);
      i++;
    }
    return out;
  }

  /* =========================================================
     行内
     ========================================================= */
  function looksLikeMath(body) {
    if (!body || body.length > 160) return false;
    if (/^\s|\s$/.test(body)) return false;
    return /[\\^_{}]/.test(body) || /[=<>±≤≥∑∫√]/.test(body);
  }

  function inline(src) {
    let s = String(src == null ? '' : src);
    const slots = [];
    const put = (html) => {
      slots.push(html);
      return '\u0000S' + (slots.length - 1) + '\u0000';
    };
    // 行内代码
    s = s.replace(/`([^`]+)`/g, (m, c) => put('<code>' + esc(c) + '</code>'));
    // 行内公式 $$...$$（同一行内成对出现时按行内处理）
    s = s.replace(/\$\$([^$\n]+?)\$\$/g, (m, body) =>
      put('<span class="m-inline">' + texToHtml(body) + '</span>'));
    // 行内公式 $...$
    s = s.replace(/(^|[^$\\])\$([^$\n]+?)\$(?!\$)/g, (m, pre, body) => {
      if (!looksLikeMath(body)) return m;
      return pre + put('<span class="m-inline">' + texToHtml(body) + '</span>');
    });
    // 行内公式 \(...\)（模型常见的 LaTeX 写法）
    s = s.replace(/\\\(([^\n]*?)\\\)/g, (m, body) =>
      put('<span class="m-inline">' + texToHtml(body) + '</span>'));
    // 单行块公式 \[...\]
    s = s.replace(/\\\[([^\n]*?)\\\]/g, (m, body) =>
      put('<span class="m-inline">' + texToHtml(body) + '</span>'));
    s = esc(s);
    // 图片 / 链接
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (m, alt, url, title) =>
      '<img src="' + url + '" alt="' + alt + '"' + (title ? ' title="' + title + '"' : '') + ' loading="lazy">');
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (m, txt, url, title) =>
      '<a href="' + url + '" target="_blank" rel="noopener"' + (title ? ' title="' + title + '"' : '') + '>' + txt + '</a>');
    s = s.replace(/(^|\s)(https?:\/\/[^\s<]+)/g, (m, pre, url) => pre + '<a href="' + url + '" target="_blank" rel="noopener">' + url + '</a>');
    // 强调
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\*([^*\s][^*]*)\*/g, '<em>$1</em>');
    s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^\w])_([^_\s][^_]*)_/g, (m, pre, txt) => pre + '<em>' + txt + '</em>');
    // 还原占位
    s = s.replace(/\u0000S(\d+)\u0000/g, (m, idx) => slots[+idx]);
    return s;
  }

  /* =========================================================
     块级
     ========================================================= */
  const isBlockStart = (line) =>
    /^```/.test(line) || /^\$\$/.test(line) || /^\\\[/.test(line) ||
    /^#{1,6}\s+/.test(line) ||
    /^>\s?/.test(line) ||
    /^(\*\s*){3,}$/.test(line) || /^-{3,}$/.test(line) || /^_{3,}$/.test(line) ||
    /^\s*([-*+]|\d+\.)\s+/.test(line) ||
    /^\s*\|/.test(line);

  function splitRow(line) {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|')) s = s.slice(0, -1);
    return s.split('|').map((c) => c.trim());
  }

  function parseList(lines, start) {
    const baseIndent = lines[start].match(/^\s*/)[0].length;
    const ordered = /^\s*\d+\.\s+/.test(lines[start]);
    const items = [];
    let i = start;
    while (i < lines.length) {
      const m = lines[i].match(/^\s*([-*+]|\d+\.)\s+(.*)$/);
      if (!m) break;
      const ind = lines[i].match(/^\s*/)[0].length;
      if (ind < baseIndent) break;
      if (ind > baseIndent + 1) {
        const sub = parseList(lines, i);
        if (items.length) items[items.length - 1].sub = sub.html;
        i = sub.next;
        continue;
      }
      let text = m[2];
      let prefix = '';
      const task = /^\[([ xX])\]\s/.exec(text);
      if (task) {
        text = text.slice(task[0].length);
        prefix = '<input type="checkbox" disabled' + (task[1].trim() ? ' checked' : '') + '> ';
      }
      items.push({ html: prefix + inline(text), sub: '' });
      i++;
    }
    const tag = ordered ? 'ol' : 'ul';
    return {
      html: '<' + tag + '>' + items.map((it) => '<li>' + it.html + (it.sub || '') + '</li>').join('') + '</' + tag + '>',
      next: i,
    };
  }

  function render(src) {
    const lines = String(src == null ? '' : src).replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      if (!line.trim()) { i++; continue; }

      // 代码块
      if (/^```/.test(line)) {
        const lang = line.replace(/^```/, '').trim();
        const buf = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i])) { buf.push(lines[i]); i++; }
        i++;
        out.push('<pre class="md-code"><code class="lang-' + esc(lang || 'text') + '">' +
          highlight(buf.join('\n'), lang) + '</code></pre>');
        continue;
      }

      // 块公式 $$...$$
      if (/^\$\$/.test(line)) {
        const first = line.replace(/^\$\$/, '');
        if (/\$\$$/.test(first) && first.trim().length > 0) {
          out.push('<div class="md-math">' + texToHtml(first.replace(/\$\$$/, '')) + '</div>');
          i++;
          continue;
        }
        const buf = first ? [first] : [];
        i++;
        while (i < lines.length && !/\$\$/.test(lines[i])) { buf.push(lines[i]); i++; }
        if (i < lines.length) {
          buf.push(lines[i].replace(/\$\$.*$/, ''));
          i++;
        }
        out.push('<div class="md-math">' + texToHtml(buf.join('\n')) + '</div>');
        continue;
      }

      // 块公式 \[...\]
      if (/^\\\[/.test(line)) {
        const first = line.replace(/^\\\[/, '');
        if (/\\\]/.test(first) && first.replace(/\\\].*$/, '').trim().length > 0) {
          out.push('<div class="md-math">' + texToHtml(first.replace(/\\\].*$/, '')) + '</div>');
          i++;
          continue;
        }
        const buf = first.trim() ? [first] : [];
        i++;
        while (i < lines.length && !/\\\]/.test(lines[i])) { buf.push(lines[i]); i++; }
        if (i < lines.length) {
          buf.push(lines[i].replace(/\\\].*$/, ''));
          i++;
        }
        out.push('<div class="md-math">' + texToHtml(buf.join('\n')) + '</div>');
        continue;
      }

      // 标题
      const h = line.match(/^(#{1,6})\s+(.*)$/);
      if (h) {
        const lv = h[1].length;
        out.push('<h' + lv + '>' + inline(h[2].replace(/\s+#+\s*$/, '')) + '</h' + lv + '>');
        i++; continue;
      }

      // 分隔线
      if (/^(\*\s*){3,}$/.test(line) || /^-{3,}$/.test(line) || /^_{3,}$/.test(line)) {
        out.push('<hr>'); i++; continue;
      }

      // 引用
      if (/^>\s?/.test(line)) {
        const buf = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) {
          buf.push(lines[i].replace(/^>\s?/, ''));
          i++;
        }
        out.push('<blockquote>' + render(buf.join('\n')) + '</blockquote>');
        continue;
      }

      // 表格
      if (/\|/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
        const head = splitRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && /\|/.test(lines[i]) && lines[i].trim()) {
          rows.push(splitRow(lines[i]));
          i++;
        }
        let t = '<div class="md-table-wrap"><table class="md-table"><thead><tr>';
        t += head.map((c) => '<th>' + inline(c) + '</th>').join('');
        t += '</tr></thead><tbody>';
        rows.forEach((r) => {
          t += '<tr>' + head.map((_, idx) => '<td>' + inline(r[idx] || '') + '</td>').join('') + '</tr>';
        });
        t += '</tbody></table></div>';
        out.push(t);
        continue;
      }

      // 列表
      if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
        const r = parseList(lines, i);
        out.push(r.html);
        i = r.next;
        continue;
      }

      // 段落
      const buf = [];
      while (i < lines.length && lines[i].trim() && !(buf.length && isBlockStart(lines[i]))) {
        buf.push(lines[i]);
        i++;
      }
      out.push('<p>' + inline(buf.join(' ')) + '</p>');
    }
    return out.join('\n');
  }

  App.md = {
    render: render,
    inline: inline,
    highlight: highlight,
    texToHtml: texToHtml,
  };
})();
