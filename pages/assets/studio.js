/* =========================================================
   English Studio
   A single-lesson reader that keeps everything in the .md file.
   ========================================================= */
(function () {
"use strict";

/* ---------------------------------------------------------
   0. helpers
--------------------------------------------------------- */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9' -]/g, "").replace(/\s+/g, " ").trim();
const now = () => { const d = new Date(); const p = n => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes()); };
const debounce = (fn, ms) => { let t; return function () { clearTimeout(t); const a = arguments, c = this; t = setTimeout(() => fn.apply(c, a), ms); }; };
let toastTimer;
function toast(msg, ms) {
  const t = $("#toast"); if (!t) return;
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), ms || 2200);
}
function inline(s) {
  return esc(s)
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*([^*]+)\*/g, "<i>$1</i>");
}

/* ---------------------------------------------------------
   1. storage
--------------------------------------------------------- */
const KEY_LAST = "es.last";
const KEY_KEYS = "es.apikeys.v1";
const KEY_POMO = "es.pomo.v1";
const KEY_PREFS = "es.prefs.v1";

/* settings that belong to the reader, not to one lesson */
const PREF_KEYS = ["ai", "selectionMenu", "tts", "voice", "pomodoro", "features", "uiLang", "home"];

const LSget = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
const LSset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };

/* ---------------------------------------------------------
   2. app state
--------------------------------------------------------- */
const App = {
  name: "", text: "", meta: {}, lesson: null, config: {},
  notes: [], queries: [],
  state: { progress: {}, answers: {}, drafts: {}, updated: "" },
  handle: null, dirty: false, tab: "vocabulary", srcUrl: "", baseDir: ""
};
let apiKeys = LSget(KEY_KEYS, {});

function defaults() {
  return {
    theme: "paper",
    tabs: [
      { id: "vocabulary", label: "Vocabulary", color: "#b4532a" },
      { id: "reading", label: "Reading", color: "#3f6f4f" },
      { id: "listening", label: "Listening", color: "#b07d2b" },
      { id: "speaking", label: "Speaking", color: "#6b5aa6" },
      { id: "writing", label: "Writing", color: "#a63d3d" }
    ],
    features: { selectionAI: true, notes: true, pomodoro: true, shadowing: true, progress: true },
    voice: { rate: 1, female: "", male: "" },
    tts: { mode: "browser", rate: 1, openai: { providerId: "", model: "gpt-4o-mini-tts", voice: "alloy" }, customScript: "" },
    ai: {
      defaultModel: "", systemPrompt: "You are a concise English tutor. Answer in Chinese unless asked otherwise; keep Markdown light.",
      stream: true, temperature: 0.4, maxTokens: 800,
      providers: [
        { id: "openai", name: "OpenAI", type: "openai-completions", baseUrl: "https://api.openai.com/v1", models: ["gpt-4o-mini", "gpt-4o"], customHeaders: {} },
        { id: "deepseek", name: "DeepSeek", type: "openai-completions", baseUrl: "https://api.deepseek.com/v1", models: ["deepseek-chat"], customHeaders: {} },
        { id: "claude", name: "Claude", type: "claude-messages", baseUrl: "https://api.anthropic.com/v1", models: ["claude-sonnet-4-5"], customHeaders: {} }
      ]
    },
    selectionMenu: [
      { id: "translate", label: "Translate", prompt: "把选中的英文翻译成自然中文，只给译文，必要时补一句语气或用法提示。", enabled: true },
      { id: "explain", label: "Explain", prompt: "用中文讲解这段英文：结构、难点、为什么这样写。控制在 120 字内。", enabled: true },
      { id: "paraphrase", label: "Rewrite", prompt: "给出两个更自然的英文改写版本，并说明差别。", enabled: true },
      { id: "ask", label: "Ask", prompt: "", enabled: true }
    ],
    pomodoro: { focus: 25, break: 5, longBreak: 15, longEvery: 4, autoStart: false, countUp: false, visible: true },
    uiLang: "en",
    home: {
      auto: true,
      pattern: "pages/{date}/{date}-*.md",
      regex: "",
      fallback: "2026-12-01.md",
      github: "",
      branch: "main"
    }
  };
}
function mergeConfig(base, over) {
  const out = Object.assign({}, base);
  Object.keys(over || {}).forEach(k => {
    if (over[k] && typeof over[k] === "object" && !Array.isArray(over[k]) && base[k] && typeof base[k] === "object" && !Array.isArray(base[k])) {
      out[k] = mergeConfig(base[k], over[k]);
    } else if (over[k] !== undefined && over[k] !== null) out[k] = over[k];
  });
  return out;
}

/* reader-level settings live in localStorage so the gate and the
   settings panel work even when no lesson is open */
function prefsSlice() {
  const o = {};
  PREF_KEYS.forEach(k => { if (App.config && App.config[k] !== undefined) o[k] = App.config[k]; });
  return o;
}
function syncPrefs() { try { LSset(KEY_PREFS, prefsSlice()); } catch (e) { } }
function loadPrefs() { return LSget(KEY_PREFS, null); }
function applyPrefs(cfg) {
  const p = loadPrefs();
  if (!p) return cfg;
  const out = mergeConfig(cfg, {});
  const dft = defaults();
  PREF_KEYS.forEach(k => {
    const v = p[k];
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) { out[k] = v; return; }          /* selectionMenu must stay an array */
    if (typeof v !== "object") { out[k] = v; return; }     /* uiLang and friends */
    const d = dft[k];
    const base = (d && typeof d === "object" && !Array.isArray(d)) ? d : {};
    out[k] = mergeConfig(base, v);
  });
  return out;
}

