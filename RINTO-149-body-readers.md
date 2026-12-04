# RINTO-149：正文阅读入口

本次只改阅读，不改写入。基线：RINTO-130 中确认的 Document 行为、前端 `9c6d8da`。`MarkdownContent` 让同一份正文作为 `ReferenceResolutionProvider` 的输入和 `BlockView` 的内容；后者经 `InlineMarkdown` / `RintoReference` 展示并跳转。块引用的 `document_id` 来自解析响应，`?block=` 来自引用的块 ID，不由页面自行推断。

| 页面 / 场景 | 正文字段 | 渲染路径 | 验证 |
| --- | --- | --- | --- |
| Facts：当前、候选 A/B、命中证据、历史详情 | `statement`、`evidence` | `RecordBody` → `MarkdownContent`；空值仍提示未提供。历史条目标题为无交互 `MarkdownSummary` | `KnowledgeUI.test.tsx`；`check-document-reader.mjs` 从 Fact 和正式文档分别点击块引用，核对相同 URL、活动块和键盘焦点；`check-knowledge-confirmation.mjs` 覆盖比较、确认、历史中的裸 HTTPS 链接 |
| Habits、Skills 详情 | `body` | `RecordBody`；Habit 列表链接内只呈现 `MarkdownSummary` | 共用上述组件测试；知识库浏览器脚本经过两类详情 |
| 草稿本概览、列表 | `description` | 概览已有 `MarkdownContent`；列表条目是链接，使用无交互摘要 | `check-worksets.mjs`，代码核对 |
| 草稿本文档当前版、编辑预览、冲突中服务端版本、版本历史 | `markdown` | `SketchbookDocument`、`WorksetDocumentPanel` 已用 `MarkdownContent`；设计帧仍走隔离预览 | `check-worksets.mjs`（预览、冲突、恢复）；`sketchbook.test.ts` |
| 需求卡片、引用直达、编辑预览 / 列表 | `description` | 已有 `MarkdownContent` / `MarkdownSummary` | `MarkdownContent.test.tsx`、`check-requirement-references.mjs` |
| 任务详情（含只读） | `description` 投影为 `BoardCard.body` | `TaskMarkdown` → `MarkdownContent`，不以能否编辑决定阅读方式 | `MarkdownContent.test.tsx`、`check-requirement-references.mjs`；只读分支代码核对 |
| 文档批注及回复 | `content` 投影为 `body` | 展开使用 `MarkdownContent`，引用不嵌套在定位按钮内；折叠摘要无交互。原文摘录、定位及回复输入独立 | `check-document-reader.mjs` 核验批注及回复的链接、卡片定位和折叠 |
| 正式文档、历史快照、提案正文 / 说明 | 块 `content`、提案 `content` / `change_summary`、修订 `change_summary` | 文档块及预览原用 `BlockView` + provider；提案详情说明使用 `MarkdownContent`。列表、历史选择和提案装配按钮使用无交互摘要；标题仍是标题 | `check-document-reader.mjs`、`DiffView.test.tsx`；提案说明、列表代码核对 |
| 个人资料、操作者选择、项目、提示快捷方式 | 操作者和项目 `description`、`prompt` | 资料编辑框原样；聊天和令牌选择中的操作者说明用禁用链接的 `InlineMarkdown`，保留选择器和 tooltip 的键盘行为。此基线未发现项目说明或拒绝理由的独立正文阅读页；快捷方式只编辑、比较或把原文填入输入框 | `ChatAgentControl.test.tsx`、调用点核对 |

**边界。** 知识记录仍支持点击正文里既有的裸 HTTP(S) 地址；这是 `RecordBody` 启用的兼容选项，不改变正式文档或代码样例，也不参与站内解析。`Habit.reference`、Skill artifact、来源/审计字段沿用原有呈现。Webhook 地址、原型源码、文本编辑区、源码差异不进入正文阅读路径；不增加目标类型、不改解析器或权限策略。正式文档支持的 Markdown 子集没有扩展。

**本地复验。** `pnpm test`、`pnpm run lint`、`pnpm build`，随后运行 `for name in knowledge-confirmation document-reader worksets requirement-references; do node scripts/check-$name.mjs || exit 1; done`（必要时设 `CHROME_PATH`）。浏览器跑真实页面、路由和组件，API 使用本地 HTTP 样例；不是后端写入或生产权限联调。未逐个在浏览器点击每一个盘点入口。
