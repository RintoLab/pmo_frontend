# 10 · 已知缺口

整理文档时对照代码发现的差距。分四类：后端已有前端没接、前端已有没用上、
文档与实现冲突、死代码。

---

## 1. 后端已实现、前端未接入

以下能力在后端交接文档（`docs/_legacy/api-frontend-guide.md`）里有完整定义，
但 `src/` 中**完全没有对应调用**（grep `rebase` / `scope` / `preview_blocks` 均为零命中）。

### 提案作用域 `scope`

后端提案有三种作用域：

| `scope` | 改什么 | 需要 `block_id` |
|---|---|---|
| `block`（默认，不传即此值） | 定点改一段 | 是 |
| `title` | 改文档标题 | 否 |
| `document` | 整篇重写（服务端编译成 op 列表） | 否 |

前端 `BlockProposal` 类型**没有 `scope` 字段**，`BlockProposalCreateInput` 也不发。
因此当前只能做 block 级提案；改标题、整篇重写走不通。

争用响应里对应的 `document_scopes`（文档级争用，例如两个话题想要不同标题）
前端同样不解析。

### 提案 rebase

`POST /documents/:id/proposals/:pid/rebase`（无 body）。

当提案是对着旧 revision 编译的，提交会拿到 `409 stale_proposal`——
**正确做法是 rebase，不是重新生成**。前端目前没有这条路径，
遇到 stale 只能让用户重来。

`409 rebase_conflict` 的两种 `details.reason` 也没有处理：
- `diverged`（附 `block_ids`）——需要人裁决；
- `restructured`——期间有人增删或调序了块，rebase 帮不上，必须重新生成。

### `POST /documents/preview_blocks`

`{"markdown": "..."}` → 用服务端同一套规则报告会切成哪些 block。

前端的 Markdown 导入切分在 `src/lib/documentImport.ts` **自己实现**，
所以导入预览与服务端实际落库结果可能不一致。

### 未映射的错误码

`src/api/errors.ts` 的 i18n 映射表里没有：
`stale_proposal`、`rebase_conflict`、`no_change_proposed`、`conflicting_commit`、
`invalid_scope`。这些码目前会原样显示给用户。

---

## 2. 前端已实现、尚未接入界面

### 修订 diff

`src/lib/docDiff.ts`、`src/lib/lineDiff.ts` 与 `src/components/docs/DiffView.tsx`
都已实现并有测试，但 **`DiffView` 没有任何使用者**（grep 只命中定义本身）。

文档页的历史模式当前只列修订标题、时间与 `change_summary`，不渲染 diff。
`DocDiff` / `BlockChange` 类型也还停在 mock 的编号版本（`from`/`to` 是数字），
与真实 API 的 revision id 对不上。

### 首页甘特仍是示例数据

`GanttSchedule.sample` 为 true 时表示 mock。首页工作台的甘特还没换成
`/schedule` + `/history` 真实数据，真实甘特只在 `/planning?tab=gantt`。

### 看板依赖信息缺失

`tasksToBoard` 不查依赖，所以真实看板上 `blocked` 恒为 `false`、
`dependsOn` / `dependents` / `blockedBy` 恒为空数组。
依赖只在任务详情卡与 `/demo/board` 里体现。

同理 `sources` / `sourceChanged`（来源 block、来源变更标记）恒为空，
`BoardSourceBlock` 这条链路尚未接通。

### `pending_review` 列

`BOARD_COLUMN_ORDER` 里有 `pending_review`，但后端任务状态机只有
`open / in_progress / done / cancelled`，所以实际渲染走
`BOARD_LIVE_COLUMN_ORDER`（三列）。这一列是给未来留的。

### `backlog` 不是后端状态

看板的 backlog 列由 `open && planned_start_on == null` 推导。
后端状态机没有这个状态，可见性只存在 localStorage。

---

## 3. 文档与实现的冲突

### 悬浮话题窗

`docs/_legacy/ui-document-workspace.md` §6「明确不要做」列出了
**「屏幕角落的悬浮卡片列」**。当前实现恰恰相反：
`FloatingConversationWindow` 是站点级右下角浮动话题窗，
被 `ChatWindow`（全站）与 `DocumentPage` 同时使用。

实现胜出，旧规格作废。见 [05](05-document-workspace.md#话题右下角浮动窗口)。

### 批注状态模型

所有旧文档都描述批注有 `status: open | resolved | dismissed`，
配 `/resolve` `/dismiss` `/reopen` 端点和提交时的 `resolve_annotation_ids`。

**实现里不存在这些。** 批注只有 `confirmed_at` 一个开关，
端点是 `POST|DELETE .../confirm`，提交字段是 `confirm_annotation_ids`。
旧文档提到的 `source_message_id` 字段也不存在。

### 旧交接文档整体不可信

`docs/_legacy/` 保留原件仅供追溯：

| 文件 | 问题 |
|---|---|
| `api-frontend-guide.md` | 部分接口领先实现（scope/rebase），部分描述与实现冲突（批注状态）；**完全没有覆盖** `/schedule` `/history` `/calibration` `/calendar` `/dependencies` `/jobs` `/documents/:id/{formalize,decompose,decomposition,file_breakdown}` `/annotations/:id/{confirm,reply}` |
| `document-annotations.md` `document-conversations.md` `document-working-session.md` | 后端设计稿，批注状态模型已过时 |
| `ai-document-cli.md` | 标注「未实现」的 CLI + skill 设计 |
| `implementation-plan-collaborative-review.md` | **另一个仓库**（Elixir umbrella）的执行计划，与本仓库无关 |
| `ui-document-workspace*.md` | UI 规格，与当前实现有明确冲突（见上） |
| `pi-session-channel.md` | 前端相关部分基本准确，已并入 [04](04-realtime.md)；§5（Elixir `PiSession` API）与 §7（`mix test`）是后端内容 |

---

## 4. 死代码

以下组件**没有任何引用**（路由已改为重定向）：

| 文件 | 现状 |
|---|---|
| `src/pages/documents/DocumentListPage.tsx` | `/documents` 已重定向到 `/` |
| `src/pages/projects/ProjectListPage.tsx` | `/projects` 已重定向到 `/` |
| `src/pages/sessions/SessionsPage.tsx` | `/sessions` 已重定向到 `/conversations` |

`src/components/docs/DiffView.tsx` 严格说不算死代码——它是**待接入**（见 §2）。

`src/types/docs.ts` 尾部一批标了 `@deprecated` 的 mock 阅读器类型
（`DocSummary` / `DocDetail` / `DocVersion` / `DocumentStatus` / `DocBlock.kind` /
`DocBlock.heading_level`）仍被 `src/api/mock/` 与 demo 页引用，
demo 页下线后可一并清掉。

---

## 5. 已知的临时方案

| 项 | 说明 |
|---|---|
| `API_TOKEN` 随产物公开 | 部署级共享 token 写进 `runtime-config.js`，浏览器可见。账号登录做完后可从运行时配置移除 |
| 无账号体系 | 「当前用户」靠 `/actors` 里挑一个 human actor 顶替 |
| `/demo/annotations` `/demo/board` | 临时体验页，走本地 mock 不持久化 |
| 无文档树 | `revision.parent_id` 是版本链；文档树父节点、改归属、反向链接、取消归档都等后端 |
