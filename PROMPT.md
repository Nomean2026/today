# PROMPT · 每日英语生成器

所有的文件都保存到与当前项目的pages子文件夹里，新建的一个YYYY-MM-DD-slug的文件夹里（这个为当前任务的文件夹）。

这份文件是**唯一的规则书**：命名、结构、语法、学习法、验收标准都在这里。`TEMPLATE.md` 只是空壳，不要往里面写规则。

---

## 0 · 怎么用

1. 把 `TEMPLATE.md` 全文 + 本文件 + 一段素材（知乎回答、新闻、博客、PDF 正文）一起发给 AI。
2. 让 AI 按本文件的规则，输出一份 `YYYY-MM-DD-slug.md`。
3. 保存到与当前项目的pages子文件夹里，新建一个YYYY-MM-DD-slug的文件夹里。

页面只读 md，不读别的。所有作答、便签、AI 回答都写回这个 md。

首次打开后建议在设置里选一个**保存文件夹**（浏览器会记住授权）：之后保存就直接覆盖同名 md，不再弹下载框。部署到 GitHub Pages 时，把页面里选中的文件夹设为仓库目录，保存后 `git push` 即可。API Key 只存在浏览器里，不会写进 md。

## 1 · 命名规则

| 对象 | 规则 | 例 |
| --- | --- | --- |
| 课程 md | `YYYY-MM-DD-<slug>.md`，slug 全小写英文、连字符、3 个词以内，**不许出现中文** | `2026-12-01-first-impression.md` |
| 同课音频（可选） | 与 md 同名，扩展名 `.mp3` / `.m4a` / `.wav` / `.ogg` | `2026-12-01-first-impression.mp3` |
| 单词配图（可选） | `assets/words/<word>.jpg`，900×560 左右 | `assets/words/threshold.jpg` |

`title` / `subtitle` / 页面里一切显示文字都用英文；只有 `Meaning`、`例句`、`Translation`、`Why`、`Model` 这类讲解字段用中文。

**同名音频优先**：把 `2026-12-01-first-impression.mp3` 放在 md 旁边，页面加载时自动探测并优先播放它；没有这个文件才用语音合成（Maya 女声 / Dan 男声，可在设置里换音色）。

## 2 · 文档结构（四个一级标题，顺序固定）

文件头是 YAML front matter，字段固定这几个：

```yaml
---
title: The Sixty-Point Rule          # 页面大标题，英文
subtitle: How to Improve Your…       # 一行副题，英文
date: 2026-12-01
level: CET-6 · CEFR B2–C1
topic: first impressions · self-presentation
source: A Zhihu answer by q9adg, rewritten rather than translated
audio: 2026-12-01-first-impression.mp3   # 可选；留空则自动找同名文件
---
```

```
# 1 · Lesson        内容，给人读的
# 2 · Format        配置，给页面读的
# 3 · Notes & AI    便签与 AI 问答，页面写入
# 4 · State         进度与作答，页面写入
```

第 1 部分必须是**人能直接读懂**的散文、表格、列表，不要塞 JSON。第 2、4 部分各有一个围栏代码块（`config` / `state`），页面解析它们；**不要删掉这两个块**，否则配置与进度会丢。第 3 部分由页面追加便签与 AI 问答，生成时留空标题即可，不要预先写内容。

第 1 部分内部固定五个二级标题，顺序即页面 Tab 顺序：

```
## Vocabulary → ## Reading → ## Listening → ## Speaking → ## Writing
```

## 3 · 各块写法（照抄语法，页面靠这些标记识别）

### 3.1 单词

```markdown
### 1. threshold

- IPA: /ˈθreʃhəʊld/ · n.
- Meaning: 门槛；临界值
- Definition: the level that must be reached before something can happen
- Example: Answer enough of those questions and you clear the threshold.
- 例句: 答对足够多的题，你就过了线。
- Collocation: cross / clear a threshold
- Family: threshold effect
- Visual: assets/words/threshold.jpg
```

`### N. 单词` 起头，`- 键: 值` 一行一条。`Visual` 可以写本地图片路径、完整图片 URL（`https://…`），或者只写一个 emoji（页面会渲染成渐变色块）。**10 个词左右，全部来自本课文章，Example 优先直接引原文句。**

配图建议：优先用能看见"动作或物件"的照片（门、手、蜡封、仪表），不要用抽象插画；同一课十张图保持同一色调，词汇卡才有整册印刷品的感觉。

### 3.2 短故事

`### Word Story` 下写一段话，用 `[[word]]` 标空。空里就是答案，不需要另外写答案表。

### 3.3 题目（词汇测试、阅读理解、听力题通用）

```markdown
**Q1 · Listen** 🔊 threshold
Instruction.
- A. 选项
- B. 选项
- C. 选项
- D. 选项
> Answer: A
> Why: 解析
```