/* ---------------------------------------------------------
   3. markdown parsing
--------------------------------------------------------- */
function splitH1(body) {
  const parts = { lesson: "", format: "", notes: "", state: "" };
  const lines = body.split(/\r?\n/);
  let cur = null, buf = [];
  const flush = () => {
    if (!cur) return;
    const t = cur.toLowerCase();
    if (t.indexOf("lesson") >= 0) parts.lesson = buf.join("\n");
    else if (t.indexOf("format") >= 0) parts.format = buf.join("\n");
    else if (t.indexOf("note") >= 0) parts.notes = buf.join("\n");
    else if (t.indexOf("state") >= 0) parts.state = buf.join("\n");
  };
  lines.forEach(l => {
    if (/^#\s+/.test(l) && !/^##/.test(l)) { flush(); cur = l.replace(/^#\s+/, ""); buf = []; }
    else if (cur) buf.push(l);
  });
  flush();
  return parts;
}
function splitH2(text) {
  const out = []; let cur = null; const buf = [];
  const push = () => { if (cur) out.push({ title: cur, body: buf.join("\n") }); };
  text.split(/\r?\n/).forEach(l => {
    if (/^##\s+/.test(l)) { push(); cur = l.replace(/^##\s+/, "").trim(); buf.length = 0; }
    else if (cur) buf.push(l);
  });
  push();
  return out;
}
function splitH3(text) {
  const out = []; let cur = null; const buf = [];
  const push = () => { if (cur !== null) out.push({ title: cur, body: buf.join("\n") }); };
  text.split(/\r?\n/).forEach(l => {
    if (/^###\s+/.test(l)) { push(); cur = l.replace(/^###\s+/, "").trim(); buf.length = 0; }
    else if (cur !== null) buf.push(l);
  });
  push();
  return out;
}
function paragraphs(text) {
  return text.split(/\r?\n\s*\r?\n/).map(s => s.trim()).filter(Boolean);
}
function bullets(body) {
  return body.split(/\r?\n/).filter(l => /^\s*-\s+/.test(l)).map(l => l.replace(/^\s*-\s+/, "").trim());
}
function kv(body) {
  const o = {};
  bullets(body).forEach(l => {
    const m = l.match(/^([A-Za-z\u4e00-\u9fa5][A-Za-z\u4e00-\u9fa5 \/]{0,14}):\s*(.*)$/);
    if (m) o[m[1].trim().toLowerCase()] = m[2].trim();
    else o["_" + Object.keys(o).length] = l;
  });
  return o;
}
function fence(text, lang) {
  const re = new RegExp("```" + lang + "\\s*\\n([\\s\\S]*?)```", "i");
  const m = text.match(re);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch (e) { console.warn("bad " + lang + " block", e.message); return null; }
}

function parseQuiz(body, prefix) {
  const items = []; let cur = null;
  body.split(/\r?\n/).forEach(raw => {
    const line = raw.trim();
    const head = line.match(/^\*\*(Q\d+)(?:\s*·\s*([^*]+?))?\*\*\s*(?:🔊\s*(.+))?$/);
    if (head) {
      cur = { id: prefix + ":" + head[1], no: head[1], type: (head[2] || "").trim(), audio: (head[3] || "").trim(), q: "", options: [], answer: "", why: "" };
      items.push(cur); return;
    }
    if (!cur) return;
    if (/^[-*]\s*[A-D][.)]\s+/.test(line)) { cur.options.push(line.replace(/^[-*]\s*[A-D][.)]\s+/, "")); return; }
    const ans = line.match(/^>\s*Answer:\s*(.*)$/i);
    if (ans) { cur.answer = ans[1].trim(); return; }
    const why = line.match(/^>\s*Why:\s*(.*)$/i);
    if (why) { cur.why = why[1].trim(); return; }
    if (/^>/.test(line)) return;
    if (!line) { if (cur.q) cur.q += " "; return; }
    if (!cur.options.length && !cur.answer) cur.q += (cur.q ? " " : "") + line;
  });
  items.forEach(it => {
    it.q = it.q.trim();
    it.answerIndex = -1;
    const m = String(it.answer).match(/^([A-D])\b/);
    if (m) it.answerIndex = m[1].charCodeAt(0) - 65;
  });
  return items;
}
function parseSentences(body) {
  const out = []; let cur = null;
  body.split(/\r?\n/).forEach(raw => {
    const line = raw.trim();
    const head = line.match(/^\*\*(S\d+)\*\*\s*(.+)$/);
    if (head) {
      cur = { id: head[1], chunks: [], zh: "", notes: [] };
      const re = /\[([^\]]+)\]\{([a-z]+)\}/g; let m; let text = "";
      while ((m = re.exec(head[2]))) { cur.chunks.push({ t: m[1], role: m[2] }); text += (text ? " " : "") + m[1]; }
      if (cur.chunks.length) cur.en = text;
      else cur.en = head[2].trim();
      out.push(cur); return;
    }
    if (!cur) return;
    const tr = line.match(/^[-*]\s*Translation:\s*(.*)$/i);
    if (tr) { cur.zh = tr[1]; return; }
    const nt = line.match(/^[-*]\s*Note:\s*(.*)$/i);
    if (nt) { cur.notes.push(nt[1]); return; }
  });
  return out;
}
function parsePodcast(body) {
  const p = { title: "", intro: "", speakers: [], lines: [] };
  const names = [];
  body.split(/\r?\n/).forEach(raw => {
    const line = raw.trim(); if (!line) return;
    let m = line.match(/^\*\*Title:\*\*\s*(.*)$/i); if (m) { p.title = m[1]; return; }
    m = line.match(/^\*\*Intro:\*\*\s*(.*)$/i); if (m) { p.intro = m[1]; return; }
    m = line.match(/^\*\*([^*]+)\*\*\s*·\s*(.*)$/);
    if (m) { p.speakers.push({ name: m[1].trim(), role: m[2].trim() }); names.push(m[1].trim()); return; }
    m = line.match(/^([A-Z][A-Za-z .'-]{0,20}):\s*(.+)$/);
    if (m && names.indexOf(m[1].trim()) >= 0) { p.lines.push({ who: m[1].trim(), text: m[2].trim() }); return; }
  });
  p.speakers.forEach((s, i) => { s.idx = i; });
  return p;
}
function parseSpeaking(body) {
  const items = []; let cur = null;
  body.split(/\r?\n/).forEach(raw => {
    const line = raw.trim();
    const head = line.match(/^\*\*(Q\d+)(?:\s*·\s*([^*]+?))?\*\*$/);
    if (head) { cur = { id: head[1], type: (head[2] || "").trim(), q: "", hints: [], frame: "", model: "" }; items.push(cur); return; }
    if (!cur) return;
    let m = line.match(/^[-*]\s*Hints:\s*(.*)$/i);
    if (m) { cur.hints = m[1].split(/[·|]/).map(s => s.trim()).filter(Boolean); return; }
    m = line.match(/^[-*]\s*Frame:\s*(.*)$/i);
    if (m) { cur.frame = m[1]; return; }
    m = line.match(/^>\s*Model:\s*(.*)$/i);
    if (m) { cur.model = m[1]; return; }
    if (/^>/.test(line)) return;
    if (!line) return;
    if (!cur.hints.length && !cur.frame && !cur.model) cur.q += (cur.q ? " " : "") + line;
  });
  return items;
}
function parseRoleplay(body) {
  const out = { scene: "", turns: [] };
  body.split(/\r?\n/).forEach(raw => {
    const line = raw.trim(); if (!line) return;
    const scene = line.match(/^Scene:\s*(.*)$/i);
    if (scene) { out.scene = scene[1]; return; }
    const turn = line.match(/^\*\*([^*]+):\*\*\s*(.*)$/);
    if (turn) out.turns.push({ who: turn[1].trim(), text: turn[2].trim() });
  });
  return out;
}
function parseTask(title, body) {
  const t = { title: title, prompt: [], checklist: [], model: "", paragraphs: [] };
  body.split(/\r?\n/).forEach(raw => {
    const line = raw.trim();
    if (/^[-*]\s*Checklist:/i.test(line)) { t.checklist.push(line.replace(/^[-*]\s*Checklist:\s*/i, "")); return; }
    const m = line.match(/^>\s*Model:\s*(.*)$/i);
    if (m) { t.model = m[1]; return; }
    if (!line) return;
    if (/^[-*]\s+/.test(line)) { t.checklist.push(line.replace(/^[-*]\s+/, "")); return; }
    t.paragraphs.push(line);
  });
  t.prompt = t.paragraphs;
  return t;
}

function parseLesson(text) {
  const L = { vocabulary: { intro: "", words: [], story: "", quiz: [] }, reading: { article: [], comp: [], sentences: [] }, listening: { podcast: null, key: [], shadow: [], check: [] }, speaking: { questions: [], roleplay: null, retell: null, talk: null }, writing: { tasks: [] } };
  splitH2(text).forEach(sec => {
    const key = (sec.title || "").toLowerCase();
    const blocks = splitH3(sec.body);
    if (/vocab/.test(key)) {
      const introText = sec.body.split(/^###/m)[0];
      L.vocabulary.intro = paragraphs(introText).join(" ");
      blocks.forEach(b => {
        if (/^\d+\.\s*/.test(b.title)) {
          const w = { word: b.title.replace(/^\d+\.\s*/, "").trim(), raw: body => "" };
          const o = kv(b.body);
          w.ipa = o.ipa || ""; w.meaning = o.meaning || ""; w.def = o.definition || "";
          w.example = o.example || ""; w.exampleZh = o["例句"] || ""; w.collocation = o.collocation || "";
          w.family = o.family || ""; w.visual = o.visual || "";
          const ipaParts = w.ipa.split("·");
          w.ipa = (ipaParts[0] || "").trim();
          w.pos = (ipaParts[1] || "").trim();
          if (!w.word) return;
          L.vocabulary.words.push(w);
        } else if (/story/i.test(b.title)) {
          L.vocabulary.story = paragraphs(b.body).join("\n\n");
        } else if (/check|quiz|test/i.test(b.title)) {
          L.vocabulary.quiz = parseQuiz(b.body, "vocab");
        }
      });
    } else if (/read/.test(key)) {
      blocks.forEach(b => {
        if (/article/i.test(b.title)) L.reading.article = paragraphs(b.body);
        else if (/comprehension|question/i.test(b.title)) L.reading.comp = parseQuiz(b.body, "read");
        else if (/sentence/i.test(b.title)) L.reading.sentences = parseSentences(b.body);
      });
    } else if (/listen/.test(key)) {
      blocks.forEach(b => {
        if (/podcast|dialogue/i.test(b.title)) L.listening.podcast = parsePodcast(b.body);
        else if (/expression|key/i.test(b.title)) L.listening.key = bullets(b.body);
        else if (/shadow/i.test(b.title)) L.listening.shadow = bullets(b.body);
        else if (/check|question/i.test(b.title)) L.listening.check = parseQuiz(b.body, "listen");
      });
    } else if (/speak/.test(key)) {
      blocks.forEach(b => {
        if (/role/i.test(b.title)) L.speaking.roleplay = parseRoleplay(b.body);
        else if (/retell/i.test(b.title)) {
          const plain = b.body.split(/\r?\n/).filter(l => !/^\s*[-*]\s+/.test(l)).join("\n");
          L.speaking.retell = {
            text: paragraphs(plain).join(" "),
            checklist: bullets(b.body).map(x => x.replace(/^Checklist:\s*/i, "")).filter(Boolean)
          };
        } else if (/talk|monologue/i.test(b.title)) {
          const plain = b.body.split(/\r?\n/).filter(l => !/^\s*[-*]\s+/.test(l)).join("\n");
          L.speaking.talk = { text: paragraphs(plain).join(" "), structure: (b.body.match(/^[-*]\s*Structure:\s*(.*)$/im) || [])[1] || "" };
        } else L.speaking.questions = L.speaking.questions.concat(parseSpeaking(b.body));
      });
    } else if (/writ/.test(key)) {
      blocks.forEach(b => { L.writing.tasks.push(parseTask(b.title, b.body)); });
    }
  });
  return L;
}

function parseNotes(part) {
  const notes = [], queries = [];
  const secs = splitH2(part);
  secs.forEach(sec => {
    if (/note/i.test(sec.title)) {
      splitH3(sec.body).forEach(b => {
        const text = paragraphs(b.body).join("\n\n").trim();
        notes.push({ time: b.title, text: text });
      });
    } else if (/ai|quer/i.test(sec.title)) {
      splitH3(sec.body).forEach(b => {
        let prompt = "", answer = [];
        b.body.split(/\r?\n/).forEach(raw => {
          const line = raw.trim();
          if (/^>\s*/.test(line)) { prompt += (prompt ? " " : "") + line.replace(/^>\s*/, ""); return; }
          if (!line) { answer.push(""); return; }
          answer.push(line);
        });
        queries.push({ title: b.title, prompt: prompt, answer: answer.join("\n").trim() });
      });
    }
  });
  return { notes: notes, queries: queries };
}

function parseDoc(text) {
  text = String(text || "").replace(/^\uFEFF/, "");
  const meta = {}; let body = text;
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (fm) {
    fm[1].split(/\r?\n/).forEach(l => { const i = l.indexOf(":"); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
    body = text.slice(fm[0].length);
  }
  const parts = splitH1(body);
  const cfg = fence(parts.format, "config") || {};
  const st = fence(parts.state, "state") || {};
  const nq = parseNotes(parts.notes);
  return {
    meta, config: cfg, state: Object.assign({ progress: {}, answers: {}, drafts: {}, updated: "" }, st),
    notes: nq.notes, queries: nq.queries, lesson: parseLesson(parts.lesson)
  };
}

/* ---------------------------------------------------------
   4. serialization
--------------------------------------------------------- */
function stripKeys(cfg) {
  const c = JSON.parse(JSON.stringify(cfg || {}));
  ((c.ai || {}).providers || []).forEach(p => { delete p.apiKey; });
  if (c.tts && c.tts.openai) delete c.tts.openai.apiKey;
  return c;
}
function buildNotesSection() {
  const out = [];
  out.push("## Quick Notes");
  out.push("");
  App.notes.forEach(n => { out.push("### " + n.time); out.push(""); out.push(n.text || ""); out.push(""); });
  out.push("## AI Queries");
  out.push("");
  App.queries.forEach(q => {
    out.push("### " + (q.title || "query").replace(/\n/g, " "));
    out.push("");
    if (q.prompt) { out.push("> " + q.prompt.replace(/\n/g, " ")); out.push(""); }
    out.push(q.answer || "");
    out.push("");
  });
  return out.join("\n");
}
function serialize() {
  let t = App.text;
  const cfgText = JSON.stringify(stripKeys(App.config), null, 2);
  t = t.replace(/(```config[^\n]*\n)([\s\S]*?)(\n```)/, (m, a, b, c) => a + cfgText + c);
  const stText = JSON.stringify(App.state, null, 2);
  t = t.replace(/(```state[^\n]*\n)([\s\S]*?)(\n```)/, (m, a, b, c) => a + stText + c);
  if (/^#\s*3/m.test(t)) {
    t = t.replace(/(^#\s*3[^\n]*\n)([\s\S]*?)(?=^#\s*4)/m, (m, head) => head + "\n" + buildNotesSection() + "\n");
  }
  return t;
}

/* ---------------------------------------------------------
   5. speech
--------------------------------------------------------- */
const TTS = {
  voices: [], ready: false,
  init() {
    if (!("speechSynthesis" in window)) return;
    const load = () => {
      this.voices = (speechSynthesis.getVoices() || []).filter(v => /^en/i.test(v.lang));
      this.ready = this.voices.length > 0;
    };
    load();
    speechSynthesis.onvoiceschanged = load;
  },
  pick(gender) {
    const v = this.voices;
    if (!v.length) return null;
    const female = /Samantha|Zira|Aria|Jenny|Female|Karen|Moira|Serena|Victoria|Google US English|Google UK English Female/i;
    const male = /David|Mark|Guy|Daniel|Alex|Male|George|Ryan|Google UK English Male/i;
    const wanted = gender === "male" ? male : female;
    return v.find(x => wanted.test(x.name)) || v.find(x => /en-US/i.test(x.lang)) || v[0];
  },
  stop() { try { speechSynthesis.cancel(); } catch (e) { } },
  say(text, opts) {
    opts = opts || {};
    const cfg = (App.config.voice || {});
    const rate = opts.rate || cfg.rate || 1;
    return new Promise(resolve => {
      if (!text) { resolve(); return; }
      const u = new SpeechSynthesisUtterance(String(text));
      u.lang = "en-US"; u.rate = rate; u.pitch = opts.pitch || 1;
      const v = opts.voice || null;
      if (v) u.voice = v;
      let done = false; const fin = () => { if (!done) { done = true; resolve(); } };
      u.onend = fin; u.onerror = fin;
      try { speechSynthesis.speak(u); } catch (e) { fin(); }
      setTimeout(fin, Math.max(5000, String(text).length * 120));
    });
  },
  async speakAny(text, opts) {
    const t = (App.config.tts || {});
    const mode = t.mode || "browser";
    if (mode === "openai") {
      try {
        const url = await openaiSpeech(text);
        if (url) return playUrl(url, t.rate || 1);
      } catch (e) { toast("OpenAI voice failed: " + e.message); }
    }
    if (mode === "custom") {
      try {
        const url = await runCustomTTS(text);
        if (url) return playUrl(url, t.rate || 1);
      } catch (e) { toast("Custom TTS failed: " + e.message); }
    }
    return this.say(text, opts);
  }
};
TTS.init();

function playUrl(url, rate) {
  return new Promise(res => {
    const a = new Audio(url);
    let done = false;
    const fin = () => { if (!done) { done = true; res(); } };
    a.playbackRate = rate || 1;
    a.onended = fin; a.onerror = fin;
    a.play().catch(fin);
    setTimeout(fin, 90000);
  });
}

async function openaiSpeech(text) {
  const t = App.config.tts || {};
  const oa = t.openai || {};
  const providers = (App.config.ai || {}).providers || [];
  const p = providers.find(x => x.id === oa.providerId) || providers.find(x => x.type === "openai-completions");
  if (!p) throw new Error("no OpenAI-compatible provider");
  const key = apiKeys[p.id] || "";
  if (!key) throw new Error("no key for " + p.name);
  if (!oa.model) throw new Error("pick a speech model");
  const res = await fetch(apiBase(p) + "/audio/speech", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
    body: JSON.stringify({ model: oa.model, voice: oa.voice || "alloy", input: String(text).slice(0, 4000), response_format: "mp3" })
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return URL.createObjectURL(await res.blob());
}

async function runCustomTTS(text) {
  const script = ((App.config.tts || {}).customScript || "").trim();
  if (!script) throw new Error("no script");
  const fn = new Function("text", "ctx", "return (async () => {\n" + script + "\n})();");
  const ctx = { provider: (App.config.ai.providers || [])[0] || {}, key: apiKeys[((App.config.ai.providers || [])[0] || {}).id] || "", toast: toast };
  const res = await fn(text, ctx);
  if (!res) return "";
  if (res instanceof Blob) return URL.createObjectURL(res);
  return String(res);
}

async function probeAudio(url) {
  if (!url) return false;
  try {
    const r = await fetch(url, { method: "HEAD", cache: "no-store" });
    return !!r.ok;
  } catch (e) { /* file:// or CORS — fall back to the media element */ }
  return new Promise(res => {
    const a = new Audio();
    let done = false;
    const fin = v => { if (!done) { done = true; res(v); } };
    a.preload = "metadata";
    a.onloadedmetadata = () => fin(true);
    a.onerror = () => fin(false);
    setTimeout(() => fin(false), 1500);
    a.src = url;
  });
}

/* ---------------------------------------------------------
   6. rendering — shell
--------------------------------------------------------- */
function colorOf(id) {
  const t = (App.config.tabs || []).find(x => x.id === id);
  return (t && t.color) || "#b4532a";
}
function labelOf(id) {
  const t = (App.config.tabs || []).find(x => x.id === id);
  return (t && t.label) || id;
}

function renderShell() {
  const m = App.meta;
  $("#kicker").textContent = [m.date, m.level].filter(Boolean).join(" · ") || "English Studio";
  $("#docTitle").textContent = m.title || "Untitled lesson";
  $("#docSub").textContent = m.subtitle || m.topic || "";
  document.title = (m.title || "English Studio") + " · English Studio";

  const segs = $("#segs"); segs.innerHTML = "";
  (App.config.tabs || []).forEach(t => {
    const s = el("div", "seg");
    s.style.setProperty("--c", t.color);
    s.title = t.label;
    s.innerHTML = "<i></i>";
    s.onclick = () => switchTab(t.id);
    segs.appendChild(s);
  });

  const tabs = $("#tabs"); tabs.innerHTML = "";
  (App.config.tabs || []).forEach(t => {
    const b = el("button", "tab");
    b.dataset.id = t.id;
    b.style.setProperty("--c", t.color);
    b.innerHTML = "<i></i><span>" + esc(t.label) + "</span><span class='tick'></span>";
    b.onclick = () => switchTab(t.id);
    tabs.appendChild(b);
  });
}

function switchTab(id) {
  App.tab = id;
  $$(".tab").forEach(b => b.classList.toggle("on", b.dataset.id === id));
  $$(".panel").forEach(p => p.classList.toggle("on", p.dataset.id === id));
  try { history.replaceState(null, "", "#" + id); } catch (e) { }
  window.scrollTo(0, 0);
}
function paintProgress() {
  const tabs = App.config.tabs || [];
  const done = tabs.filter(t => App.state.progress[t.id]).length;
  $$(".seg").forEach((s, i) => {
    const on = !!App.state.progress[tabs[i].id];
    s.querySelector("i").style.width = on ? "100%" : "0";
  });
  $$(".tab").forEach(b => {
    const on = !!App.state.progress[b.dataset.id];
    b.classList.toggle("done", on);
    b.querySelector(".tick").textContent = on ? "✓" : "";
  });
  return { done: done, total: tabs.length };
}

/* ---------------------------------------------------------
   7. render — lesson
--------------------------------------------------------- */
function renderLesson() {
  const stage = $("#stage"); stage.innerHTML = "";
  const tabs = App.config.tabs || [];
  const L = App.lesson;
  tabs.forEach(t => {
    const p = el("section", "panel");
    p.dataset.id = t.id; p.style.setProperty("--c", t.color);
    stage.appendChild(p);
    if (t.id === "vocabulary" && L.vocabulary && L.vocabulary.words.length) renderVocabulary(p, L.vocabulary);
    if (t.id === "reading") renderReading(p, L.reading);
    if (t.id === "listening" && L.listening.podcast) renderListening(p, L.listening);
    if (t.id === "speaking" && L.speaking.questions.length) renderSpeaking(p, L.speaking);
    if (t.id === "writing" && L.writing.tasks.length) renderWriting(p, L.writing);
    if (!p.childNodes.length) p.appendChild(el("div", "card", "<p class='muted'>This tab has no content.</p>"));

    /* done bar */
    const bar = el("div", "donebar");
    const btn = el("button", "btn primary", App.state.progress[t.id] ? "✓ Done — click to undo" : "Mark this section done");
    btn.onclick = () => {
      App.state.progress[t.id] = !App.state.progress[t.id];
      markDirty();
      btn.textContent = App.state.progress[t.id] ? "✓ Done — click to undo" : "Mark this section done";
      const pr = paintProgress();
      if (App.state.progress[t.id]) toast(pr.done === pr.total ? "All sections done. Nice." : pr.done + " / " + pr.total + " done");
    };
    bar.appendChild(btn); p.appendChild(bar);
  });
  renderShell();
  paintProgress();
  switchTab(App.tab);
  if (location.hash) {
    const h = location.hash.slice(1);
    if (tabs.some(t => t.id === h)) switchTab(h);
  }
}

function headCard(num, en, zh) {
  const c = el("div", "card tight");
  const h = el("div", "card-head");
  h.innerHTML = "<span class='n'>" + num + "</span><h2>" + esc(en) + "</h2>";
  c.appendChild(h);
  return c;
}

/* ---------- vocabulary ---------- */
function renderVocabulary(panel, V) {
  const card = el("div", "card tight");
  const h = el("div", "card-head");
  h.innerHTML = "<span class='n'>1</span><h2>Vocabulary</h2><span class='en'>" + V.words.length + " words</span>";
  card.appendChild(h);
  if (V.intro) card.appendChild(el("p", "lede", inline(V.intro)));
  panel.appendChild(card);

  /* audio bar */
  const bar = el("div", "audiobar");
  bar.innerHTML = "<button class='play'>▶</button><div class='bars'><i></i><i></i><i></i><i></i><i></i></div>" +
    "<div class='txt'><b>" + esc(V.words[0].word) + "</b> · each word three times, then its definition</div>";
  panel.appendChild(bar);
  let playing = false;
  bar.querySelector(".play").onclick = () => {
    if (playing) { stopAll(); playing = false; bar.querySelector(".play").textContent = "▶"; return; }
    playing = true; bar.querySelector(".play").textContent = "■"; bar.querySelector(".bars").classList.add("on");
    const items = [];
    V.words.forEach(w => { items.push(w.word, w.word, w.word, w.def || ""); });
    playSequence(items, 1).then(() => { playing = false; bar.querySelector(".play").textContent = "▶"; bar.querySelector(".bars").classList.remove("on"); });
  };

  /* deck */
  const deck = el("div", "deck");
  const wcard = el("div", "wcard");
  deck.appendChild(wcard);
  panel.appendChild(deck);

  const nav = el("div", "decknav");
  nav.innerHTML = "<button class='btn sm ghost' data-prev>‹ Prev</button><div class='dots'></div><span class='counter'><b data-i>1</b> / " + V.words.length + "</span><button class='btn sm ghost' data-next>Next ›</button>";
  panel.appendChild(nav);
  panel.appendChild(el("p", "tiny", "← → to move · space to hear · swipe on mobile"));
  const dots = nav.querySelector(".dots");
  V.words.forEach(() => dots.appendChild(el("i")));

  let i = 0;
  function paint() {
    const w = V.words[i];
    const visual = w.visual && /\.(jpg|jpeg|png|webp|gif|svg)$/i.test(w.visual)
      ? "<img src='" + esc(assetUrl(w.visual)) + "' alt='' onerror=\"this.style.display='none'\">"
      : "<div class='glyph'>" + esc(w.visual || "✳") + "</div>";
    wcard.innerHTML =
      "<div class='visual'>" + visual +
        "<div class='headline'><div><div class='word'>" + esc(w.word) + "</div>" +
        "<div class='ipa'>" + esc(w.ipa) + "</div></div>" +
        "<span class='pos'>" + esc(w.pos || "") + "</span></div>" +
      "</div>" +
      "<div class='body'>" +
        "<div class='zh'>" + esc(w.meaning) + "</div>" +
        "<div class='def'>" + esc(w.def) + "</div>" +
        (w.example ? "<div class='ex'>" + esc(w.example) + (w.exampleZh ? "<span class='zh'>" + esc(w.exampleZh) + "</span>" : "") + "</div>" : "") +
        "<div class='meta'>" +
          (w.collocation ? "<span class='chip'><b>coll.</b> " + esc(w.collocation) + "</span>" : "") +
          (w.family ? "<span class='chip'><b>family</b> " + esc(w.family) + "</span>" : "") +
        "</div>" +
      "</div>";
    wcard.onclick = e => { if (e.target.tagName !== "IMG") speak(w.word); };
    nav.querySelector("[data-i]").textContent = i + 1;
    $$("i", dots).forEach((d, k) => d.classList.toggle("on", k === i));
  }
  function go(n) { i = (n + V.words.length) % V.words.length; paint(); }
  nav.querySelector("[data-prev]").onclick = () => go(i - 1);
  nav.querySelector("[data-next]").onclick = () => go(i + 1);
  $$("i", dots).forEach((d, k) => d.onclick = () => go(k));
  let x0 = null;
  deck.addEventListener("touchstart", e => { x0 = e.touches[0].clientX; }, { passive: true });
  deck.addEventListener("touchend", e => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    if (Math.abs(dx) > 45) go(i + (dx < 0 ? 1 : -1));
    x0 = null;
  }, { passive: true });
  deck.tabIndex = 0;
  deck.addEventListener("keydown", e => {
    if (e.key === "ArrowRight") { go(i + 1); e.preventDefault(); }
    if (e.key === "ArrowLeft") { go(i - 1); e.preventDefault(); }
    if (e.key === " ") { speak(V.words[i].word); e.preventDefault(); }
  });
  paint();

  /* story */
  if (V.story) {
    panel.appendChild(subhead("Word Story", "fill in the blanks, then check"));
    const c = el("div", "card");
    const box = el("div", "cloze");
    const answers = [], inputs = [];
    V.story.split(/\n{2,}/).forEach(pt => {
      const p = el("p");
      pt.split(/(\[\[[^\]]+\]\])/).forEach(seg => {
        const m = seg.match(/^\[\[([^\]]+)\]\]$/);
        if (m) {
          const idx = answers.length; answers.push(m[1].trim());
          const inp = document.createElement("input");
          inp.type = "text"; inp.spellcheck = false; inp.autocomplete = "off"; inp.placeholder = "______";
          inp.value = App.state.answers["cz:" + idx] || "";
          inp.oninput = () => { App.state.answers["cz:" + idx] = inp.value; markDirty(); };
          inputs.push(inp); p.appendChild(inp);
        } else if (seg) p.appendChild(document.createTextNode(seg.replace(/\n+/g, " ")));
      });
      box.appendChild(p);
    });
    c.appendChild(box);
    const row = el("div", "sctl");
    const b1 = el("button", "btn sm primary", "Check");
    const b2 = el("button", "btn sm ghost", "First letter");
    const b3 = el("button", "btn sm ghost", "Read aloud");
    b1.onclick = () => {
      let ok = 0;
      inputs.forEach((inp, k) => {
        const right = norm(inp.value) === norm(answers[k]);
        inp.classList.toggle("ok", right); inp.classList.toggle("no", !right);
        if (right) ok++;
      });
      toast(ok + " / " + inputs.length + " correct");
    };
    b2.onclick = () => inputs.forEach((inp, k) => { if (!inp.value) inp.placeholder = answers[k][0] + "…"; });
    b3.onclick = () => playSequence([V.story.replace(/\[\[([^\]]+)\]\]/g, "$1")], 0.95);
    [b1, b2, b3].forEach(b => row.appendChild(b));
    c.appendChild(row);
    panel.appendChild(c);
  }

  /* quiz */
  if (V.quiz.length) {
    panel.appendChild(subhead("Vocabulary Check", "listen, choose, then check"));
    panel.appendChild(quizCard(V.quiz));
  }
}

function subhead(title, note) {
  const d = el("div", "subhead", esc(title));
  if (note) d.title = note;
  return d;
}

/* ---------- quiz ---------- */
function quizCard(items, opts) {
  opts = opts || {};
  const card = el("div", "card");
  if (opts.note) card.appendChild(el("p", "lede", opts.note));
  items.forEach((q, qi) => card.appendChild(quizItem(q, qi)));
  return card;
}
function quizItem(q, index) {
  const wrap = el("div", "q");
  const head = el("div", "qhead");
  head.innerHTML = "<span class='qn'>" + esc(q.no || ("Q" + (index + 1))) + "</span>" +
    (q.type ? "<span class='qtype'>" + esc(q.type) + "</span>" : "") +
    "<span>" + inline(q.q) + "</span>";
  wrap.appendChild(head);

  if (q.audio) {
    const row = el("div", "rowline");
    const b = el("button", "btn sm ghost", "🔊 Play");
    b.onclick = () => speak(q.audio);
    row.appendChild(b); wrap.appendChild(row);
  }

  const saved = App.state.answers[q.id];
  const box = el("div", "opts");
  const fb = el("div", "answer hidden");

  if (q.options.length) {
    q.options.forEach((text, k) => {
      const b = el("button", "opt");
      b.innerHTML = "<span class='k'>" + String.fromCharCode(65 + k) + "</span><span>" + esc(text) + "</span>";
      if (String(saved) === String(k)) b.classList.add("sel");
      b.onclick = () => {
        $$(".opt", box).forEach(n => n.classList.remove("sel"));
        b.classList.add("sel");
        App.state.answers[q.id] = String(k);
        markDirty();
      };
      box.appendChild(b);
    });
    wrap.appendChild(box);
    const row = el("div", "sctl");
    const btn = el("button", "btn sm", "Check answer");
    btn.onclick = () => {
      const cur = App.state.answers[q.id];
      if (cur === undefined) { toast("Pick an option first"); return; }
      const ok = String(cur) === String(q.answerIndex);
      $$(".opt", box).forEach((n, k) => {
        n.classList.add("locked");
        n.classList.toggle("right", k === q.answerIndex);
        if (String(k) === String(cur) && !ok) n.classList.add("wrong");
      });
      fb.className = "answer " + (ok ? "good" : "bad");
      fb.innerHTML = (ok ? "✅ Correct." : "❌ You chose " + String.fromCharCode(65 + Number(cur)) + ". Answer: " + String.fromCharCode(65 + q.answerIndex) + ".") +
        (q.why ? "<div class='why'>" + inline(q.why) + "</div>" : "");
      btn.disabled = true;
    };
    row.appendChild(btn);
    if (saved !== undefined) { /* keep quiet until checked */ }
    wrap.appendChild(row);
  } else {
    const row = el("div", "typed");
    const inp = document.createElement("input");
    inp.type = "text"; inp.spellcheck = false; inp.autocomplete = "off"; inp.placeholder = "Type what you hear…";
    inp.value = App.state.answers[q.id] || "";
    inp.oninput = () => { App.state.answers[q.id] = inp.value; markDirty(); };
    const btn = el("button", "btn primary", "Check");
    btn.onclick = () => {
      const ok = norm(inp.value) === norm(q.answer);
      inp.style.borderColor = ok ? "var(--ok)" : "var(--bad)";
      fb.className = "answer " + (ok ? "good" : "bad");
      fb.innerHTML = (ok ? "✅ Correct." : "❌ Answer: <b>" + esc(q.answer) + "</b>") + (q.why ? "<div class='why'>" + inline(q.why) + "</div>" : "");
    };
    inp.onkeydown = e => { if (e.key === "Enter") btn.click(); };
    row.appendChild(inp); row.appendChild(btn);
    wrap.appendChild(row);
  }
  wrap.appendChild(fb);
  return wrap;
}

/* ---------- reading ---------- */
function renderReading(panel, R) {
  if (R.article.length) {
    const c = el("div", "card");
    const h = el("div", "card-head");
    h.innerHTML = "<span class='n'>2</span><h2>Reading</h2><span class='en'>" + wordCount(R.article.join(" ")) + " words</span>";
    c.appendChild(h);
    const art = el("div", "article");
    R.article.forEach((p, i) => {
      if (i === 0 && p.split(" ").length < 18) art.appendChild(el("h3", "", esc(p)));
      else art.appendChild(el("p", "", inline(p)));
    });
    c.appendChild(art);
    panel.appendChild(c);
  }
  if (R.comp.length) {
    panel.appendChild(subhead("Comprehension", "answer first, then check"));
    panel.appendChild(quizCard(R.comp));
  }
  if (R.sentences.length) {
    panel.appendChild(subhead("Sentence Analysis", "tap “Structure” to label the chunks"));
    const c = el("div", "card");
    R.sentences.forEach(s => {
      const box = el("div", "sent");
      const line = el("div", "sline");
      (s.chunks.length ? s.chunks : [{ t: s.en, role: "s" }]).forEach(ch => {
        const sp = el("span", "chunk c-" + ch.role, esc(ch.t) + "<span class='role'>" + roleName(ch.role) + "</span>");
        line.appendChild(sp);
        line.appendChild(document.createTextNode(" "));
      });
      box.appendChild(line);
      const ctl = el("div", "sctl");
      const bS = el("button", "btn sm", "Structure");
      const bZ = el("button", "btn sm ghost", "Translation");
      const bN = el("button", "btn sm ghost", "Notes");
      const bP = el("button", "btn sm ghost", "🔊");
      const tz = el("div", "stz hidden", esc(s.zh));
      const notes = el("ul", "snotes hidden");
      s.notes.forEach(n => notes.appendChild(el("li", "", inline(n))));
      bS.onclick = () => { box.classList.toggle("labeled"); bS.classList.toggle("accent"); };
      bZ.onclick = () => tz.classList.toggle("hidden");
      bN.onclick = () => notes.classList.toggle("hidden");
      bP.onclick = () => speak(s.en);
      [bS, bZ, bN, bP].forEach(b => ctl.appendChild(b));
      box.appendChild(ctl); box.appendChild(tz); box.appendChild(notes);
      c.appendChild(box);
    });
    panel.appendChild(c);
  }
}
function roleName(r) {
  return { s: "S", v: "V", o: "O", c: "C", attr: "Attr", adv: "Adv", clause: "Cl", app: "App", conj: "Conj" }[r] || r;
}
function wordCount(t) { return (String(t).match(/[A-Za-z][A-Za-z'-]*/g) || []).length; }

/* ---------- listening ---------- */
function renderListening(panel, L) {
  const P = L.podcast;
  const wrap = el("div", "card tight");
  const h = el("div", "card-head");
  h.innerHTML = "<span class='n'>3</span><h2>Listening</h2><span class='en'>two voices</span>";
  wrap.appendChild(h);
  panel.appendChild(wrap);

  const player = el("div", "player");
  player.innerHTML =
    "<div class='ptitle'>" + esc(P.title || "Podcast") + "</div>" +
    "<div class='pintro'>" + esc(P.intro || "") + "</div>" +
    "<div class='pctl'>" +
      "<button class='main' data-play>▶ Play</button>" +
      "<button data-prev>⏮</button><button data-next>⏭</button>" +
      "<select data-rate><option value='0.75'>0.75×</option><option value='0.9'>0.9×</option><option value='1' selected>1.0×</option><option value='1.15'>1.15×</option><option value='1.3'>1.3×</option></select>" +
      "<label><input type='checkbox' data-blind> Blind</label>" +
      "<span class='tiny' data-src style='margin-left:auto;opacity:.55'></span>" +
    "</div>" +
    "<input class='seek' type='range' min='0' max='1' value='0' data-seek>" +
    "<div class='lines'></div>";
  panel.appendChild(player);

  const linesBox = player.querySelector(".lines");
  P.lines.forEach((ln, i) => {
    const sp = P.speakers.find(s => s.name === ln.who) || { idx: 0 };
    const row = el("div", "line" + (sp.idx % 2 ? " b" : ""));
    row.innerHTML = "<div class='who'>" + esc(ln.who) + "</div><div class='txt'>" + esc(ln.text) + "</div>";
    row.onclick = () => speakLine(i);
    linesBox.appendChild(row);
  });
  const nodes = $$(".line", linesBox);
  const rateSel = player.querySelector("[data-rate]");
  const seek = player.querySelector("[data-seek]");
  seek.max = Math.max(0, P.lines.length - 1);

  function mark(i) {
    nodes.forEach((n, k) => n.classList.toggle("on", k === i));
    if (i >= 0 && nodes[i]) {
      seek.value = i;
      const top = nodes[i].offsetTop - linesBox.clientHeight / 2 + 26;
      linesBox.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }
  }
  function voices() {
    const cfg = App.config.voice || {};
    const f = cfg.female ? TTS.voices.find(v => v.name === cfg.female) : TTS.pick("female");
    const m = cfg.male ? TTS.voices.find(v => v.name === cfg.male) : TTS.pick("male");
    return [f, m && m !== f ? m : null];
  }
  function speakLine(i) {
    stopAll();
    const ln = P.lines[i]; if (!ln) return;
    const sp = P.speakers.find(s => s.name === ln.who) || { idx: 0 };
    const v = voices()[sp.idx % 2];
    mark(i);
    const rate = parseFloat(rateSel.value) || 1;
    if (((App.config.tts || {}).mode || "browser") === "browser") {
      TTS.say(ln.text, { rate: rate, voice: v || null, pitch: v ? 1 : (sp.idx % 2 ? 0.9 : 1.06) });
    } else {
      TTS.speakAny(ln.text, { rate: rate });
    }
  }

  let playing = false, audio = null, hasAudio = false;
  const srcLabel = player.querySelector("[data-src]");
  const baseName = App.name ? App.name.replace(/\.md$/i, "") : "";
  const candidates = [App.meta.audio, baseName && baseName + ".mp3", baseName && baseName + ".m4a", baseName && baseName + ".wav", baseName && baseName + ".ogg"].filter(Boolean).map(assetUrl);
  (async () => {
    let found = "";
    for (const c of candidates) { if (await probeAudio(c)) { found = c; break; } }
    hasAudio = !!found;
    srcLabel.textContent = found ? "audio file · " + found.split("/").pop() : "synthesised voice";
    if (found) {
      audio = new Audio(found);
      seek.max = 1000;
      seek.oninput = () => { if (audio && audio.duration) audio.currentTime = audio.duration * (seek.value / 1000); };
      audio.ontimeupdate = () => { if (audio.duration) seek.value = Math.round(audio.currentTime / audio.duration * 1000); };
      audio.onended = () => { playing = false; player.querySelector("[data-play]").textContent = "▶ Play"; };
    }
  })();
  player.querySelector("[data-play]").onclick = async e => {
    const btn = e.currentTarget;
    if (playing) { stopAll(); if (audio) audio.pause(); playing = false; btn.textContent = "▶ Play"; return; }
    playing = true; btn.textContent = "❚❚ Pause";
    if (hasAudio && audio) {
      audio.playbackRate = parseFloat(rateSel.value) || 1;
      audio.play();
      return;
    }
    const rate = parseFloat(rateSel.value) || 1;
    const vv = voices();
    const apiMode = ((App.config.tts || {}).mode || "browser") !== "browser";
    for (let i = 0; i < P.lines.length; i++) {
      if (!playing) break;
      const ln = P.lines[i];
      const sp = P.speakers.find(s => s.name === ln.who) || { idx: 0 };
      mark(i);
      if (apiMode) await TTS.speakAny(ln.text, { rate: rate });
      else await TTS.say(ln.text, { rate: rate, voice: vv[sp.idx % 2] || null, pitch: 1 });
    }
    playing = false; btn.textContent = "▶ Play"; mark(-1);
  };
  player.querySelector("[data-prev]").onclick = () => { stopAll(); speakLine(Math.max(0, Number(seek.value) - 1)); };
  player.querySelector("[data-next]").onclick = () => { stopAll(); speakLine(Math.min(P.lines.length - 1, Number(seek.value) + 1)); };
  player.querySelector("[data-blind]").onchange = e => player.classList.toggle("blind", e.target.checked);

  if (L.key.length) {
    panel.appendChild(subhead("Key Expressions", "tap to hear"));
    const c = el("div", "card");
    L.key.forEach(k => {
      const parts = k.split("→");
      const left = (parts[0] || "").trim(), right = (parts[1] || "").trim();
      const row = el("div", "q");
      row.innerHTML = "<div style='font-weight:600;font-size:14.5px'>" + esc(left) + "</div>" +
        "<div style='font-size:13px;color:var(--ink-2);margin-top:2px'>" + esc(right) + "</div>";
      row.onclick = () => speak(left);
      c.appendChild(row);
    });
    panel.appendChild(c);
  }

  if (L.shadow.length) {
    panel.appendChild(subhead("Shadowing", "listen, record, compare"));
    const c = el("div", "card");
    L.shadow.forEach((t, i) => c.appendChild(shadowRow(t, i)));
    panel.appendChild(c);
  }

  if (L.check.length) {
    panel.appendChild(subhead("Listening Check", ""));
    panel.appendChild(quizCard(L.check));
  }
}

function shadowRow(text, i) {
  const row = el("div", "shadowrow");
  row.innerHTML = "<div class='txt'><span class='tiny'>" + (i + 1) + "</span> " + esc(text) +
    "<div class='ctl'><button class='btn sm ghost' data-hear>▶ Hear</button><button class='btn sm' data-rec>● Record</button><button class='btn sm ghost' data-cmp>Compare</button></div>" +
    "<div class='score' data-score></div><div data-audio></div></div>";
  const score = row.querySelector("[data-score]");
  row.querySelector("[data-hear]").onclick = () => speak(text);
  let rec = null, chunks = [], transcript = "";
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  row.querySelector("[data-rec]").onclick = async function () {
    if (rec && rec.state === "recording") { rec.stop(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { score.textContent = "Recording not supported here."; return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks = []; transcript = "";
      rec = new MediaRecorder(stream);
      rec.ondataavailable = e => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        const url = URL.createObjectURL(new Blob(chunks, { type: "audio/webm" }));
        row.querySelector("[data-audio]").innerHTML = "<audio controls src='" + url + "' style='width:100%;margin-top:8px'></audio>";
        this.textContent = "● Record";
      };
      rec.start();
      this.textContent = "■ Stop";
      if (SR) {
        try {
          const r = new SR(); r.lang = "en-US"; r.interimResults = false;
          r.onresult = e => { transcript = e.results[0][0].transcript || ""; };
          r.start(); setTimeout(() => { try { r.stop(); } catch (e) { } }, 12000);
        } catch (e) { }
      }
    } catch (e) { score.textContent = "Microphone blocked: " + (e.name || "error"); }
  };
  row.querySelector("[data-cmp]").onclick = () => {
    if (!transcript) { score.textContent = "No speech recognised — compare by ear."; return; }
    const a = norm(text).split(" "), b = norm(transcript).split(" ");
    const hit = a.filter(w => b.indexOf(w) >= 0).length;
    const pct = Math.round(hit / a.length * 100);
    score.innerHTML = "Match " + pct + "% · heard: " + esc(transcript);
  };
  return row;
}

/* ---------- speaking ---------- */
function renderSpeaking(panel, S) {
  const head = el("div", "card tight");
  head.innerHTML = "<div class='card-head'><span class='n'>4</span><h2>Speaking</h2><span class='en'>think first</span></div>";
  panel.appendChild(head);

  S.questions.forEach((q, i) => {
    const c = el("div", "card");
    const h = el("div", "qhead");
    h.innerHTML = "<span class='qn'>" + esc(q.id) + "</span>" + (q.type ? "<span class='qtype'>" + esc(q.type) + "</span>" : "") + "<span>" + inline(q.q) + "</span>";
    c.appendChild(h);
    if (q.hints.length) {
      const hr = el("div", "hints");
      q.hints.forEach(x => hr.appendChild(el("span", "chip", esc(x))));
      c.appendChild(hr);
    }
    if (q.frame) c.appendChild(el("div", "frame", "<b>Frame</b> · " + esc(q.frame)));
    const ta = document.createElement("textarea");
    ta.placeholder = "Say it out loud first, then type the key points…";
    ta.value = App.state.drafts["sp:" + q.id] || "";
    ta.oninput = () => { App.state.drafts["sp:" + q.id] = ta.value; markDirty(); };
    c.appendChild(ta);
    if (q.model) {
      const row = el("div", "sctl");
      const b = el("button", "btn sm", "Show a model answer");
      const m = el("div", "model hidden", esc(q.model));
      b.onclick = () => { m.classList.toggle("hidden"); b.textContent = m.classList.contains("hidden") ? "Show a model answer" : "Hide"; };
      row.appendChild(b); c.appendChild(row); c.appendChild(m);
    }
    panel.appendChild(c);
  });

  if (S.roleplay && S.roleplay.turns.length) {
    panel.appendChild(subhead("Role Play", ""));
    const c = el("div", "card roleplay");
    if (S.roleplay.scene) c.appendChild(el("p", "lede", esc(S.roleplay.scene)));
    S.roleplay.turns.forEach((t, i) => {
      if (/^you$/i.test(t.who)) {
        const box = el("div", "turn");
        box.appendChild(el("div", "who", "YOU"));
        const ta = document.createElement("textarea");
        ta.value = App.state.drafts["rp:" + i] || "";
        ta.oninput = () => { App.state.drafts["rp:" + i] = ta.value; markDirty(); };
        ta.placeholder = t.text && t.text !== "___" ? t.text : "Your line…";
        box.appendChild(ta);
        c.appendChild(box);
      } else {
        const box = el("div", "turn");
        box.innerHTML = "<div class='who'>" + esc(t.who) + "</div><div>" + esc(t.text) + "</div>";
        const b = el("button", "btn sm ghost", "🔊");
        b.onclick = () => speak(t.text);
        box.appendChild(b);
        c.appendChild(box);
      }
    });
    panel.appendChild(c);
  }

  if (S.retell) {
    panel.appendChild(subhead("Retell", "no notes, 60–90 seconds"));
    const c = el("div", "card");
    c.appendChild(el("p", "lede", esc(S.retell.text)));
    const ta = document.createElement("textarea");
    ta.value = App.state.drafts["retell"] || "";
    ta.oninput = () => { App.state.drafts["retell"] = ta.value; markDirty(); };
    ta.placeholder = "Key words only…";
    c.appendChild(ta);
    S.retell.checklist.forEach((x, i) => c.appendChild(checkRow("retell" + i, x)));
    panel.appendChild(c);
  }

  if (S.talk) {
    panel.appendChild(subhead("One-Minute Talk", ""));
    const c = el("div", "card");
    c.appendChild(el("p", "lede", esc(S.talk.text)));
    if (S.talk.structure) c.appendChild(el("div", "frame", "<b>Structure</b> · " + esc(S.talk.structure)));
    const ta = document.createElement("textarea");
    ta.style.minHeight = "120px";
    ta.value = App.state.drafts["talk"] || "";
    ta.oninput = () => { App.state.drafts["talk"] = ta.value; markDirty(); };
    c.appendChild(ta);
    panel.appendChild(c);
  }
}

function checkRow(key, text) {
  const lab = el("label", "check");
  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.checked = !!App.state.answers["chk:" + key];
  cb.onchange = () => { App.state.answers["chk:" + key] = cb.checked; markDirty(); };
  lab.appendChild(cb);
  lab.appendChild(el("span", "", esc(text)));
  return lab;
}

/* ---------- writing ---------- */
function renderWriting(panel, W) {
  W.tasks.forEach((t, i) => {
    const c = el("div", "card");
    const h = el("div", "card-head");
    h.innerHTML = "<span class='n'>" + (i + 1) + "</span><h2>" + esc(t.title) + "</h2>";
    c.appendChild(h);
    t.prompt.forEach(p => c.appendChild(el("p", "lede", inline(p))));
    if (t.checklist.length) {
      const ul = el("div", "");
      ul.appendChild(el("div", "tiny", "Before you submit"));
      t.checklist.forEach(x => ul.appendChild(el("div", "check", "<span>· " + esc(x) + "</span>")));
      c.appendChild(ul);
    }
    const ta = document.createElement("textarea");
    ta.style.minHeight = "150px";
    ta.placeholder = "Write in English…";
    ta.value = App.state.drafts["wr:" + i] || "";
    const wc = el("div", "wordcount", "0 words");
    const upd = () => { wc.textContent = wordCount(ta.value) + " words"; };
    ta.oninput = () => { App.state.drafts["wr:" + i] = ta.value; markDirty(); upd(); };
    upd();
    c.appendChild(ta); c.appendChild(wc);
    if (t.model) {
      const row = el("div", "sctl");
      const b = el("button", "btn sm", "Show model");
      const m = el("div", "model hidden", esc(t.model));
      b.onclick = () => { m.classList.toggle("hidden"); b.textContent = m.classList.contains("hidden") ? "Show model" : "Hide"; };
      row.appendChild(b); c.appendChild(row); c.appendChild(m);
    }
    panel.appendChild(c);
  });
}

/* ---------------------------------------------------------
   8. speech playback helpers
--------------------------------------------------------- */
let SEQ = { stop: false };
function stopAll() { SEQ.stop = true; TTS.stop(); $$(".bars").forEach(b => b.classList.remove("on")); }
async function playSequence(items, rate) {
  SEQ = { stop: false }; const mine = SEQ;
  for (let i = 0; i < items.length; i++) {
    if (mine.stop) break;
    if (!items[i]) continue;
    await TTS.speakAny(items[i], { rate: rate || 1 });
  }
}
function speak(text, opts) {
  if (!text) return;
  SEQ.stop = true;
  TTS.stop();
  const mode = ((App.config.tts || {}).mode || "browser");
  if (mode === "browser") TTS.say(text, opts);
  else TTS.speakAny(text, opts);
}

/* ---------------------------------------------------------
   9. notes
--------------------------------------------------------- */
function renderNotes() {
  const body = $("#notesBody");
  body.innerHTML = "";
  if (!App.notes.length) body.appendChild(el("p", "muted small", "No notes yet. Anything you write here is appended to the markdown file."));
  App.notes.forEach((n, i) => {
    const item = el("div", "note-item");
    item.innerHTML = "<div class='t'>" + esc(n.time) + "</div><div class='c'>" + inline(n.text).replace(/\n/g, "<br>") + "</div>";
    const row = el("div", "sctl");
    const edit = el("button", "btn sm ghost", "Edit");
    const del = el("button", "btn sm ghost", "Delete");
    edit.onclick = () => editNote(i, item);
    del.onclick = () => { App.notes.splice(i, 1); markDirty(); renderNotes(); };
    row.appendChild(edit); row.appendChild(del);
    item.appendChild(row);
    body.appendChild(item);
  });
}
function editNote(i, item) {
  const n = App.notes[i];
  item.innerHTML = "";
  item.className = "note-edit";
  item.appendChild(el("div", "t", esc(n.time)));
  const ta = document.createElement("textarea");
  ta.value = n.text;
  ta.oninput = debounce(() => { App.notes[i].text = ta.value; markDirty(); }, 500);
  item.appendChild(ta);
  const row = el("div", "sctl");
  const done = el("button", "btn sm primary", "Done");
  done.onclick = () => { App.notes[i].text = ta.value; markDirty(); renderNotes(); };
  row.appendChild(done);
  item.appendChild(row);
  ta.focus();
}
function addNote() {
  App.notes.unshift({ time: now(), text: "" });
  markDirty();
  renderNotes();
  const first = $("#notesBody .note-item");
  if (first) editNote(0, first);
}

/* ---------------------------------------------------------
   10. AI
--------------------------------------------------------- */
function activeProvider(model) {
  const cfg = App.config.ai || {};
  const list = cfg.providers || [];
  let pid = "", mno = "";
  const pick = model || cfg.defaultModel || "";
  if (pick.indexOf("::") > 0) { pid = pick.split("::")[0]; mno = pick.split("::").slice(1).join("::"); }
  let p = list.find(x => x.id === pid);
  if (!p) p = list.find(x => (x.models || []).length);
  if (!p) p = list[0];
  if (!mno) mno = (p && p.models && p.models[0]) || "";
  return { provider: p, model: mno };
}
function apiBase(p) {
  let b = (p.baseUrl || "").replace(/\/+$/, "");
  if (/\/v1$/.test(b) && p.type === "claude-messages") return b;
  return b;
}
async function askAI(prompt, opts) {
  opts = opts || {};
  const cfg = App.config.ai || {};
  const pick = activeProvider(opts.model);
  const p = pick.provider;
  if (!p) throw new Error("No provider configured. Open Settings → AI.");
  const key = apiKeys[p.id] || "";
  if (!key) throw new Error("No API key for " + p.name + ". Add one in Settings → AI.");
  const model = pick.model;
  if (!model) throw new Error("No model selected for " + p.name + ". Pick one in Settings → AI.");
  const headers = Object.assign({ "Content-Type": "application/json" }, p.customHeaders || {});
  let url = "", body = {};

  if (p.type === "claude-messages") {
    url = apiBase(p) + "/messages";
    headers["x-api-key"] = key;
    headers["anthropic-version"] = "2023-06-01";
    headers["anthropic-dangerous-direct-browser-access"] = "true";
    body = {
      model: model, max_tokens: cfg.maxTokens || 800, temperature: cfg.temperature == null ? 0.4 : cfg.temperature,
      system: opts.system != null ? opts.system : (cfg.systemPrompt || ""),
      messages: [{ role: "user", content: prompt }],
      stream: cfg.stream !== false
    };
  } else if (p.type === "openai-responses") {
    url = apiBase(p) + "/responses";
    headers["Authorization"] = "Bearer " + key;
    body = { model: model, input: prompt, max_output_tokens: cfg.maxTokens || 800 };
    if (opts.system != null ? opts.system : cfg.systemPrompt) body.instructions = opts.system != null ? opts.system : cfg.systemPrompt;
  } else {
    url = apiBase(p) + "/chat/completions";
    headers["Authorization"] = "Bearer " + key;
    body = {
      model: model, temperature: cfg.temperature == null ? 0.4 : cfg.temperature,
      max_tokens: cfg.maxTokens || 800, stream: cfg.stream !== false,
      messages: [
        { role: "system", content: opts.system != null ? opts.system : (cfg.systemPrompt || "") },
        { role: "user", content: prompt }
      ]
    };
  }

  const res = await fetch(url, { method: "POST", headers: headers, body: JSON.stringify(body) });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error("HTTP " + res.status + " · " + txt.slice(0, 300));
  }

  if (p.type === "openai-responses") {
    const data = await res.json();
    let out = data.output_text || "";
    if (!out && data.output) {
      data.output.forEach(o => (o.content || []).forEach(c => { if (c.text) out += c.text; }));
    }
    if (opts.onDelta) opts.onDelta(out, out);
    return out;
  }

  if (!body.stream) {
    const data = await res.json();
    let out = "";
    if (data.choices) out = (data.choices[0].message || {}).content || "";
    else if (data.content) out = data.content.map(c => c.text || "").join("");
    if (opts.onDelta) opts.onDelta(out, out);
    return out;
  }

  /* SSE streaming */
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "", full = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const parts = buf.split("\n\n");
    buf = parts.pop();
    parts.forEach(chunk => {
      chunk.split(/\n/).forEach(line => {
        const m = line.match(/^data:\s*(.*)$/);
        if (!m) return;
        const data = m[1].trim();
        if (!data || data === "[DONE]") return;
        try {
          const j = JSON.parse(data);
          let delta = "";
          if (j.choices && j.choices[0]) {
            delta = (j.choices[0].delta && j.choices[0].delta.content) || "";
          } else if (j.type === "content_block_delta" && j.delta) {
            delta = j.delta.text || "";
          }
          if (delta) { full += delta; if (opts.onDelta) opts.onDelta(delta, full); }
        } catch (e) { }
      });
    });
  }
  return full;
}

/* selection menu */
function showSelectionMenu(x, y, text) {
  const menu = $("#selMenu");
  const acts = (App.config.selectionMenu || []).filter(a => a.enabled);
  menu.innerHTML = "";
  if (!acts.length) return;
  acts.forEach(a => {
    const b = el("button", "", esc(a.label));
    b.onclick = () => { hideSelectionMenu(); runSelectionAction(a, text); };
    menu.appendChild(b);
  });
  const say = el("button", "", "Speak");
  say.onclick = () => { hideSelectionMenu(); speak(text); };
  menu.appendChild(say);
  menu.classList.add("open");
  const w = menu.offsetWidth, h = menu.offsetHeight;
  menu.style.left = Math.min(window.innerWidth - w - 10, Math.max(10, x - w / 2)) + "px";
  menu.style.top = Math.max(10, y - h - 12) + "px";
}
function hideSelectionMenu() { $("#selMenu").classList.remove("open"); }

async function runSelectionAction(action, text) {
  const pop = $("#aiPop");
  $("#aiPopTitle").textContent = text.length > 46 ? text.slice(0, 46) + "…" : text;
  $("#aiPopBody").innerHTML = "<p class='muted'>Thinking…</p>";
  $("#aiPopMeta").textContent = "";
  pop.classList.add("open");
  const prompt = (action.prompt ? action.prompt + "\n\n" : "") + "Selected text:\n" + text;
  try {
    const out = await askAI(prompt, {
      onDelta: (d, all) => { $("#aiPopBody").innerHTML = inline(all).replace(/\n/g, "<br>"); }
    });
    $("#aiPopBody").innerHTML = inline(out).replace(/\n/g, "<br>");
    $("#aiPopMeta").textContent = now();
    App.queries.unshift({ title: text.slice(0, 80), prompt: action.prompt || action.label, answer: out, time: now() });
    markDirty();
    toast("Saved to the md · AI Queries", 1600);
  } catch (e) {
    $("#aiPopBody").innerHTML = "<p style='color:var(--bad)'>" + esc(e.message) + "</p>";
    $("#aiPopMeta").textContent = "failed";
  }
}

/* ---------------------------------------------------------
   11. settings
--------------------------------------------------------- */
function openSettings(section) {
  const cfg = App.config;
  const body = $("#setBody");
  const ai = cfg.ai || (cfg.ai = {});
  ai.providers = ai.providers || [];
  body.innerHTML = "";
  const T = s => (cfg.uiLang === "zh" && ZH[s]) ? ZH[s] : s;
  const st = document.querySelector("#settings .shead h3");
  if (st) st.textContent = T("Settings");
  $("#setClose").textContent = T("Close");
  $("#setReset").textContent = T("Reset defaults");
  $("#setSave").textContent = T("Save");
  const nav = el("div", "setnav");
  [["ai", "AI"], ["menu", "Selection"], ["voice", "Voice"], ["timer", "Timer"], ["home", "Home"], ["files", "Files"]].forEach(pair => {
    const b = el("button", "", pair[1]);
    b.onclick = () => { const s = document.getElementById("sec-" + pair[0]); if (s) s.scrollIntoView({ block: "start", behavior: "smooth" }); };
    nav.appendChild(b);
  });
  body.appendChild(nav);

  const langRow = el("div", "langrow");
  langRow.appendChild(el("span", "tiny", "Interface · 界面"));
  [["en", "English"], ["zh", "中文"]].forEach(pair => {
    const b = el("button", "langbtn" + ((cfg.uiLang || "en") === pair[0] ? " on" : ""), pair[1]);
    b.onclick = () => { cfg.uiLang = pair[0]; syncPrefs(); markDirty(); openSettings(section); };
    langRow.appendChild(b);
  });
  body.appendChild(langRow);

  /* AI providers */
  const s1 = el("div", "sec"); s1.id = "sec-ai";
  s1.innerHTML = "<h4>AI providers</h4>";
  ai.providers.forEach((p, idx) => {
    const box = el("div", "provider");
    box.innerHTML =
      "<div class='ph'><b>" + esc(p.name || p.id) + "</b><span class='pill'>" + esc(p.type) + "</span>" +
      "<button class='btn sm ghost' data-del='" + idx + "'>Remove</button></div>" +
      "<div class='grid2'>" +
        "<div class='field'><label>Name</label><input data-k='name' value='" + esc(p.name || "") + "'></div>" +
        "<div class='field'><label>Id</label><input data-k='id' value='" + esc(p.id || "") + "'></div>" +
      "</div>" +
      "<div class='field'><label>Type</label><select data-k='type'>" +
        ["openai-completions", "openai-responses", "claude-messages"].map(t => "<option value='" + t + "'" + (p.type === t ? " selected" : "") + ">" + t + "</option>").join("") +
      "</select></div>" +
      "<div class='field'><label>Base URL</label><input data-k='baseUrl' value='" + esc(p.baseUrl || "") + "' placeholder='https://api.openai.com/v1'></div>" +
      "<div class='field'><label>API key <span class='tiny'>(stays in this browser)</span></label><input data-k='key' type='password' value='" + esc(apiKeys[p.id] || "") + "' autocomplete='off'></div>" +
      "<div class='field'><label>Models</label><div class='model-list' data-models></div>" +
      "<div class='rowline' style='margin-top:6px'><input data-newmodel placeholder='model name' style='flex:1;padding:7px 9px;border:1px solid var(--line-2);border-radius:9px'><button class='btn sm' data-addmodel>Add</button><button class='btn sm ghost' data-fetch>Fetch list</button></div></div>";
    s1.appendChild(box);

    const ml = box.querySelector("[data-models]");
    (p.models || []).forEach(m => {
      const tag = el("span", "mtag", "<b>" + esc(m) + "</b>");
      const x = el("button", "", "×");
      x.onclick = () => { p.models = p.models.filter(y => y !== m); box.querySelector("[data-models]").removeChild(tag); };
      tag.appendChild(x); ml.appendChild(tag);
    });
    box.querySelector("[data-del]").onclick = () => { ai.providers.splice(idx, 1); openSettings("ai"); };
    box.querySelector("[data-addmodel]").onclick = () => {
      const v = box.querySelector("[data-newmodel]").value.trim();
      if (!v) return;
      p.models = p.models || []; if (p.models.indexOf(v) < 0) p.models.push(v);
      openSettings("ai");
    };
    box.querySelector("[data-fetch]").onclick = async () => {
      try {
        const key = box.querySelector("[data-k='key']").value.trim();
        apiKeys[p.id] = key; LSset(KEY_KEYS, apiKeys);
        const list = await fetchModels(p, key);
        p.models = list;
        openSettings("ai");
        toast("Loaded " + list.length + " models");
      } catch (e) { toast("Fetch failed: " + e.message); }
    };
    box.querySelectorAll("[data-k]").forEach(inp => {
      inp.onchange = () => {
        const k = inp.dataset.k;
        if (k === "key") { apiKeys[p.id] = inp.value.trim(); LSset(KEY_KEYS, apiKeys); }
        else p[k] = inp.value.trim();
      };
    });
  });
  const addP = el("button", "btn sm", "＋ Add provider");
  addP.onclick = () => {
    ai.providers.push({ id: "p" + Date.now().toString(36), name: "New provider", type: "openai-completions", baseUrl: "https://api.openai.com/v1", models: [], customHeaders: {} });
    openSettings("ai");
  };
  s1.appendChild(addP);
  body.appendChild(s1);

  /* default model */
  const s2 = el("div", "sec");
  s2.innerHTML = "<h4>Default model</h4>";
  const sel = el("select");
  sel.style.cssText = "width:100%;padding:9px 11px;border:1px solid var(--line-2);border-radius:10px;background:#fffefb";
  sel.innerHTML = "<option value=''>— pick one —</option>";
  ai.providers.forEach(p => (p.models || []).forEach(m => {
    const v = p.id + "::" + m;
    sel.innerHTML += "<option value='" + esc(v) + "'" + (ai.defaultModel === v ? " selected" : "") + ">" + esc(p.name + " · " + m) + "</option>";
  }));
  sel.onchange = () => { ai.defaultModel = sel.value; };
  s2.appendChild(sel);
  const sp = document.createElement("textarea");
  sp.value = ai.systemPrompt || ""; sp.placeholder = "System prompt";
  sp.style.minHeight = "70px";
  sp.oninput = () => { ai.systemPrompt = sp.value; };
  s2.appendChild(el("div", "field", "<label style='margin-top:10px'>System prompt</label>"));
  s2.appendChild(sp);
  body.appendChild(s2);

  /* selection menu */
  const s3 = el("div", "sec"); s3.id = "sec-menu";
  s3.innerHTML = "<h4>Selection menu</h4>";
  const toggle = el("label", "check");
  const cb = document.createElement("input"); cb.type = "checkbox";
  cb.checked = !!(cfg.features || {}).selectionAI;
  cb.onchange = () => { cfg.features = cfg.features || {}; cfg.features.selectionAI = cb.checked; };
  toggle.appendChild(cb); toggle.appendChild(el("span", "", "Enable AI menu when I select text"));
  s3.appendChild(toggle);
  if (!Array.isArray(cfg.selectionMenu)) cfg.selectionMenu = defaults().selectionMenu.slice();
  cfg.selectionMenu.forEach((a, i) => {
    const row = el("div", "provider");
    row.innerHTML = "<div class='ph'><b>" + esc(a.label) + "</b><button class='btn sm ghost' data-del>" + (a.enabled ? "On" : "Off") + "</button></div>" +
      "<div class='field'><label>Label</label><input data-k='label' value='" + esc(a.label) + "'></div>" +
      "<div class='field'><label>Prompt</label><textarea data-k='prompt' style='min-height:56px'>" + esc(a.prompt) + "</textarea></div>";
    row.querySelector("[data-del]").onclick = () => { a.enabled = !a.enabled; openSettings("s3"); };
    row.querySelectorAll("[data-k]").forEach(inp => { inp.onchange = () => { a[inp.dataset.k] = inp.value; }; });
    s3.appendChild(row);
  });
  const addA = el("button", "btn sm", "＋ Add action");
  addA.onclick = () => { (cfg.selectionMenu = cfg.selectionMenu || []).push({ id: "a" + Date.now().toString(36), label: "New", prompt: "", enabled: true }); openSettings("s3"); };
  s3.appendChild(addA);
  body.appendChild(s3);

  /* voice */
  const s4 = el("div", "sec"); s4.id = "sec-voice";
  s4.innerHTML = "<h4>Voice</h4>";
  const tts = cfg.tts || (cfg.tts = { mode: "browser", rate: 1 });
  s4.appendChild(el("div", "field", "<label>Mode</label>"));
  const tm = el("select");
  tm.style.cssText = "width:100%;padding:9px 11px;border:1px solid var(--line-2);border-radius:10px;background:#fffefb";
  tm.innerHTML = ["browser", "openai", "custom"].map(m => "<option value='" + m + "'" + (tts.mode === m ? " selected" : "") + ">" + m + "</option>").join("");
  tm.onchange = () => { tts.mode = tm.value; };
  s4.appendChild(tm);

  const oa = tts.openai || (tts.openai = { providerId: "", model: "gpt-4o-mini-tts", voice: "alloy" });
  const oaWrap = el("div", "");
  const provSel = el("select");
  provSel.style.cssText = "width:100%;padding:9px 11px;border:1px solid var(--line-2);border-radius:10px;background:#fffefb";
  provSel.innerHTML = "<option value=''>— provider for speech —</option>" +
    (ai.providers || []).filter(p => p.type !== "claude-messages")
      .map(p => "<option value='" + esc(p.id) + "'" + (oa.providerId === p.id ? " selected" : "") + ">" + esc(p.name) + "</option>").join("");
  provSel.onchange = () => { oa.providerId = provSel.value; };
  oaWrap.appendChild(el("div", "field", "<label style='margin-top:10px'>Speech provider</label>"));
  oaWrap.appendChild(provSel);

  const gridOA = el("div", "grid2");
  const mf = el("div", "field", "<label>Speech model</label>");
  const mi = document.createElement("input");
  mi.value = oa.model || ""; mi.placeholder = "gpt-4o-mini-tts";
  mi.onchange = () => { oa.model = mi.value.trim(); };
  mf.appendChild(mi); gridOA.appendChild(mf);
  const vf = el("div", "field", "<label>Voice</label>");
  const vi = document.createElement("input");
  vi.value = oa.voice || ""; vi.placeholder = "alloy / nova / shimmer";
  vi.onchange = () => { oa.voice = vi.value.trim(); };
  vf.appendChild(vi); gridOA.appendChild(vf);
  oaWrap.appendChild(gridOA);
  oaWrap.appendChild(el("p", "tiny", "Any OpenAI-compatible /audio/speech endpoint works (OpenAI, 火山方舟, DeepSeek 兼容层…)."));

  const script = document.createElement("textarea");
  script.placeholder = "// custom TTS: return a URL or a Blob\nconst r = await fetch(ctx.provider.baseUrl + '/audio/speech', {...});\nreturn url;";
  script.value = tts.customScript || "";
  script.style.minHeight = "90px"; script.style.fontFamily = "var(--mono)"; script.style.fontSize = "12.5px";
  script.oninput = () => { tts.customScript = script.value; };
  s4.appendChild(oaWrap);
  s4.appendChild(el("div", "field", "<label style='margin-top:10px'>Custom script <span class='tiny'>(runs with text, ctx; only used in custom mode)</span></label>"));
  s4.appendChild(script);
  const voiceNote = el("p", "tiny", "Browser voices: " + (TTS.voices.length ? TTS.voices.slice(0, 4).map(v => v.name).join(" · ") : "none detected"));
  s4.appendChild(voiceNote);
  body.appendChild(s4);

  /* pomodoro */
  const s5 = el("div", "sec"); s5.id = "sec-timer";
  s5.innerHTML = "<h4>Pomodoro</h4>";
  const pm = cfg.pomodoro || (cfg.pomodoro = {});
  const grid = el("div", "grid3");
  [["focus", "Focus"], ["break", "Break"], ["longBreak", "Long break"]].forEach(pair => {
    const f = el("div", "field", "<label>" + pair[1] + " (min)</label>");
    const inp = document.createElement("input");
    inp.type = "number"; inp.value = pm[pair[0]] || 0;
    inp.onchange = () => { pm[pair[0]] = Number(inp.value) || 0; resetPomo(); };
    f.appendChild(inp); grid.appendChild(f);
  });
  s5.appendChild(grid);
  const g2 = el("div", "grid2");
  const f1 = el("div", "field", "<label>Long break every</label>");
  const i1 = document.createElement("input"); i1.type = "number"; i1.value = pm.longEvery || 4;
  i1.onchange = () => { pm.longEvery = Number(i1.value) || 4; };
  f1.appendChild(i1); g2.appendChild(f1);
  const f2 = el("div", "field", "<label>Count up</label>");
  const i2 = document.createElement("select");
  i2.innerHTML = "<option value='0'>No — countdown</option><option value='1'>Yes — count up</option>";
  i2.value = pm.countUp ? "1" : "0";
  i2.onchange = () => { pm.countUp = i2.value === "1"; resetPomo(); };
  f2.appendChild(i2); g2.appendChild(f2);
  s5.appendChild(g2);
  const showRow = el("label", "check");
  const cb2 = document.createElement("input"); cb2.type = "checkbox"; cb2.checked = pm.visible !== false;
  cb2.onchange = () => { pm.visible = cb2.checked; $("#pomo").classList.toggle("hidden", !cb2.checked); };
  showRow.appendChild(cb2); showRow.appendChild(el("span", "", "Show the timer"));
  s5.appendChild(showRow);
  body.appendChild(s5);

  /* home lesson */
  const sH = el("div", "sec"); sH.id = "sec-home";
  sH.innerHTML = "<h4>Home lesson</h4>";
  const home = cfg.home || (cfg.home = { auto: true, pattern: "pages/{date}/{date}-*.md", regex: "", fallback: "2026-12-01.md", github: "", branch: "main" });

  const autoRow = el("label", "check");
  const autoCb = document.createElement("input"); autoCb.type = "checkbox"; autoCb.checked = !!home.auto;
  autoCb.onchange = () => { home.auto = autoCb.checked; syncPrefs(); markDirty(); };
  autoRow.appendChild(autoCb); autoRow.appendChild(el("span", "", "Open it automatically when the page starts"));
  sH.appendChild(autoRow);

  const fPat = el("div", "field", "<label>Path pattern</label>");
  const iPat = document.createElement("input");
  iPat.value = home.pattern || ""; iPat.placeholder = "pages/{date}/{date}-*.md";
  iPat.onchange = () => { home.pattern = iPat.value.trim(); syncPrefs(); };
  fPat.appendChild(iPat); sH.appendChild(fPat);
  sH.appendChild(el("p", "tiny", "Tokens: {date} {YYYY} {MM} {DD} {yy}. Relative to index.html, or an absolute URL."));

  const gridH1 = el("div", "grid2");
  const fRx = el("div", "field", "<label>Match regex</label>");
  const iRx = document.createElement("input");
  iRx.value = home.regex || ""; iRx.placeholder = "\\d{4}-\\d{2}-\\d{2}.*\\.md$";
  iRx.onchange = () => { home.regex = iRx.value.trim(); syncPrefs(); };
  fRx.appendChild(iRx); gridH1.appendChild(fRx);
  const fFb = el("div", "field", "<label>Fallback file</label>");
  const iFb = document.createElement("input");
  iFb.value = home.fallback || ""; iFb.placeholder = "pages/index.md";
  iFb.onchange = () => { home.fallback = iFb.value.trim(); syncPrefs(); };
  fFb.appendChild(iFb); gridH1.appendChild(fFb);
  sH.appendChild(gridH1);

  const gridH2 = el("div", "grid2");
  const fGh = el("div", "field", "<label>GitHub repo</label>");
  const iGh = document.createElement("input");
  iGh.value = home.github || ""; iGh.placeholder = "owner/repo";
  iGh.onchange = () => { home.github = iGh.value.trim(); syncPrefs(); };
  fGh.appendChild(iGh); gridH2.appendChild(fGh);
  const fBr = el("div", "field", "<label>Branch</label>");
  const iBr = document.createElement("input");
  iBr.value = home.branch || "main"; iBr.placeholder = "main";
  iBr.onchange = () => { home.branch = iBr.value.trim() || "main"; syncPrefs(); };
  fBr.appendChild(iBr); gridH2.appendChild(fBr);
  sH.appendChild(gridH2);

  const rowH = el("div", "rowline");
  const bOpen = el("button", "btn sm primary", "Open now");
  bOpen.onclick = async () => { const ok = await openHome(false); if (ok) $("#settings").classList.remove("open"); };
  const bToday = el("button", "btn sm ghost", "Fill today’s path");
  bToday.onclick = () => {
    iPat.value = "pages/" + todayTokens().date + ".md";
    home.pattern = iPat.value; syncPrefs();
    toast("Pattern set to " + iPat.value);
  };
  rowH.appendChild(bOpen); rowH.appendChild(bToday);
  sH.appendChild(rowH);
  sH.appendChild(el("p", "tiny", "Order: pattern → folder listing → GitHub API → fallback. On GitHub Pages the folder listing is off, so fill GitHub repo to read the repo's pages folder. An API key is never needed for a public repo."));
  body.appendChild(sH);

  /* files */
  const s6 = el("div", "sec"); s6.id = "sec-files";
  s6.innerHTML = "<h4>Files</h4>";
  s6.appendChild(el("p", "tiny", "<span>Current file: </span>" + esc(App.name || "none")));
  const row = el("div", "rowline");
  const bDir = el("button", "btn sm", "Choose save folder");
  bDir.onclick = async () => {
    try {
      const h = await window.showDirectoryPicker({ mode: "readwrite" });
      await idbSet("dir", h);
      toast("Folder linked: " + h.name);
      $("#setNote").textContent = (App.config.uiLang === "zh" ? "保存到 " : "Saving to ") + h.name;
    } catch (e) { }
  };
  const bSave = el("button", "btn sm primary", "Save now");
  bSave.onclick = () => { saveFile(); };
  row.appendChild(bDir); row.appendChild(bSave);
  s6.appendChild(row);
  s6.appendChild(el("p", "tiny", "Without a folder the file is downloaded each time. With one, saves overwrite quietly."));
  body.appendChild(s6);

  if ((App.config.uiLang || "en") === "zh") localizeSettings(body);

  $("#settings").classList.add("open");
  if (section === "pomodoro") { s5.scrollIntoView({ block: "start" }); }
  if (section === "home") { sH.scrollIntoView({ block: "start" }); }
}

/* ---------- settings localisation ---------- */
const ZH = {
  "Settings": "设置",
  "AI providers": "AI 供应商",
  "Default model": "默认模型",
  "Selection menu": "划词菜单",
  "Voice": "语音",
  "Pomodoro": "番茄钟",
  "Home lesson": "默认主页",
  "Files": "文件",
  "AI": "AI",
  "Selection": "划词",
  "Timer": "计时",
  "Home": "主页",
  "Name": "名称",
  "Id": "标识",
  "Type": "类型",
  "Base URL": "接口地址",
  "API key": "API Key",
  "(stays in this browser)": "（只存在本浏览器）",
  "Models": "模型",
  "Add": "添加",
  "Fetch list": "拉取列表",
  "Remove": "移除",
  "＋ Add provider": "＋ 添加供应商",
  "— pick one —": "— 选择一个 —",
  "System prompt": "系统提示词",
  "Enable AI menu when I select text": "选中文字时弹出 AI 菜单",
  "Label": "名称",
  "Prompt": "提示词",
  "On": "开",
  "Off": "关",
  "＋ Add action": "＋ 添加动作",
  "Mode": "模式",
  "Speech provider": "语音供应商",
  "— provider for speech —": "— 选择语音供应商 —",
  "Speech model": "语音模型",
  "Custom script (runs with text, ctx; only used in custom mode)": "自定义脚本（参数 text、ctx，仅 custom 模式生效）",
  "Any OpenAI-compatible /audio/speech endpoint works (OpenAI, 火山方舟, DeepSeek 兼容层…).": "任意 OpenAI 兼容的 /audio/speech 接口都可用（OpenAI、火山方舟、DeepSeek 兼容层…）。",
  "Focus (min)": "专注（分钟）",
  "Break (min)": "休息（分钟）",
  "Long break (min)": "长休（分钟）",
  "Long break every": "每几轮长休",
  "Count up": "计时方向",
  "No — countdown": "倒计时",
  "Yes — count up": "正计时",
  "Show the timer": "显示番茄钟",
  "Open it automatically when the page starts": "页面打开时自动加载",
  "Path pattern": "路径模板",
  "Match regex": "匹配正则",
  "Fallback file": "兜底文件",
  "GitHub repo": "GitHub 仓库",
  "Branch": "分支",
  "Open now": "立即打开",
  "Fill today’s path": "填入今日路径",
  "Current file:": "当前文件：",
  "Choose save folder": "选择保存文件夹",
  "Save now": "立即保存",
  "Without a folder the file is downloaded each time. With one, saves overwrite quietly.": "没有授权文件夹时每次保存都会下载一份；授权后保存直接覆盖原文件。",
  "Tokens: {date} {YYYY} {MM} {DD} {yy}. Relative to index.html, or an absolute URL.": "可用占位符：{date} {YYYY} {MM} {DD} {yy}；路径相对 index.html，也可以写完整网址。",
  "Order: pattern → folder listing → GitHub API → fallback. On GitHub Pages the folder listing is off, so fill GitHub repo to read the repo's pages folder. An API key is never needed for a public repo.": "解析顺序：路径模板 → 目录列表 → GitHub API → 兜底文件。GitHub Pages 不开目录列表，填上仓库名即可用 API 读取 pages 目录；公开仓库不需要 Key。",
  "Reset defaults": "恢复默认",
  "Save": "保存",
  "Close": "关闭"
};
const ZH_PH = {
  "model name": "模型名",
  "https://api.openai.com/v1": "https://api.openai.com/v1",
  "pages/{date}/{date}-*.md": "pages/{date}/{date}-*.md",
  "pages/index.md": "pages/index.md",
  "owner/repo": "owner/repo",
  "gpt-4o-mini-tts": "gpt-4o-mini-tts",
  "alloy / nova / shimmer": "alloy / nova / shimmer",
  "// custom TTS: return a URL or a Blob\\nconst r = await fetch(ctx.provider.baseUrl + '/audio/speech', {...});\\nreturn url;": "// 自定义语音：返回音频 URL 或 Blob\\nconst r = await fetch(ctx.provider.baseUrl + '/audio/speech', {...});\\nreturn url;"
};
function localizeSettings(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach(n => {
    const raw = n.nodeValue || "";
    const key = raw.trim();
    if (!key || ZH[key] === undefined) return;
    const lead = raw.match(/^\s*/)[0], trail = raw.match(/\s*$/)[0];
    n.nodeValue = lead + ZH[key] + trail;
  });
  root.querySelectorAll("[placeholder]").forEach(i => {
    const p = i.getAttribute("placeholder");
    if (ZH_PH[p]) i.setAttribute("placeholder", ZH_PH[p]);
  });
  root.querySelectorAll("select option").forEach(o => { if (ZH[o.textContent.trim()]) o.textContent = ZH[o.textContent.trim()]; });
}

async function fetchModels(p, key) {
  const base = apiBase(p);
  let url, headers = {};
  if (p.type === "claude-messages") {
    url = base + "/models";
    headers = { "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" };
  } else {
    url = base + "/models";
    headers = { "Authorization": "Bearer " + key };
  }
  const res = await fetch(url, { headers: headers });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const data = await res.json();
  const arr = data.data || data.models || [];
  return arr.map(x => x.id || x.name).filter(Boolean);
}

/* ---------------------------------------------------------
   12. pomodoro
--------------------------------------------------------- */
const Pomo = { mode: "focus", left: 0, running: false, round: 1, tick: null, up: 0, min: false };
function pomoCfg() { return App.config.pomodoro || { focus: 25, break: 5, longBreak: 15, longEvery: 4 }; }
function resetPomo() {
  const c = pomoCfg();
  Pomo.running = false;
  Pomo.left = (c.countUp ? 0 : (c.focus || 25) * 60);
  Pomo.mode = "focus";
  renderPomo();
}
function renderPomo() {
  const c = pomoCfg();
  const box = $("#pomo");
  box.classList.toggle("hidden", c.visible === false);
  box.classList.toggle("running", Pomo.running);
  box.classList.toggle("min", !!Pomo.min);
  $("#pomoMin").textContent = Pomo.min ? "+" : "–";
  $("#pomoMode").textContent = Pomo.mode === "focus" ? "Focus" : (Pomo.mode === "long" ? "Long break" : "Break");
  const secs = c.countUp ? Pomo.up : Math.max(0, Pomo.left);
  const mm = Math.floor(secs / 60), ss = secs % 60;
  $("#pomoClock").textContent = String(mm).padStart(2, "0") + ":" + String(ss).padStart(2, "0");
  $("#pomoRound").textContent = "Round " + Pomo.round + " / " + (c.longEvery || 4);
  $("#pomoToggle").textContent = Pomo.running ? "Pause" : "Start";
}
function pumpPomo() {
  const c = pomoCfg();
  if (!Pomo.running) return;
  if (c.countUp) { Pomo.up++; renderPomo(); return; }
  Pomo.left--;
  if (Pomo.left <= 0) {
    Pomo.running = false;
    try { new AudioContext(); } catch (e) { }
    toast(Pomo.mode === "focus" ? "Focus done — take a break" : "Break over — back to work", 3000);
    if (Pomo.mode === "focus") {
      Pomo.round = Pomo.round % (c.longEvery || 4) + 1;
      Pomo.mode = (Pomo.round === 1) ? "long" : "break";
      Pomo.left = (Pomo.mode === "long" ? (c.longBreak || 15) : (c.break || 5)) * 60;
    } else {
      Pomo.mode = "focus";
      Pomo.left = (c.focus || 25) * 60;
    }
    if (c.autoStart) Pomo.running = true;
    renderPomo();
    return;
  }
  renderPomo();
}

/* ---------------------------------------------------------
   13. files
--------------------------------------------------------- */
function idbOpen() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open("es-studio", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function idbSet(k, v) {
  try { const db = await idbOpen(); await new Promise((res, rej) => { const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").put(v, k); tx.oncomplete = res; tx.onerror = rej; }); } catch (e) { }
}
async function idbGet(k) {
  try { const db = await idbOpen(); return await new Promise((res, rej) => { const tx = db.transaction("kv", "readonly"); const q = tx.objectStore("kv").get(k); q.onsuccess = () => res(q.result); q.onerror = rej; }); } catch (e) { return null; }
}

let dirHandle = null, saveTimer = null;

function markDirty() {
  syncPrefs();
  if (!App.text) return;             /* settings edited with no lesson open */
  App.dirty = true;
  App.state.updated = new Date().toISOString();
  $("#btnSave").classList.remove("saved");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (dirHandle) saveFile(true);
    else LSset("es.draft", { name: App.name, text: serialize(), at: Date.now() });
  }, 1500);
}

async function writeTo(handle, text) {
  const w = await handle.createWritable();
  await w.write(text);
  await w.close();
}

async function saveFile(silent) {
  if (!App.text) { toast("Nothing open yet"); return false; }
  const text = serialize();
  const fname = (App.name || "lesson.md").replace(/\.md$/i, "") + ".md";
  try {
    if (dirHandle) {
      if (dirHandle.queryPermission) {
        const st = await dirHandle.queryPermission({ mode: "readwrite" });
        if (st !== "granted") await dirHandle.requestPermission({ mode: "readwrite" });
      }
      const fh = await dirHandle.getFileHandle(fname, { create: true });
      await writeTo(fh, text);
    } else if (App.handle) {
      await writeTo(App.handle, text);
    } else if (window.showSaveFilePicker) {
      const h = await window.showSaveFilePicker({ suggestedName: fname, types: [{ description: "Markdown", accept: { "text/markdown": [".md"] } }] });
      await writeTo(h, text);
      App.handle = h;
    } else {
      download(text, fname);
    }
    App.text = text;
    App.dirty = false;
    $("#btnSave").classList.add("saved");
    if (!silent) toast("Saved to " + fname);
    return true;
  } catch (e) {
    if (e && e.name === "AbortError") return false;
    if (dirHandle) {
      download(text, fname);
      toast("Folder write failed — downloaded instead");
    } else toast("Save failed: " + e.message);
    return false;
  }
}
function download(text, name) {
  const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
}

function applyDoc(text, name, handle, srcUrl) {
  App.text = text; App.name = name || "";
  App.srcUrl = srcUrl || App.srcUrl || name || "";
  App.baseDir = App.srcUrl.indexOf("/") >= 0 ? App.srcUrl.replace(/[^/]*$/, "") : "";
  if (handle !== undefined) App.handle = handle;
  const d = parseDoc(text);
  App.meta = d.meta || {};
  App.config = applyPrefs(mergeConfig(defaults(), d.config || {}));
  syncPrefs();
  App.state = Object.assign({ progress: {}, answers: {}, drafts: {}, updated: "" }, d.state || {});
  App.notes = d.notes || [];
  App.queries = d.queries || [];
  App.lesson = d.lesson;
  App.dirty = false;
  document.documentElement.style.setProperty("--accent", colorOf("vocabulary"));
  renderLesson();
  renderNotes();
  renderAIHistory();
  resetPomo();
  $("#gate").classList.remove("open");
  try { localStorage.setItem(KEY_LAST, App.srcUrl || name || ""); } catch (e) { }
}

/* ---------------------------------------------------------
   14. AI history
--------------------------------------------------------- */
function renderAIHistory() {
  const body = $("#aiBody");
  body.innerHTML = "";
  if (!App.queries.length) {
    body.appendChild(el("p", "muted small", "No AI answers yet. Select any sentence to ask something — every answer is saved back into the md."));
    return;
  }
  App.queries.forEach((q, i) => {
    const item = el("div", "qitem");
    item.innerHTML = "<div class='h'>" + esc(q.title) + "</div><div class='p'>" + esc((q.prompt || "").slice(0, 90)) + "</div><div class='a'>" + esc(q.answer).slice(0, 220) + "</div>";
    item.onclick = () => {
      $("#aiPopTitle").textContent = q.title;
      $("#aiPopBody").innerHTML = inline(q.answer).replace(/\n/g, "<br>");
      $("#aiPopMeta").textContent = q.time || "";
      $("#aiPop").classList.add("open");
    };
    body.appendChild(item);
  });
}

/* ---------------------------------------------------------
   15. boot & events
--------------------------------------------------------- */
async function openViaPicker() {
  if (!window.showOpenFilePicker) { $("#fileInput").click(); return; }
  try {
    const [h] = await window.showOpenFilePicker({ types: [{ description: "Markdown", accept: { "text/markdown": [".md", ".markdown"] } }], multiple: false });
    const f = await h.getFile();
    const txt = await f.text();
    applyDoc(txt, f.name, h);
  } catch (e) { }
}

/* ---------------------------------------------------------
   13b. home lesson (default page / today's file / repo file)
--------------------------------------------------------- */
function todayTokens() {
  const d = new Date(), p = n => String(n).padStart(2, "0");
  return {
    date: d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()),
    YYYY: String(d.getFullYear()), MM: p(d.getMonth() + 1), DD: p(d.getDate()),
    yy: String(d.getFullYear()).slice(2)
  };
}
function fillPattern(p) {
  const t = todayTokens();
  return String(p || "").replace(/\{(date|YYYY|MM|DD|yy)\}/g, (m, k) => t[k]);
}
function baseNameOf(u) {
  const s = String(u).split("?")[0].split("#")[0];
  const last = s.split("/").filter(Boolean).pop() || s;
  try { return decodeURIComponent(last); } catch (e) { return last; }
}
function assetUrl(u) {
  const s = String(u || "");
  if (!s) return s;
  if (/^(https?:|data:|blob:|file:|\/|#)/i.test(s)) return s;
  return (App.baseDir || "") + s;
}
function looksLikeMd(t) {
  if (!t) return false;
  if (/^\s*<!doctype|<html[\s>]/i.test(t)) return false;
  return /^---\s*\r?\n/.test(t) || /^#\s+/m.test(t);
}
function lessonLike(t) {
  /* a real lesson is more than a stub: it has an H1 and some substance */
  return !!t && t.length > 600 && /^#\s+\S/m.test(t);
}
async function fetchMd(url) {
  try {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) return null;
    const t = await r.text();
    return looksLikeMd(t) ? t : null;
  } catch (e) { return null; }
}
async function listDir(dirUrl) {
  try {
    const r = await fetch(dirUrl, { cache: "no-store" });
    if (r.ok) {
      const txt = await r.text();
      if (/^\s*\[/.test(txt)) {
        try { const j = JSON.parse(txt); return (Array.isArray(j) ? j : []).map(x => (x && x.name) || x).filter(x => typeof x === "string"); } catch (e) { }
      }
      if (/^\s*\{/.test(txt)) {
        try {
          const j = JSON.parse(txt);
          const arr = j.entries || j.files || [];
          return arr.map(x => String((x && (x.name || x.path)) || x).replace(/\/+$/, ""))
            .filter(x => x && /\.md$/i.test(x))
            .map(x => x.split("/").filter(Boolean).pop());
        } catch (e) { }
      }
      const doc = new DOMParser().parseFromString(txt, "text/html");
      const names = Array.from(doc.querySelectorAll("a"))
        .map(a => { try { return decodeURIComponent(a.getAttribute("href") || ""); } catch (e) { return a.getAttribute("href") || ""; } })
        .filter(h => /\.md$/i.test(h))
        .map(h => h.split("/").filter(Boolean).pop());
      if (names.length) return names;
    }
  } catch (e) { }
  /* server.py 的 JSON 目录接口 */
  try {
    const rel = dirUrl.replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/^\.?\//, "");
    const r = await fetch("/api/list?path=" + encodeURIComponent(rel), { cache: "no-store" });
    if (r.ok) {
      const j = await r.json();
      return (j.entries || []).filter(x => x.type === "file" && /\.md$/i.test(x.name)).map(x => x.name);
    }
  } catch (e) { }
  return [];
}
function globToRegex(glob) {
  const s = String(glob || "").split("/").filter(Boolean).pop() || "";
  const body = s.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  try { return new RegExp("^" + body + "$", "i"); } catch (e) { return /\.md$/i; }
}
function repoFromLocation() {
  const host = location.hostname || "";
  if (!/\.github\.io$/i.test(host)) return "";
  const owner = host.split(".")[0];
  const seg = location.pathname.split("/").filter(Boolean)[0];
  return owner + "/" + (seg || owner + ".github.io");
}
async function resolveHome() {
  const h = App.config.home || {};
  const rxSrc = h.regex || "\\d{4}-\\d{2}-\\d{2}[^/]*\\.md$";
  let userRx;
  try { userRx = new RegExp(rxSrc, "i"); } catch (e) { userRx = /\d{4}-\d{2}-\d{2}[^/]*\.md$/i; }

  const filled = fillPattern(h.pattern || "");
  const glob = filled.indexOf("*") >= 0 || filled.indexOf("?") >= 0;
  const dir = filled.indexOf("/") >= 0 ? filled.split("/").slice(0, -1).join("/") + "/" : "";
  const selRx = glob ? globToRegex(filled) : userRx;

  /* 1. literal pattern, e.g. pages/2026-12-01.md */
  if (filled && !glob) {
    const url = filled.replace(/^\.?\//, "");
    const t = await fetchMd(url);
    if (t) return { text: t, name: baseNameOf(url), url: url, via: "pattern" };
  }

  /* 2. directory listing — a local static server or server.py */
  if (dir) {
    const names = (await listDir(dir)).filter(n => /\.md$/i.test(n) && selRx.test(n));
    if (names.length) {
      const today = todayTokens().date;
      const todays = names.filter(n => n.indexOf(today) === 0).sort().reverse();
      const rest = names.sort().reverse();
      const queue = todays.concat(rest).filter((n, i, a) => a.indexOf(n) === i).slice(0, 4);
      let best = null;
      for (const name of queue) {
        const t = await fetchMd(dir + name);
        if (lessonLike(t) && (!best || t.length > best.text.length)) best = { text: t, name: name, url: dir + name, via: "listing" };
      }
      if (best) return best;
    }
  }

  /* 3. GitHub contents API — works on github.io where listings are off */
  const repo = String(h.github || repoFromLocation())
    .replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
  if (repo) {
    const api = "https://api.github.com/repos/" + repo + "/contents/" + encodeURIComponent(dir).replace(/%2F/g, "/") +
      (h.branch ? "?ref=" + encodeURIComponent(h.branch) : "");
    try {
      const r = await fetch(api, { headers: { "Accept": "application/vnd.github+json" }, cache: "no-store" });
      if (r.ok) {
        const arr = await r.json();
        const files = (Array.isArray(arr) ? arr : []).filter(x => x.type === "file" && /\.md$/i.test(x.name) && selRx.test(x.name));
        files.sort((a, b) => String(a.name).localeCompare(String(b.name)));
        const today = todayTokens().date;
        const todays = files.filter(x => String(x.name).indexOf(today) === 0);
        const queue = (todays.length ? todays : files).slice(-3).reverse();
        let best = null;
        for (const f of queue) {
          const t = await fetchMd(f.download_url);
          if (lessonLike(t) && (!best || t.length > best.text.length)) best = { text: t, name: f.name, url: f.download_url, via: "github" };
        }
        if (best) return best;
      }
    } catch (e) { }
  }

  /* 4. fallback file */
  if (h.fallback) {
    const fb = fillPattern(h.fallback);
    const t = await fetchMd(fb);
    if (t) return { text: t, name: baseNameOf(fb), url: fb, via: "fallback" };
  }
  return null;
}

async function openHome(quiet) {
  if (location.protocol === "file:") {
    if (!quiet) toast("Default home needs http(s) — serve the folder or use GitHub Pages.");
    return false;
  }
  const hit = await resolveHome();
  if (hit && hit.text) {
    applyDoc(hit.text, hit.name, null, hit.url);
    if (!quiet) toast("Opened " + hit.name + (hit.via === "pattern" ? "" : " (" + hit.via + ")"));
    return true;
  }
  if (!quiet) toast("Nothing matched today's file. Check Home in Settings.");
  return false;
}

async function boot() {
  App.config = mergeConfig(defaults(), loadPrefs() || {});
  TTS.init();
  try { dirHandle = await idbGet("dir"); } catch (e) { }
  if (dirHandle && dirHandle.queryPermission) {
    try {
      const st = await dirHandle.queryPermission({ mode: "readwrite" });
      if (st === "denied") dirHandle = null;
    } catch (e) { }
  }
  setInterval(pumpPomo, 1000);
  const pomoSaved = LSget(KEY_POMO, null);
  Pomo.min = pomoSaved ? !!pomoSaved.min : window.innerWidth <= 640;
  renderPomo();

  const params = new URLSearchParams(location.search);
  const want = params.get("md");
  if (want && location.protocol !== "file:") {
    const t = await fetchMd(want);
    if (t) { applyDoc(t, baseNameOf(want), null, want); return; }
    toast("Could not load " + want);
  }

  if ((App.config.home || {}).auto) {
    if (await openHome(true)) return;
  }

  let cand = "";
  const base = location.pathname.split("/").pop().replace(/\.html?$/i, "");
  if (base && base !== "index") cand = base + ".md";
  if (!cand) cand = localStorage.getItem(KEY_LAST) || "";
  if (cand && location.protocol !== "file:") {
    const t = await fetchMd(cand);
    if (t) { applyDoc(t, baseNameOf(cand), null, cand); return; }
  }
  $("#gate").classList.add("open");
}

/* events */
$("#btnOpen").onclick = openViaPicker;
$("#gatePick").onclick = openViaPicker;
$("#gateHome").onclick = () => openHome(false);
$("#gateSettings").onclick = () => openSettings("home");
$("#btnSave").onclick = () => saveFile();
$("#btnSettings").onclick = () => openSettings();
$("#setClose").onclick = () => $("#settings").classList.remove("open");
$("#setSave").onclick = () => { LSset(KEY_KEYS, apiKeys); syncPrefs(); $("#settings").classList.remove("open"); markDirty(); toast(App.text ? "Settings saved to the md" : "Settings saved in this browser"); };
$("#setReset").onclick = () => { if (confirm("Reset settings to defaults? Content is untouched.")) { App.config = defaults(); renderLesson(); renderNotes(); renderAIHistory(); openSettings(); markDirty(); } };
$("#settings").onclick = e => { if (e.target.id === "settings") $("#settings").classList.remove("open"); };

$("#fabNotes").onclick = () => { $("#notesPanel").classList.add("open"); renderNotes(); };
$("#notesClose").onclick = () => $("#notesPanel").classList.remove("open");
$("#notesAdd").onclick = addNote;
$("#fabAI").onclick = () => { $("#aiPanel").classList.add("open"); renderAIHistory(); };
$("#aiClose").onclick = () => $("#aiPanel").classList.remove("open");
$("#aiPopClose").onclick = () => $("#aiPop").classList.remove("open");
$("#aiPopCopy").onclick = () => { navigator.clipboard.writeText($("#aiPopBody").innerText).then(() => toast("Copied")); };

$("#pomoToggle").onclick = () => { Pomo.running = !Pomo.running; renderPomo(); };
$("#pomoReset").onclick = resetPomo;
$("#pomoMin").onclick = () => { Pomo.min = !Pomo.min; LSset(KEY_POMO, { min: Pomo.min }); renderPomo(); };
$("#pomo").oncontextmenu = e => { e.preventDefault(); openSettings("pomodoro"); };

/* drag pomodoro */
(function () {
  const box = $("#pomo");
  let sx = 0, sy = 0, ox = 0, oy = 0, dragging = false;
  box.addEventListener("pointerdown", e => {
    if (e.target.tagName === "BUTTON") return;
    dragging = true;
    const r = box.getBoundingClientRect();
    sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
    box.setPointerCapture(e.pointerId);
  });
  box.addEventListener("pointermove", e => {
    if (!dragging) return;
    box.style.left = Math.max(6, ox + e.clientX - sx) + "px";
    box.style.top = Math.max(6, oy + e.clientY - sy) + "px";
    box.style.right = "auto"; box.style.bottom = "auto";
  });
  box.addEventListener("pointerup", () => dragging = false);
})();

/* file input */
$("#fileInput").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  applyDoc(await f.text(), f.name, null);
  e.target.value = "";
};

/* drag & drop */
["dragenter", "dragover"].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); const d = $("#dropzone"); if (d) d.classList.add("hot"); }));
["dragleave", "drop"].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); const d = $("#dropzone"); if (d) d.classList.remove("hot"); }));
document.addEventListener("drop", async e => {
  const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) applyDoc(await f.text(), f.name, null);
});

/* selection menu */
document.addEventListener("mouseup", e => {
  if (!(App.config.features || {}).selectionAI) return;
  const t = e.target;
  if (t && t.closest && t.closest("input,textarea,select,.selmenu,.modal,.drawer")) return;
  setTimeout(() => {
    const sel = window.getSelection();
    const text = sel ? String(sel).trim() : "";
    if (!text || text.length < 2) { hideSelectionMenu(); return; }
    if (!sel.rangeCount) return;
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    if (!rect || !rect.width) return;
    showSelectionMenu(rect.left + rect.width / 2, rect.top, text);
  }, 10);
});
document.addEventListener("mousedown", e => {
  if (!e.target.closest("#selMenu")) hideSelectionMenu();
});
document.addEventListener("scroll", hideSelectionMenu, true);

/* keyboard shortcuts */
document.addEventListener("keydown", e => {
  if (e.target.matches("input,textarea,select")) return;
  if (e.key === "Escape") { hideSelectionMenu(); $("#settings").classList.remove("open"); }
  if (e.key.toLowerCase() === "s" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); saveFile(); }
});

/* autosave + unload */
setInterval(() => { if (App.dirty && dirHandle) saveFile(true); }, 25000);
window.addEventListener("beforeunload", e => {
  if (!App.dirty || !App.text) return;
  try { localStorage.setItem("es.buffer", serialize()); } catch (err) { }
  if (dirHandle) saveFile(true);
  else { e.preventDefault(); e.returnValue = ""; }
});

/* debug hook */
window.ES = { App: App, parse: parseDoc, serialize: serialize, save: saveFile, ask: askAI, openSettings: openSettings, openHome: openHome, resolveHome: resolveHome };

boot();
})();
