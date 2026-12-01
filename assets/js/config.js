/* config.js —— 配置加载与保存
   优先级（逐层）：
   1) config.json 里的基础配置
   2) 浏览器 localStorage 里的本地修改（含用户填入的 API Key）
   3) 运行时内存中的改动（保存即写回 localStorage）
   安全约定：写入 config.json 时会把 apiKey / github token 之类的密钥全部剥离，
   它们只存在浏览器本地存储里。 */
(function () {
  'use strict';
  const App = (window.App = window.App || {});
  const U = App.util;
  const LS_KEY = 'index.config.v1';

  const DEFAULTS = {
    version: 1,
    ui: {
      tocDepth: 3,                       // 目录显示到第几级
      showTodos: true,                   // 历史字段（待办已改为折叠/展开），保留兼容
      selectionAI: true,                 // 中间页面划词 AI
      selectionMenuCount: 4,             // 划词菜单直接显示的个数，其余收进「⋯」
      builtinActions: { speak: true, search: true }, // 划词菜单里的「朗读」「搜索」
      leftOpen: false,                   // 左侧栏默认折叠
      rightOpen: false,                  // 右侧栏默认折叠
      leftWidth: 320,
      rightWidth: 400,
      theme: 'light',                    // light | dark | auto
      accent: '#2f6f73',
      notesMode: 'wysiwyg',              // wysiwyg | source
      mobileAiMode: 'split',             // 窄屏：split 上下分屏 | full AI 全屏
      mobileAiHeight: 0,                 // 窄屏分屏时 AI 的高度（px，0 = 用默认比例）
      defaultPageMode: 'pattern',        // pattern 按规则匹配 | file 固定打开一个文件
      defaultPagePattern: '{today}\\.html$', // 默认页规则（正则 + {today}/{time} 等占位符）
      defaultPageFile: '',               // 固定文件，例如 pages/index.html
      customCss: '',                     // 追加到页面的自定义样式
    },
    ai: {
      defaultModel: '',     // "providerId::model"
      systemPrompt: '你是我的学习助手。回答保持中文、结构清晰，必要时用 Markdown 分点说明。',
      stream: true,
      temperature: 0.6,
      maxTokens: 2048,
      providers: [
        {
          id: 'openai',
          name: 'OpenAI',
          type: 'openai-completions',
          baseUrl: 'https://api.openai.com/v1',
          apiKey: '',
          models: ['gpt-4o-mini', 'gpt-4o'],
        },
        {
          id: 'openai-responses',
          name: 'OpenAI Responses',
          type: 'openai-responses',
          baseUrl: 'https://api.openai.com/v1',
          apiKey: '',
          models: ['gpt-4o-mini'],
        },
        {
          id: 'claude',
          name: 'Claude',
          type: 'claude-messages',
          baseUrl: 'https://api.anthropic.com/v1',
          apiKey: '',
          models: ['claude-sonnet-4-5', 'claude-opus-4-5'],
        },
        {
          id: 'deepseek',
          name: 'DeepSeek（OpenAI 兼容）',
          type: 'openai-completions',
          baseUrl: 'https://api.deepseek.com/v1',
          apiKey: '',
          models: ['deepseek-chat', 'deepseek-reasoner'],
        },
      ],
    },
    /* 页面数据来源：部署到 GitHub Pages 时用 GitHub API 列 pages 目录 */
    source: {
      github: { owner: '', repo: '', branch: 'main', path: 'pages', token: '' },
    },
    prompts: [
      { id: 'p-translate', name: '翻译', enabled: true, prompt: '把下面的内容翻译成中文，保留专有名词，只输出译文：\n' },
      { id: 'p-explain', name: '解释', enabled: true, prompt: '用通俗的语言解释下面的内容，先给一句话结论，再分点展开：\n' },
      { id: 'p-summary', name: '总结', enabled: true, prompt: '把下面的内容总结成 5 条以内的要点：\n' },
      { id: 'p-outline', name: '列大纲', enabled: true, prompt: '根据下面的内容列一份结构化大纲，标注层级：\n' },
    ],
    selectionMenu: [
      { id: 's-translate', label: '翻译', enabled: true, prompt: '把选中的内容翻译成中文，只输出译文。' },
      { id: 's-explain', label: '解释', enabled: true, prompt: '解释选中的内容，先说结论，再给 2-3 条要点。' },
      { id: 's-grammar', label: '语法', enabled: true, prompt: '分析选中的句子结构并逐词解释。' },
      { id: 's-ask', label: '追问', enabled: true, prompt: '围绕选中的内容提出 3 个由浅入深的问题，并给出答案。' },
    ],
    /* 划词菜单里的「搜索」动作 */
    search: {
      engine: 'bing',
      openIn: 'panel',      // panel 浮动面板 | tab 新标签页
      engines: [
        { id: 'bing', name: '必应', url: 'https://www.bing.com/search?q={q}' },
        { id: 'google', name: 'Google', url: 'https://www.google.com/search?q={q}' },
        { id: 'baidu', name: '百度', url: 'https://www.baidu.com/s?wd={q}' },
        { id: 'sogou', name: '搜狗', url: 'https://www.sogou.com/web?query={q}' },
        { id: 'zhihu', name: '知乎', url: 'https://www.zhihu.com/search?type=content&q={q}' },
        { id: 'ddg', name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q={q}' },
      ],
    },
    tts: {
      mode: 'browser',      // browser | openai | custom
      browserVoice: '',
      rate: 1,
      openai: { providerId: 'openai', model: 'gpt-4o-mini-tts', voice: 'alloy' },
      customScript:
        '// 自定义语音：返回 Promise<string|Blob>（音频地址或二进制），或自行播放\n' +
        '// text 为待朗读文本，ctx.config 可读取 tts 配置\n' +
        '// 示例（火山 / 任意 TTS 服务）：\n' +
        '// const r = await fetch("https://your-tts/api", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text})});\n' +
        '// const b = await r.blob(); return URL.createObjectURL(b);\n' +
        'return null;',
    },
    pomodoro: {
      focus: 25, break: 5, longBreak: 15, longEvery: 4,
      autoStart: false, sound: true, visible: true,
      pos: { left: 20, bottom: 20 },
    },
    center: { homeUrl: '' },
  };

  /* 写进 config.json 前必须清掉的密钥字段 */
  const SCRUBBERS = [
    (o) => { ((o.ai && o.ai.providers) || []).forEach((p) => { if (p) p.apiKey = ''; }); },
    (o) => { if (o.source && o.source.github) o.source.github.token = ''; },
  ];

  const config = {
    data: null,
    fileHadSecrets: false,

    defaults() { return U.clone(DEFAULTS); },

    /* 按点路径读配置，例如 config.get('ui.selectionMenuCount') */
    get(path, fallback) {
      if (!config.data) return fallback;
      let cur = config.data;
      const keys = String(path || '').split('.');
      for (let i = 0; i < keys.length; i++) {
        if (cur == null) return fallback;
        cur = cur[keys[i]];
      }
      return cur === undefined || cur === null ? fallback : cur;
    },

    async load() {
      let merged = config.defaults();
      let fileCfg = null;
      try {
        const txt = await App.store.read('config.json');
        if (txt) fileCfg = JSON.parse(txt);
      } catch (e) {
        console.warn('[config] config.json 解析失败，使用默认配置', e);
      }
      const fileSecrets = !!(fileCfg && hasSecrets(fileCfg));
      if (fileCfg) merged = U.deepMerge(merged, fileCfg);
      config.fileHadSecrets = fileSecrets;

      let localCfg = null;
      try {
        const raw = localStorage.getItem(LS_KEY);
        if (raw) localCfg = JSON.parse(raw);
      } catch (e) { console.warn('[config] 本地配置解析失败', e); }
      if (localCfg) merged = U.deepMerge(merged, localCfg);

      config.data = merged;
      normalizeUi(config.data);
      if (fileSecrets) migrateFileSecrets();
      return merged;
    },

    save() {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(config.data));
        return true;
      } catch (e) {
        U.toast('本地保存失败：' + e.message, 'error');
        return false;
      }
    },

    /** 可以写入文件的副本：已剥离所有密钥 */
    fileSafeCopy() {
      const copy = U.clone(config.data);
      SCRUBBERS.forEach((fn) => { try { fn(copy); } catch (e) { /* ignore */ } });
      return copy;
    },

    hasAnyKey() { return hasSecrets(config.data); },

    async writeToFile() {
      if (App.store.mode === 'static') {
        throw new Error('当前是纯静态模式，无法写入 config.json；请用本地服务或选择本地文件夹');
      }
      await App.store.write('config.json', JSON.stringify(config.fileSafeCopy(), null, 2));
      config.fileHadSecrets = false;
    },

    reset() {
      localStorage.removeItem(LS_KEY);
      config.data = config.defaults();
      return config.data;
    },

    providers() { return (config.data.ai && config.data.ai.providers) || []; },

    provider(id) { return config.providers().find((p) => p.id === id) || null; },

    /** "providerId::model" -> {provider, model} */
    resolveModel(key) {
      const str = key || (config.data.ai && config.data.ai.defaultModel) || '';
      const parts = String(str).split('::');
      const provider = config.provider(parts[0]);
      const model = parts[1] || (provider && provider.models && provider.models[0]) || '';
      return { provider: provider, model: model, key: str };
    },

    allModels() {
      const out = [];
      config.providers().forEach((p) => {
        (p.models || []).forEach((m) => out.push({ provider: p, model: m, key: p.id + '::' + m, label: p.name + ' · ' + m }));
      });
      return out;
    },

    /* ---------- 提示词 / 划词动作 ---------- */
    enabledPrompts() {
      return (config.data.prompts || []).filter((p) => p && p.enabled !== false);
    },

    selectionItems() {
      return (config.data.selectionMenu || []).filter((s) => s && s.enabled !== false);
    },

    builtins() {
      const b = (config.data.ui && config.data.ui.builtinActions) || {};
      return { speak: b.speak !== false, search: b.search !== false };
    },

    searchEngines() { return (config.data.search && config.data.search.engines) || []; },

    searchEngine(id) {
      const list = config.searchEngines();
      const want = id || (config.data.search && config.data.search.engine);
      return list.find((e) => e.id === want) || list[0] || null;
    },

    buildSearchUrl(engine, query) {
      if (!engine) return '';
      return String(engine.url || '').replace(/\{q\}/g, encodeURIComponent(query || ''));
    },

    applyTheme() {
      const root = document.documentElement;
      const theme = config.data.ui.theme;
      let actual = theme;
      if (theme === 'auto') {
        actual = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      }
      document.body.dataset.theme = actual;
      root.style.setProperty('--accent', config.data.ui.accent || '#4a6cf7');

      // PWA 状态栏颜色跟着主题走
      const meta = document.getElementById('themeColorMeta');
      if (meta) {
        const accent = config.data.ui.accent || '#2f6f73';
        meta.setAttribute('content', actual === 'dark' ? '#14171c' : accent);
      }

      let tag = document.getElementById('custom-css-tag');
      if (!tag) {
        tag = document.createElement('style');
        tag.id = 'custom-css-tag';
        document.head.appendChild(tag);
      }
      tag.textContent = config.data.ui.customCss || '';
    },
  };

  /* 老配置平滑升级：占位符统一叫 {today}，补上默认页模式字段 */
  function normalizeUi(data) {
    const ui = data && data.ui;
    if (!ui) return;
    if (typeof ui.defaultPagePattern !== 'string' || !ui.defaultPagePattern.trim()) {
      ui.defaultPagePattern = '{today}\\.html$';
    } else if (ui.defaultPagePattern.indexOf('{date}') >= 0) {
      ui.defaultPagePattern = ui.defaultPagePattern.split('{date}').join('{today}');
    }
    if (ui.defaultPageMode !== 'file') ui.defaultPageMode = 'pattern';
    if (typeof ui.defaultPageFile !== 'string') ui.defaultPageFile = '';
  }

  function hasSecrets(cfg) {
    if (!cfg) return false;
    const provs = (cfg.ai && cfg.ai.providers) || [];
    if (provs.some((p) => p && p.apiKey && String(p.apiKey).trim())) return true;
    if (cfg.source && cfg.source.github && cfg.source.github.token && String(cfg.source.github.token).trim()) return true;
    return false;
  }

  /* config.json 里出现了明文密钥：先落到浏览器本地存储，再把文件里的明文擦掉 */
  function migrateFileSecrets() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(config.data)); } catch (e) { /* ignore */ }
    if (!App.store.persistent()) {
      U.toast('检测到 config.json 里有明文密钥，已只保留在浏览器本地（当前模式无法改写文件）', 'info', 5000);
      return;
    }
    setTimeout(async () => {
      try {
        await config.writeToFile();
        U.toast('已把 config.json 里的密钥迁移到浏览器本地，并清除文件中的明文', 'info', 4600);
      } catch (e) {
        console.warn('[config] 清除文件里的密钥失败', e);
      }
    }, 1500);
  }

  App.config = config;
})();