- `**Q1 · 类型**` 起头；`🔊 单词` 表示这道题要先听发音（听写题同理，只是不给选项）。
- 选择题必须有 4 个 `- A.` 到 `- D.`；听写题只写 `> Answer:`。
- `> Answer:` / `> Why:` 是引用行，页面在你点 Check 之前不显示；`Why` 要写"错项错在哪一段"。

### 3.4 句法精读

```markdown
**S1** [Behind the small talk]{adv} [sits]{v} [a private checklist]{s} [— a threshold.]{app}
- Translation: 中文
- Note: 一句讲解
```

`[句子片段]{成分}` 的成分代号固定：`s` 主语 / `v` 谓语 / `o` 宾语 / `c` 表语 / `attr` 定语 / `adv` 状语 / `clause` 从句 / `app` 同位语 / `conj` 连词。**所有片段拼起来必须与原句完全一致（含标点和空格）**，否则高亮会错位。`- Note:` 可以写多条。

### 3.5 播客

```markdown
### Podcast

**Title:** 节目名
**Intro:** 两三句介绍
**Maya** · 角色与说话风格
**Dan** · 角色与说话风格

Maya: 第一句
Dan: 第二句
```

`**名字** · 说明` 声明说话者，之后的 `名字: 台词` 是对白。**550–650 词，两人必须真的意见不同**，要有口头语、打断、一次小让步；禁止轮流演讲。

### 3.6 跟读句 / 重点表达

`### Shadowing` 下每个 `- ` 一句，6 句左右，页面会给每句配「听 / 录 / 对比」。
`### Key Expressions` 下每个 `- 表达 → 中文；说明` 一行。

### 3.7 口语

```markdown
**Q1 · Warm-up**
问题
- Hints: a · b · c
- Frame: ___ , and then ___ .
> Model: 参考答案
```

`### Role Play` 用 `**Interviewer:** 台词` / `**You:** 提示` 交替；`You` 行会渲染成输入框。
`### Retell` / `### One-Minute Talk` 写要求 + `- Checklist:` 条目。

### 3.8 写作

```markdown
### Task 1 — Summary (120–150 words)

要求
- Checklist: 检查项
> Model: 范文
```

`Model` 长度与要求一致（±10%），默认折叠。

## 4 · 学习法（写内容时的判断标准）

1. **一个主题，四种输入，两种输出。** 文章里的词必须在播客里被自然说出、在口语题里被要求使用、在写作题里被检查。
2. **认识 ≠ 掌握。** 每个核心词至少出现四次：词卡、文章、播客、输出任务。
3. **先想后看。** 答案、解析、范文一律折叠，宁可留白也不提前喂答案。
4. **不逐字翻译。** 中文只解释影响理解的地方：长难句结构、词义差别、表达为什么地道。
5. **难度卡在 i+1。** 目标 CEFR B2、六级；素材难就压缩论点，简单就替换高频词，但**不许为了难度编造事实**。
6. **素材是骨头。** 保留原文最反直觉的那个判断和它的代价，不要稀释成正确的鸡汤。

## 5 · 硬性禁止

- 不编造事实、数据、人名、机构、出处；`source` 必须与真实素材一致。
- 英文正文里不夹中文；中文讲解里不写大段英文。
- 不用 `in today's fast-paced society` 这类空转开头。
- 不新增自定义标记；只使用本文件列出的语法。
- 不输出「以下是为你生成的内容」这类开场白，直接给 md。

## 6 · 交稿前自检

1. 每个词是否都在文章里出现过？Example 是否来自原文？
2. 五道阅读题是否覆盖主旨 / 细节 / 推理 / 词义 / 态度？解析是否写了「错项错在哪」？
3. 播客是否 550–650 词？两人是否真的有分歧？
4. `[片段]{成分}` 拼接后是否与原句逐字一致？
5. 第 2、4 部分的代码块是否还在？

## 7 · 一句话版

> 按 `TEMPLATE.md` 的结构和本文件的语法，输出一个 md：10 个来自本文的词 + 450–600 词六级原创文章 + 5 道阅读题 + 2–5 句句法精读 + 550–650 词双人播客 + 跟读句 + 5 道口语题 + 写作两段。素材只用我给的，答案全部折叠在作答之后。

## 8 · 常见偏差

| 现象 | 怎么纠 |
| --- | --- |
| 播客变成两个人轮流念稿 | 加入打断、犹豫、口头语，让 B 至少反驳 A 两次，结尾只部分让步 |
| 词汇和文章对不上 | 把没在正文出现的词换成正文里的词，Example 直接引原句 |
| 五道题全是细节题 | 改第 1、3、5 题为主旨、推理、态度，解析写出错项定位段落 |
| 句法片段拼不回原句 | 把标点留在片段里，逐字核对一遍 |
| 文章变成鸡汤 | 保留那个反直觉的判断（60 分模型）和它的代价，不要只写鼓励 |
