# 前端对接指南

针对 `openapi.yaml` 描述的 `/api/v1`，补充**每个资源是什么、为什么这么设计、怎么用**。
字段级细节以 `openapi.yaml` 为准，两者冲突时以 `openapi.yaml` 和代码为准。

---

## 0. 全局约定

| 项 | 说明 |
|---|---|
| Base URL | `/api/v1`，开发环境 `http://localhost:4000/api/v1` |
| 格式 | 请求与响应均为 JSON；**仅附件上传**用 `multipart/form-data` |
| 认证 | **没有。** 全部接口公开，`Actor` 也不带任何认证字段 |
| 分页 | **没有。** 所有列表一次返回全部（详见 §12） |
| ID | UUIDv7 字符串。**按 id 升序即按创建时间升序**，可直接当排序键 |
| 时间 | ISO-8601，微秒精度，UTC |
| `PUT` / `PATCH` | 完全等价，`PUT` 只是别名，语义都是局部更新 |

### 响应包裹

单个资源与列表都包在 `data` 里：

```json
{ "data": { "id": "0193...", "...": "..." } }
{ "data": [ { "...": "..." } ] }
```

**三个例外**（`data` 之外还有兄弟字段）：
- `POST /documents/{id}/proposals` → 另有 `live_proposals`、`contended`
- `POST /tasks/{id}/split` → 另有 `children`
- `GET /ai_models` → 另有 `status`

### 错误

统一形状，HTTP 状态码 + 机器可读的 `error` + 面向人的 `message` + 结构化 `details`：

```json
{
  "error": "unresolved_contention",
  "message": "The block has competing proposals that nobody has decided.",
  "details": { "block_ids": ["0193..."] }
}
```

**请对 `error` 分支，不要对 `message` 分支** —— 后者是给人看的，措辞会变。

常用码：

| HTTP | `error` | 含义 |
|---|---|---|
| 400 | `bad_request` | 查询参数不合法（如 `status=nope`） |
| 404 | `not_found` | 资源不存在 |
| 409 | `stale_document` | 提交基准已过期，`details.current_revision_id` 给出当前值 |
| 409 | `unresolved_contention` | 选中的 block 有未裁决的争用 |
| 409 | `stale_proposal` | 整篇重写提案是对着旧 revision 编译的。**去 rebase，不要重新生成**，见 §7 |
| 409 | `rebase_conflict` | rebase 需要人裁决。`details.reason` = `diverged`（附 `block_ids`）或 `restructured` |
| 409 | `task_already_claimed` | 任务已被别人领走，`details.assignee_id` 是赢家。**不要重试**，换一个 |
| 409 | `task_state_conflict` | 任务当前状态没有这条边，或目标是汇总节点。`details.status` / `details.kind` |
| 409 | `dependency_cycle` | 挂上这个 `parent_id` 会让任务树成环，`details.cycle` 是会闭合的链 |
| 409 | `task_state_conflict`（删除时）| 节点还有子任务，先清空 |
| 422 | `validation_error` | `details` 是 `{字段: [错误信息]}` |
| 422 | `task_not_splittable` | 任务已经是汇总节点，或已经 done / cancelled，拆不动 |
| 422 | `invalid_estimate` | 三点估时不全、无序、为负，或打在汇总节点上。`details` 是 `{field, reason}` |
| 422 | `unknown_block` / `nothing_to_commit` / `annotation_not_found` … | 见 §7 |
| 422 | `no_change_proposed` / `conflicting_commit` / `invalid_scope` | 同上，见 §7 |

---

## 1. 先理解三层模型（最容易做错的地方）

这套系统把「AI 协同审阅」拆成三层，**互不代替**：

| 层 | 资源 | 是什么 | 频率 | 谁读 |
|---|---|---|---|---|
| **结论** | `annotations` + `replies` | 定点意见、决定 | 低 | 人 |
| **过程** | `conversations` + `messages` | 多轮推理、试探、澄清 | 高 | 主要是 AI |
| **改动** | `block_proposals` → `revision` | 对文档的实际修改 | 显式提交 | 人审、人选 |

`tasks`（§10）**不在这三层里**，它在另一个平面：文档定义要做什么，任务追踪谁在做、做到哪。
它引用文档，不参与文档的编辑循环 —— 别用 Task 承载 AI 改文档的过程。

贯穿性原则，UI 设计不要违反：

1. **人不直接写文档，人只做决定。** AI 写，人审、人选、人提交。
   任何「让人手动编辑一段正文」的交互都要先质疑 —— 想要另一个版本，正确路径是**去话题里说**
2. **过程与结论分离。** 聊天流水进 `messages`，结论进 `annotation_replies`。
   不要把聊天记录写进追评
3. **关系是派生的。** 「这条批注被哪些话题聊过」由 `message_refs` 反查，没有关联表

---

## 2. Actors（人与 AI 人格）

`GET|POST /actors`，`GET|PATCH|PUT /actors/{id}`（**无删除**）

一张表同时表示人和 AI，用 `kind` 区分：`human` | `ai`。这是刻意的 ——
批注、追评、消息、提案都由「某个 actor」产生，人和 AI 在这些地方**一视同仁**，
UI 不需要两套归因逻辑。

AI 专属字段：`provider`、`model`、`thinking_level`、`system_prompt`、`injection_profile`、`enabled`。
可用的 provider/model 取值来自 `GET /ai_models`。

`kind` 创建后不可改。

---

## 3. Projects / Repos / Credentials

- `GET|POST /projects`，`GET|PATCH|PUT|DELETE /projects/{slug}` —— **用 slug 定位，不是 id**
- `GET|POST /projects/{project_slug}/repos`，`GET|PATCH|PUT|DELETE /projects/{project_slug}/repos/{id}`
- `GET|POST /repo_credentials`，`GET|PATCH|PUT|DELETE /repo_credentials/{id}`

要点：

- `DELETE /projects/{slug}` 是**归档不是删除**：`status` 转 `archived`，返回 204，幂等。
  `GET /projects` 只列 active，`GET /projects/{slug}` 归档的也能取到
- `status` 不能通过 `PATCH` 改，只能用 `DELETE` 归档，且**不可恢复**
- 仓库是**只读**的 Git 引用，供 AI 读代码用；`last_synced_at` / `last_sync_error` 是同步状态
- **凭据的 `token` 永不返回**。响应只有 `id` / `name` / `username`

---

## 4. Documents & Revisions（文档与版本）

```
GET|POST /documents
POST     /documents/preview_blocks
GET|DELETE /documents/{id}
GET|POST /documents/{document_id}/revisions
GET      /documents/{document_id}/revisions/{revision_id}
```

### 模型

文档 = **稳定身份**（`documents`）+ **不可变版本链**（`document_revisions`）。
正文和标题都在 revision 里，文档本身只有 `project_id` 和归档状态。

每个 revision 是**全量 block 快照**，不是 diff。block 有两个 id：

- `block_id` —— **跨 revision 稳定**，标识「同一段」。批注、提案都锚在它上面
- 快照行自己的主键 —— 不对外暴露

### 读

- `GET /documents` → 每篇带 `latest_revision` 的**摘要**（无 blocks）。
  `?project_id={uuid}` 过滤，`?project_id=none` 只看未归属的。已归档的文档不出现
- `GET /documents/{id}` → `latest_revision` **带完整 blocks**（含 `block_id`、`content`、`position`、`actor_id`）

### 写

`POST /documents` —— **正文整篇 markdown 传上来，服务端切 block**：

```json
{
  "title": "项目计划",
  "project_id": "0193...",
  "change_summary": "初稿",
  "actor_id": "0193...",
  "markdown": "## 背景\n\n正文\n\n## 目标\n\n正文"
}
```

切分规则：**顶层的 `#` / `##` / `###` 每个小节一个 block**，`####` 及更深跟着所属小节走；
代码块、列表、引用内部的 `#` 是内容，不切。整篇文档的 block 都记在 `actor_id` 名下
（有 block 产生时它是必填的）。`title` 是标题的**唯一来源**，正文里的 `#` 不会被当成标题，
一篇正文可以有好几个 `#`。

正文按解析出的 AST 重新渲染后入库，所以格式会被规范化：列表符号统一成 `-`，
表格补齐分隔行，个别字符会被转义。渲染结果不变，字节会变 ——
**导入界面不要拿原文和返回的 block 逐字比对**，会有差异，且是预期内的。

一个值得知道的痕迹：列表后面紧跟代码块或另一个列表时，中间会多出 `<!-- end list -->`。
渲染时它是注释，看不见；只有在编辑 block 原文时才会看到。它是必需的分隔，不要过滤掉。

`POST /documents/preview_blocks`（`{"markdown": "..."}`）用同一套规则报告会切成哪些 block，
**不创建任何东西**。给「导入」界面做预览用：

```json
{ "data": { "blocks": [{ "position": 0, "content": "## 背景\n\n正文" }] } }
```

`POST /documents/{id}/revisions` —— **直接改文档的低阶通道**：

```json
{
  "base_revision_id": "0193...",
  "change_summary": "...",
  "block_ops": [
    { "op": "update",       "block_id": "...", "actor_id": "...", "content": "新正文" },
    { "op": "insert_after", "after_block_id": "...", "actor_id": "...", "content": "新段" },
    { "op": "move_after",   "block_id": "...", "after_block_id": "..." },
    { "op": "delete",       "block_id": "..." }
  ]
}
```

`after_block_id: null` 表示插到最前。`base_revision_id` 与最新不符 → `409 stale_document`。

> ⚠️ **AI 的改动不要走这个接口。** AI 必须走提案（§7）。
> 这条通道留给「人明确知道要改成什么」的场景，以及 CLI 建文档。

`DELETE /documents/{id}` 同样是**归档**，返回 204。

---

## 5. Annotations（结论层）

```
GET|POST         /documents/{document_id}/annotations
GET|PATCH|PUT|DELETE /documents/{document_id}/annotations/{id}
POST             /documents/{document_id}/annotations/{id}/resolve
POST             /documents/{document_id}/annotations/{id}/dismiss
POST             /documents/{document_id}/annotations/{id}/reopen
GET              /documents/{document_id}/annotations/{id}/conversations
POST             /documents/{document_id}/annotations/{annotation_id}/replies
PATCH|PUT|DELETE /documents/{document_id}/annotations/{annotation_id}/replies/{reply_id}
```

### 锚定

批注挂在**文档身份**上，不挂 revision —— 所以升版本不会丢批注。可选锚点：

- `block_id` —— 锚在哪一段（可空，表示整篇级批注）
- `block_text` / `selected_text` —— 创建时的**文本快照**，无位置偏移

正文变了之后快照对不上，是**正常现象**，UI 应据此提示「原文已改」而不是报错。

### status：三态，只有人能推动

`open`（默认）| `resolved`（采纳并已改文档）| `dismissed`（看过，决定不做）

**关键约束：`status` 不在创建和更新的 payload 里。** `POST` / `PATCH` 带上 `status` 会被静默忽略。
它只能通过三个专用动作变更 —— 目的是防止「编辑一下措辞」顺手把批注关掉。

| 动作 | 效果 |
|---|---|
| `POST .../resolve` | → `resolved`。可选 body `{"resolved_by_revision_id": "..."}` 记录是哪次修改解决的 |
| `POST .../dismiss` | → `dismissed`，**并清空** `resolved_by_revision_id`（没改文档，就没有 revision 解决它） |
| `POST .../reopen` | → `open`，**并清空** `resolved_by_revision_id` |

`resolved_by_revision_id` 非空 ⟺ `status == "resolved"`，可以放心依赖这个不变量。

**`dismissed` ≠ 删除。** 前者是「这条意见成立，但答案是不」，记录保留；
后者是「这条批注本来就不该存在」（贴错文档、重复提交），才用 `DELETE`。
删除会级联删掉全部追评，并让引用过它的话题指向空。

### 列表过滤

`GET .../annotations` 支持组合：

- `?block_id={uuid}` —— 某一段的；`?block_id=none` —— 无锚点的
- `?status=open|resolved|dismissed`
- `?pending_conclusion=true` —— **「有结论待你处理」**：`status=open` 且存在来自对话的追评

列表**不含**追评；`GET .../annotations/{id}` 才带全量追评（按 `position` 升序）。

### 追评

承载**结论**，不承载聊天流水。`position` 单调递增，**删除不重排**（会留空洞，正常）。
可选 `source_message_id` 指向结论出自哪条对话消息 —— UI 应据此提供「看讨论过程」的跳转。

### 锚点标记：四档

这是 UI 上最需要照做的一处：

| 样式 | 条件 | 数据来源 |
|---|---|---|
| ○ 空心 | `status=open`，无话题在跑 | `status` |
| ● 实心/脉冲 | 有话题正在讨论它 | `GET .../annotations/{id}/conversations` 里有 `hot=true` 的 |
| ❗ 高亮（最扎眼） | **有结论待处理** | `pending_conclusion=true` |
| 无标记 | `resolved` / `dismissed` | `status` |

> ⚠️ **不要按「用户看过了」清除标记。**
> 那会导致：AI 讨论完写回结论 → 用户瞄一眼 → 标记消失 ——
> 可批注根本没解决、文档也没改。而那恰恰是最需要用户处理的时刻。
> **只有 `status` 变成 `resolved`/`dismissed` 才清除。**

一条批注被 2 个话题讨论就在标记旁显示 `2`，点开列出这些话题。

---

## 6. Conversations & Messages（过程层）

```
GET|POST      /conversations
GET|PATCH|PUT /conversations/{id}
POST          /conversations/{id}/close
GET|POST      /conversations/{conversation_id}/messages
GET           /conversations/{conversation_id}/messages/{id}
```

### 话题不属于任何文档

`conversations` **没有** `document_id`，也**没有** `annotation_id`，所以它不在 `/documents/...` 下面。
理由：「对比《A》和《B》」是一个跨两篇文档的话题，它不属于其中任何一篇。

它涉及什么，由消息上的 `refs` 派生 —— 而且还保留了「**何时**被拉进上下文」这个信息，
这是关联表给不了的。

### 冷 / 热

| 字段 | 含义 |
|---|---|
| `pi_session_id` | 声称在承载这个话题的 pi 进程。**非空只是声称** |
| `hot` | **真的有活进程在跑**。派生字段，请用这个判断 |
| `replay_pending` | 刚起了新进程，下一条消息还欠它最近的对话。后端自理，前端只需知道这解释了为什么某次回复会慢 |
| `assistant_actor_id` | 这个话题**在跟哪个 AI 人格对话**。**没设的话发消息会被拒**（`assistant_actor_required`），所以建话题时就该带上 |

冷是**常态不是故障**：消息都还在，足以重建话题。
进程有数量上限（默认 8），最闲的会被驱逐转冷 —— **但正在等人回答的永不驱逐**。

**没有「开热」接口，也不需要。** 你不可能和一个冷对话对话 —— 所以正在被聊的那个话题
按定义就是热的。**发第一条消息就是开热这个动作**，后端自己处理，前端完全不用管。

`POST /conversations/{id}/close` = **转冷不是删除**：关掉进程，消息一条不少。
**话题没有删除接口**，因为它是唯一能回答「这段为什么改成这样」的东西。

### 标题：建话题时不用取

建话题**不用传 `title`**。第一条用户消息落库后，后端会在后台用一次独立的小模型调用
从这条消息（和它的 refs 标题）生成标题，模型不可用时退回到从消息本身截取。
**不阻塞回复**，所以标题通常在第一轮回答前后才出现。

| 字段 | 含义 |
|---|---|
| `title` | 话题名。**未命名时是 `null`** |
| `title_source` | `null` = 还没人命名，系统仍可能自动命名；`auto` = 系统生成；`manual` = 人取的 |

- **`title: null` + `title_source: "manual"`** = 用户**主动清空**了标题，后端不会再自动命名。
  这和「还没命名」不是一回事，渲染「未命名话题」时两者看起来一样，但不要因此去催后端重命名
- **`PATCH /conversations/{id}` 带上 `title` 就算人取的**（传 `null` 也算），此后自动命名永不覆盖
- 建话题时传了非空 `title`，同样记为 `manual`
- 空话题（一条消息都没有）**不会**被命名
- 标题写好后会通过 WebSocket 推 `conversation_updated`（见 §11），**不用轮询**

#### 谁来生成标题

不是配置项，是**运行时选一个 actor**：

```
GET /settings                     → {"data": {"title_actor": <actor> | null}}
PUT /settings/title_actor         { "actor_id": "019..." }   // 换人
PUT /settings/title_actor         { "actor_id": null }       // 空出来
```

- `title_actor` 必须是**启用中的 AI actor**（human 会 422，disabled 也会 422）
- **没选 / 选中的被停用或删除** → 回退到该话题自己的 `assistant_actor_id`，命名照常进行
- 响应永远是**完整的一份 settings**，直接替换本地状态即可；未知 key 是 404（角色由后端定义，不是前端建的）
- 设置页可以直接拿 `GET /actors` 的列表当选项，选中的那个 `id` PUT 上来

### 消息

**只能追加和读取，没有修改和删除** —— 对话是过程记录。

`POST /conversations/{id}/messages`：

```json
{
  "actor_id": "0193...",
  "role": "user",
  "content": "第 3 节和第 1 节矛盾吗？",
  "refs": [
    { "type": "document",   "id": "0193..." },
    { "type": "annotation", "id": "0193...", "document_id": "0193..." },
    { "type": "proposal",   "id": "0193...", "document_id": "0193..." },
    { "type": "project",    "slug": "my-project" },
    { "type": "attachment", "id": "0193..." }
  ]
}
```

- `role` 只能是 `user` | `assistant`
- `content` 存**原始文本**，不要传拼接好的上下文。重放时会按**当前**文档状态重新展开 refs，
  存展开结果等于三周后把旧快照喂回模型
- `position` 由后端分配，单调递增
- **没有 `conversation` 类型。** 展开一条 ref 只渲染它自身，不跟随它的指针 ——
  而对话是唯一做不到这点的形状（它的每条消息又带 refs）。话题之间要传递信息，
  引用的是**结论**（批注）和**提案**，不是聊天流水

响应里每个 ref 有两组信息，**用途不同，别只用一组**：

| 字段 | 用途 |
|---|---|
| `payload` | 客户端原样发来的 ref map，**重放用这个** |
| `ref_type` / `ref_id` | 规范化后的可索引形式，**反查用这个** |
| `position` | refs 的展开顺序 |

两者不能互推：project 用 `slug` 不用 `id`。`ref_id` 可能为 `null`（如 slug 已失效），
这只影响那一条的反查，不影响重放。

列表分页用 `?after_position=N&limit=M`（`limit` 1–200），按 `position` 升序。

---

## 7. Proposals / 争用 / Commit（改动层）

```
GET|POST /documents/{document_id}/proposals
GET      /documents/{document_id}/proposals/{id}
POST     /documents/{document_id}/proposals/{id}/decide
POST     /documents/{document_id}/proposals/{id}/rebase
GET      /documents/{document_id}/contentions
GET      /documents/{document_id}/conversations/{conversation_id}/blocks
POST     /documents/{document_id}/commit
```

### 核心概念

两个 revision 之间**没有第二套 blocks**，只有「最新 revision + 挂在上面的提案」。
一篇文档一份工作副本，所有话题共享 —— 所以文档**永远不会分叉**，
分歧被压到 block 粒度，由人做选择而不是文本合并。

### 三种作用域

提案不再只关于一个 block。`scope` 决定它占哪个槽：

| `scope` | 改什么 | 键 | 需要 `block_id` |
|---|---|---|---|
| `block`（默认） | 一个 block 的正文 | `block_id` | 是 |
| `document` | 整篇的块序列 | `document_id` | **否** |
| `title` | revision 的标题 | `document_id` | **否** |

`scope` **可以完全不传**，默认 `block` —— 不认识作用域的客户端行为不变。

`document` 存在的理由:块级提案落地时只可能是一次 `update`，所以**拆段、合段、增删段、调序**
在它那里根本没有词汇。整篇重写才有。

`title` 单独一种而不是塞进 `document` 的 markdown 里:标题存在 revision 上，
**永远不从正文读**（正文里的 `#` 只是普通结构），所以任何 markdown 都带不动它。

### 提案身份 = 一个话题一个槽

同一话题连改五次是**同一个意图在迭代**，第五次会**就地改写**同一行，不会产生五条。
数据库用两个部分唯一索引强制:块级按 `(block_id, conversation_id)`，
另两种按 `(document_id, conversation_id, scope)`。

`scope` 在第二个索引里，所以**一个话题可以同时持有一条 title 提案和一条 document 提案** ——
它们改的是不同的东西，互相不是替代关系。

于是冲突判据极简：

```
某 block 上 live 提案数 == 1  →  有改动，无争议
某 block 上 live 提案数 >= 2  →  争用，需要人裁决
```

没有锁、没有版本号、没有先写者优先。

> **作用域之间不是互相的选项。** 同一 block 上两条提案在竞争「这段接下来写什么」，
> 二选一有意义。document 提案不是在竞争某一段，它主张整个序列（包括哪些块还存在）——
> 「这两个选哪个」在它们之间不成立，也**不能一起提交**。见下面的 Commit。

### 提案

`POST /documents/{id}/proposals`：

```json
{
  "block_id": "0193...",
  "conversation_id": "0193...",
  "actor_id": "0193...",
  "content": "改写后的整段正文"
}
```

响应比较特别：

```json
{ "data": { "...proposal..." }, "live_proposals": 2, "contended": true }
```

**`contended` 要立刻反馈给发起的话题** —— 让它知道有人也在动这段，
它可能就不会继续在「我的版本一定会赢」的假设上往下推。这是告知，不是阻塞。

- `block_id` 必须是最新 revision 里存在的 block，否则 `422 unknown_block`
- `status` / `decided_by_actor_id` 传了会被忽略
- `block_ops` 传了会被**丢掉**（不是报错）—— op 列表只能由服务端从 markdown 编译，
  详见下面 `document` 作用域

#### `scope: "title"` —— 改标题

```json
{
  "scope": "title",
  "conversation_id": "0193...",
  "actor_id": "0193...",
  "content": "上线流程遗漏检查"
}
```

`content` 就是标题字符串。`block_id` 传了会被忽略。

标题争用是**能二选一的**（不像 document vs block），所以走同一个 `decide` 端点，
见「争用与裁决」。

#### `scope: "document"` —— 整篇重写

```json
{
  "scope": "document",
  "conversation_id": "0193...",
  "actor_id": "0193...",
  "content": "## 灰度\n\n先 5% 再 50%\n\n## 回滚\n\n...",
  "change_summary": "把回滚拆成独立一节"
}
```

`content` 是**整篇 markdown**，按和建文档时同一套规则（`##` / `###` 切分）切块。
`change_summary` 可选，会在提交时带进 revision —— 整篇 diff 最需要一句话开场。

响应里多两个字段：

```json
{
  "data": {
    "scope": "document",
    "content": "## 灰度\n\n...",
    "block_ops": [
      { "op": "update", "block_id": "0193...", "actor_id": "0193...", "content": "..." },
      { "op": "insert_after", "after_block_id": "0193...", "actor_id": "0193...", "content": "..." },
      { "op": "delete", "block_id": "0194..." }
    ],
    "change_summary": "把回滚拆成独立一节",
    "base_revision_id": "0193..."
  },
  "live_proposals": 1,
  "contended": false
}
```

**`block_ops` 是给你渲染 diff 用的** —— 不要让人肉眼比对两篇正文。它由服务端编译，
客户端传进来的会被丢掉（能自己传 op 的调用方可以写出任何 markdown 都产生不了的 revision）。

四种 op:`update` / `insert_after` / `delete`,以及理论上的 `move_after`
（当前的编译器不产生它,见 §12）。`after_block_id` 为 `null` 表示插到文档最前面。

**没变的块不会出现在 `block_ops` 里**,而且**改了内容的块也尽量保留原 `block_id`** ——
这是刻意的:批注锚在 block_id 上,别人的提案也按 block_id 指认。只有真正的增删和移动才换 id。

两种拒绝：

- markdown 等于现有文档 → `422 no_change_proposed`（提交它会写出和父版一样的 revision）
- `content` 不是字符串 → `422 invalid_markdown`

### 读：每个话题看到的文档

`GET /documents/{id}/conversations/{conversation_id}/blocks`

```json
{
  "data": [{
    "block_id": "0193...", "position": 0,
    "content": "这个话题自己的提案内容，没有提案则是已提交的正文",
    "proposal_id": "0193...", "proposed": true,
    "other_proposals": 1
  }],
  "document_proposal": null
}
```

`other_proposals` **只有数量，没有别人的正文** —— 这是刻意的：
调和版本是人的决定，给出计数只是为了让话题知道自己不是唯一在动这段的。

`document_proposal` 在这个话题**持有整篇重写**时非空，内容就是那条提案（含 `block_ops`）。

**它在 `data` 旁边而不在里面。** 整篇重写不是逐块覆盖 ——
把它摊成每个块的 `content` 就得给还没有 id 的新段落编造 id。
所以看到它非空时,**渲染它的 `block_ops` 作为 diff,而不是上面这份块列表**;
块列表描述的仍然是「不算这条重写的话,文档现在是什么样」。

### 争用与裁决

`GET /documents/{id}/contentions`

```json
{
  "data": [
    { "block_id": "0193...", "proposals": [ ... ] }
  ],
  "document_scopes": [
    { "scope": "title", "proposals": [ ... ] }
  ]
}
```

`data` 是活跃提案 ≥ 2 的 **block** 及其全部竞争提案。
块级争用**有位置**（在 block 上），所以可以标在文档上，视觉权重与 ❗ 同级。

`document_scopes` 是文档级的争用（两个话题想要不同标题，或不同的整篇重写）。
**它们不在 `data` 里,因为标不到任何一个 block 上** —— 摊成「它涉及的每个块都争用了」
会给用户一个点了也没用的按钮:按块裁决 settle 不了一场关于整篇的争论。
UI 上它应该出现在文档头部或标题旁,不是正文里。

出口只有两个：

| 出口 | 做法 |
|---|---|
| **选择其一** | `POST /proposals/{id}/decide`，body `{"actor_id": "..."}` |
| **开个话题决定** | 新建话题，把两条提案 + 两个来源话题作为 refs 喂进去 |

**没有「手动融合」。** 想要第三版，去话题里说。

`decide` 对三种作用域都是同一个调用 —— **只点名一个提案,不用传 scope 也不用传 block_id**。
提案自己知道它在哪场争论里,服务端据此找同槽的竞争者：

| 提案的 scope | 竞争者是 |
|---|---|
| `block` | 同一个 block 上其他话题的提案 |
| `title` | 同一篇文档上其他话题的 title 提案 |
| `document` | 同一篇文档上其他话题的整篇重写 |

**跨作用域没有「二选一」。** block 提案和 document 提案不是彼此的替代品 ——
落选的块级提案是在整篇重写**提交时**被 `superseded`，不是被 `decide` 打成 `rejected`。

> ⚠️ **裁决 ≠ 提交。** `decide` 只把落选的转 `rejected`，
> **赢家仍是 `live`**，还要走 commit 才落地。
> 所以 `decide` 返回的提案 `status` 是 `"live"`，这不是 bug。

**提案永不删除**，只做状态流转（`live` → `accepted` / `rejected`）。
「为什么选了 A 不选 B」是这套系统最值钱的记录。默认列表会带上已裁决的，
只看还站着的请加 `?status=live`。

### Commit —— 三件事的交汇点

`POST /documents/{id}/commit`：

```json
{
  "actor_id": "0193...",
  "base_revision_id": "0193...",
  "block_ids": ["0193...", "0194..."],
  "resolve_annotation_ids": ["0193..."],
  "source_conversation_id": "0193...",
  "change_summary": "对齐术语"
}
```

**一个事务里同时做三件事**：

1. 用选定提案创建新 revision
2. 把 `resolve_annotation_ids` 里的批注标为 `resolved`，指向本次 revision
3. 被采用的提案转 `accepted`

第 2 条尤其重要：**commit 是批注 resolve 唯一自然的发生地点** ——
只有这一刻，人既做了决定又改了文档。所以提交界面**应该带「本次解决了：批注 1、批注 3」的勾选**。
一次讨论涉及 3 条批注可能只解决 2 条，所以是逐条勾选，不是批量关闭。

其他规则：

- **`block_ids` 省略** = 提交所有「恰好一条活跃提案」的 block，自动跳过争用的
- **逐 block 可取舍**：选中的 block 有未裁决争用 → `409 unresolved_contention`，
  `details.block_ids` 给出是哪些。**但不影响其他 block** —— 去掉它们再提交即可
- 设计建议：**默认全部勾选**，想退回的才动手
- `base_revision_id` 过期 → `409 stale_document`
- 没有任何可提交的 → `422 nothing_to_commit`
- 批注不属于本文档 → `422 annotation_not_found`，**整个事务回滚，什么都不会写**

**不要给「小改动」开自动提交的例外。** 一旦有例外，用户就得开始猜「这次是自动的还是要我审的」，
信任从这里开始崩。正确做法是让 commit 足够便宜。

#### 标题会被顺带提交

不用做任何事:**恰好一条**活跃 title 提案会被自动采纳带进 revision,
和块级「恰好一条就走」的策略一致;有两条就是争用,留下等裁决,revision 继承父版标题。

两个连带：

- **只有 title 提案、没有任何块提案时,提交也是合法的** —— 改标题也是改动,
  不再算 `nothing_to_commit`
- 你**手动传 `title`** 时它赢,但**不会 settle 任何 title 提案** ——
  自己敲词不等于对别人的提案做了决定,那些提案仍是 `live`

#### 提交整篇重写

```json
{
  "actor_id": "0193...",
  "base_revision_id": "0193...",
  "document_proposal_id": "0193...",
  "resolve_annotation_ids": ["0193..."]
}
```

**必须点名,不会被默认采纳。** 它 settle 每一个块,隐式落地等于在没人做选择的情况下
丢掉别人的工作 —— 所以不带 `document_proposal_id` 的提交完全不会碰它。

三条只对这条路径成立的规则：

| 规则 | 错误 | 为什么 |
|---|---|---|
| 不能和 `block_ids` 一起传 | `422 conflicting_commit` | 它不是若干改动之一,它就是整个序列 |
| 提案必须是对着**当前** revision 编译的 | `409 stale_proposal` | 它携带着自己没碰过的块的 op,套用旧的会把期间落地的一切 revert 掉 |
| 落地后其他 live 提案全部 `superseded` | — | 它们的锚点可能已经不在新 revision 里了 |

`stale_proposal` 的 `details` 给出 `base_revision_id`（提案的）和 `current_revision_id`（当前的）。
**恢复办法不是重新生成,是 rebase** —— 见下一节。

被 `superseded` 的是**块级和 document 级**的提案。**title 提案不受影响** ——
标题没有锚点可丢,无争用的那条还会被顺带采纳。

> **反方向不需要你做任何事。** 提交块级改动会推进文档,
> 这本身就让待定的 document 提案变陈旧 —— 谁先落地谁让对方失效,
> 不需要锁,也不需要你在 UI 上禁用什么。

### Rebase —— 把整篇重写搬过新落地的改动

`POST /documents/{id}/proposals/{proposal_id}/rebase`（无 body）

document 提案一旦遇到 `409 stale_proposal`，**不要**回头让模型重新生成 ——
那会白花一次模型往返,还会丢掉人已经做过的 review。调这个接口。

服务端做三方合并:提案写作时的那版、提案想要的、现在实际的。逐块判定：

| 情况 | 结果 |
|---|---|
| 只有提案改了这块 | 用提案的 |
| 只有别人改了这块 | 用别人的（提案对它没意见） |
| 两边改成一样 | 就是它 |
| **两边改得不一样** | **冲突** |
| 提案删了这块,而别人改过它 | **冲突**（删掉会静默丢弃那次编辑） |
| 提案新增的块 | 保留 |

成功 → `200`,返回**同一条提案**（`id` 不变），`base_revision_id` 已更新，
`content` 和 `block_ops` 都是合并后的结果。可以直接提交。

**幂等** —— 已经是最新的提案调它会原样返回,所以你不需要先判断该不该调。

两种非成功：

- `409 rebase_conflict` —— `details.reason` 是 `"diverged"` 时,`details.block_ids`
  给出两边写法不同的块。**粒度就是块**,和普通争用一样,所以 UI 可以复用同一套呈现,
  人做的也是同一种决定。此时提案**没有任何改动**,还站在原处
- `422 no_change_proposed` —— 合并完发现没什么可改了,别人已经把它想做的事做了。
  这条提案可以弃掉

`details.reason` 还有 `"restructured"`：期间有人**重构**了文档（增删或调序块，
只有直连 `POST /revisions` 能做到）。这种不合并，需要重新生成。

### 跨文档提交

revision 是 per-document 的，所以一次讨论改 N 篇 = **N 个 revision**，
前端对 N 篇各调一次 `/commit`。**没有跨文档的提交实体** ——
「这次讨论改了什么」靠 `source_conversation_id` 反查，不是存起来的东西。

---

## 8. Attachments（图片）

```
POST   /attachments          # multipart/form-data
GET    /attachments/{id}
GET    /attachments/{id}/content
DELETE /attachments/{id}
```

上传用 `multipart/form-data`，字段 `file` + `actor_id`。**不是 base64 JSON** ——
base64 大三分之一，且必须先解码才能校验。

限制：≤ 4.5 MB、≤ 8000 px（超限分别是 `413 image_too_large` / `422`）。
建议前端先降采样，这是成本问题不只是限制问题。

`GET /{id}/content` 返回原始字节（带正确 `Content-Type`），**给前端渲染用** ——
刷新之后聊天记录里只有 id 没有字节，引用的图仍要显示出来。可直接用作 `<img src>`。

---

## 9. AI Models

`GET /ai_models` → 本机 pi 运行时支持的 provider / model 列表，用于配置 AI actor。

响应除 `data` 外带一个 `status`：`{ state, loading, updated_at, error }`。
**请对 `state` 分支**，`error` 是给运维看的诊断文本。

`POST /ai_models/refresh` 触发重新发现。

---

## 10. Tasks（执行层：WBS、分发与统计）

Task 是**执行层**：开发者（或 AI）领一个实现任务、读文档、写代码、回报状态。
它**消费**文档，不承载文档的编辑过程 —— 那是话题 + 提案的事（§6 / §7）。
两者不在同一层，`document_id` 只是「照着哪份文档做」的指针。

### 四条正交的轴

最容易做错的地方，是把它们混成一个字段：

| 轴 | 字段 | 谁写 |
|---|---|---|
| 是活还是封面 | `kind` | 建的时候定；`split` 往上翻，掏空自动往下翻 |
| 归属 | `project_id`（必填）、`parent_id`、`document_id` | 建任务 / `PATCH` |
| 分发 | `assignee_id` | `assign` / `claim` / `release` |
| 进度 | `status` | 四个事件端点，或（汇总节点）由子任务派生 |
| 工作量 | `estimate` | `POST` / `PATCH` 传整个对象，或（汇总节点）由子任务求和 |

**有人认领 ≠ 已经开工。** 一个 `open` 的任务可以已经有 `assignee_id`。
反过来 `release` 一个 `in_progress` 的任务，它仍然是 `in_progress` —— 活还在，只是没人干。

### WBS：一棵树，一种资源

`kind: "summary"` 的任务是**汇总节点**，是一堆活的封面，不是活本身。
它和普通任务在同一张表、同一个列表、同一套过滤里 —— WBS 就是一棵树，
拆成两种资源的话每个列表都要写两遍。

汇总节点身上，作用于「活」的动作全部被拒（409 `task_state_conflict`，`details.kind` 是 `"summary"`）：

```
assign / claim / release  ✗
start / complete / cancel / reopen  ✗
```

**它的 `status` 是子任务的汇总，读的时候算出来的，不是存的。**

| 子任务 | 父的 status |
|---|---|
| 没有子任务 | `open`（还没拆，不是已完成） |
| 全 `open` | `open` |
| 全 `done`，或 `done` + `cancelled` 混合 | `done`（这块交付了，被砍的部分是路上丢的） |
| 全 `cancelled` | `cancelled` |
| 其他 | `in_progress` |

嵌套的汇总节点会一路往下递归。

> ⚠️ **`kind` 不是一个 status 值，这是刻意的。** 汇总节点身上最有信息量的字段恰恰是
> status（「这一大块整体做到哪了」）。如果用 `status: "summary"` 表示它是封面，
> 这个汇总值就没地方放了。

### 拆分：一件活变成一堆活

WBS 最常见的一步，就是「先建了一个任务，做着做着发现是三件事」。所以 `kind` 不是冻死的，
只是**不能用 `PATCH` 改** —— 这个翻转有代价（`assignee_id`、`started_at`、`completed_at` 全部让位），
不该跟改标题挤在同一个请求里。

```
POST /tasks/{id}/split
{ "children": [ { "title": "Schema" }, { "title": "Endpoint" } ] }
```

一个事务里：`kind` 翻成 `summary`、清掉负责人和两个时钟、把 children 建在它下面。
响应里 `children` 和 `data` 并列（第三个有兄弟字段的端点）—— 刚拆完的人需要新建那批的 id。

- **`children` 可以不传**，甚至可以是空数组。翻转本身就是这个操作，
  空的汇总节点读作 `open`（还没拆），已有任务之后用 `PATCH {parent_id}` 挪进来
- children 一律建成 `kind: "work"`。某个 child 本身也要变成封面，就再对它 `split` 一次
- **已经是 `summary`，或者已经 `done` / `cancelled`，拒绝**（422 `task_not_splittable`，
  `details.current_status` 给出实际状态）。做完的活不是一个装未完成工作的容器
- 某个 child 不合法 → 422 `validation_error`，`details.children` 按**请求里的下标**分组，
  整个拆分回滚

### 掏空一个封面，它自动变回一件活

反方向不需要请求，也没有对应的端点：**汇总节点失去最后一个子任务的那一刻，
自动变回 `kind: "work"`，`status` 重置为 `open`**。

一个没有子任务的封面是棵树里的死行 —— 它领不了、做不了，也没有东西可以汇总。

两条掏空的路都会触发：

```
DELETE /tasks/{child_id}                    删掉最后一个子任务
PATCH  /tasks/{child_id} {parent_id: ...}   把最后一个子任务挪走
```

> ⚠️ **这是关于「被掏空」的规则，不是关于「是空的」。**
> 直接建的 `kind: "summary"`、或者 `split` 时没传 `children` —— 这些从来没有过子任务的封面
> **不会**被降级。那是「还没拆」，降级等于在记录意图的同时把意图撤销。

> ⚠️ 结构性操作（删、挪）之后**重新拉一次 WBS**。
> 被降级的是*父节点*，而响应里只有你操作的那个子任务（`DELETE` 更是 204 无 body）。

### 删除：不是 cancel 的同义词

```
DELETE /tasks/{id}   → 204
```

- **`cancel` 是「这活不做了」的记录**，任务留在树里
- **`DELETE` 是「这行本来就不该存在」** —— 比如 AI 拆错了一版，当场推翻

**还有子任务的节点拒绝删除**（409 `task_state_conflict`，`details.reason`）。
外键是 `nilify_all`，硬删会让子任务静默变成顶层任务 —— WBS 悄悄摊平比被拒绝糟得多。
先清空，再删。

`parent_id` 的约束：必须指向**同项目的汇总节点**（否则 422），
且不能把一棵子树挂到自己底下（409 `dependency_cycle`，`details.cycle` 给出会成环的链）。

拿 WBS 的根：`GET /projects/{slug}/tasks?parent_id=none`。
列表是**平铺按创建时间升序**，不是树序 —— 每行都带 `parent_id`，
要树自己拼一次；要队列的人不用先拆树。

### 估时：三点，单位分钟

```json
"estimate": { "optimistic": 120, "likely": 240, "pessimistic": 480, "expected": 260 }
```

`expected` 是 **PERT 加权** `(o + 4m + p) / 6` 四舍五入，**只读**，不用传。

**单位是分钟。** 因为 WBS 要求和，整数加起来是精确的；再粗的单位就得先规定「一天算几小时」，
那不是这个 API 该决定的事。前端愿意显示成「4h」还是「0.5d」自己换算。

写的时候整个对象一起传：

```
POST /projects/{slug}/tasks   { "title": "...", "estimate": {...} }
PATCH /tasks/{id}             { "estimate": {...} }
PATCH /tasks/{id}             { "estimate": null }   ← 清空
```

> ⚠️ **`estimate_optimistic` 这类扁平字段不可写。** 只认 `estimate` 对象。
> 单独设一个点会绕过「三个一起给」和「必须有序」两条规则，所以那三个列对外根本不存在。

违规返回 **422 `invalid_estimate`**，`details` 是 `{field, reason}`：

| 情况 | `field` | `reason` |
|---|---|---|
| 只给了一部分 | 缺的那个 | `must be given with optimistic, likely, and pessimistic` |
| `optimistic > likely` | `likely` | `must be ordered` |
| `likely > pessimistic` | `pessimistic` | `must be ordered` |
| 负数或不是整数 | 那一个 | `must be a non-negative whole number of minutes` |
| 打在汇总节点上 | `estimate` | `a summary node takes its estimate from its children` |

**半个三点估算不是「估得粗一点」，是坏的** —— 算不出 expected value，所以要么三个都给，要么一个都别给。

#### 汇总节点：求和 + 一个诚实的计数

和 status 一样，封面的 `estimate` 是**读的时候对后代求和**算出来的，不存。
`split` 会把原任务的估时一起清掉 —— 块值多少由它的组成部分决定，
拆开之前那个「还不知道里面装什么」时候的猜测不算数。

```json
{ "kind": "summary",
  "estimate": { "optimistic": 90, "likely": 180, "pessimistic": 330, "expected": 185 },
  "unestimated_tasks": 1 }
```

> ⚠️ **`unestimated_tasks` 是「任务条数」，不是分钟。** 名字带 `_tasks` 就是为了这个 ——
> 它周围全是以分钟计的数，一个光秃秃的 `unestimated` 会被读成时间量。
>
> 它的含义是：这个封面底下有几个 work 后代**压根没填估时**，也就是上面那个求和漏掉了几条。
> 跳过一半树的求和，渲染出来和完整的求和一模一样 —— 只有这个数能区分，所以**必须和 `estimate` 一起看**。
> `work` 行上它是 `null`（估时本身就回答了这个问题）。

底下一个估时都没有时，`estimate` 是 **`null` 而不是 0** —— 0 是「这块不要钱」，那是没人说过的话。

### 分发：推和拉写同一个字段

```
POST /tasks/{id}/assign   {actor_id}   PM 指派，覆盖当前负责人
POST /tasks/{id}/claim    {actor_id}   自己领，仅当无人认领
POST /tasks/{id}/release                放回池子
```

`assign` 是权威的，直接覆盖，**不需要先 release**。
`claim` 是会输的那半：服务端是一条 `UPDATE ... WHERE assignee_id IS NULL`，
两个 agent 同时领只会有一个赢家。

> ⚠️ **`task_already_claimed`（409）不要重试。** 任务已经有主了，
> `details.assignee_id` 告诉你是谁。正确反应是换一个任务，不是退避重试。

**可领取池** = `GET /projects/{slug}/tasks?kind=work&assignee_id=none&live=true`。

`kind=work` 不能省 —— 汇总节点永远没有 `assignee_id`，不过滤的话它们会混进池子，
而它们是领不走的。`assignee_id=none` 和 `parent_id=none` 也都必须显式写出来，
因为不传这个参数意味着「不过滤」。

### 状态机：一个事件一个端点

```
open ──start──▶ in_progress ──complete──▶ done

cancel:  open / in_progress ──▶ cancelled
reopen:  done / cancelled ──▶ open
```

```
POST /tasks/{id}/start      需要有 assignee，否则 409
POST /tasks/{id}/complete   只能从 in_progress
POST /tasks/{id}/cancel
POST /tasks/{id}/reopen
```

**`PATCH /tasks/{id}` 不接受 `status`，也不接受 `kind`。**
status 走事件端点，kind 走 `split`（或掏空后自动降级）。和批注一样：改措辞不能顺手把它做完。走错了边返回 409 `task_state_conflict`，
`details.status` 是实际状态 —— UI 应该据此刷新，因为这通常意味着别人已经动过它了。

几条由状态决定的字段，别自己维护：

| 字段 | 什么时候有值 |
|---|---|
| `started_at` | `start` 打上。`cancel` **保留**（真干过），`reopen` 清掉（那次开始不作数了） |
| `completed_at` | `complete` 打上，`reopen` 清掉。`cancel` 永远不打 |
| `assigned_at` | 跟着当前负责人走：改派会重打，`release` 清空 |

### 列表与过滤

`GET /projects/{slug}/tasks`，按创建时间升序（和批注、话题相反）——
backlog 从前面开始做，最老的未完成任务就是等最久的那个。

| 参数 | 说明 |
|---|---|
| `kind` | `work` / `summary` |
| `status` | 单个状态；汇总节点上匹配的是**派生后**的值 |
| `parent_id` | UUID，或 `none` = 树根 |
| `assignee_id` | UUID，或 `none` = 无人认领 |
| `document_id` | 按实现依据的文档筛 |
| `live` | `true` = 未完成（open/in_progress），`false` = done/cancelled |
| `overdue` | `true` = 未完成且过了 `due_on` |

**`overdue` 只算未完成的。** 迟交过的任务「曾经晚了」，不是「一直晚着」——
否则这个数只会涨不会跌。

### 统计

`GET /projects/{slug}/tasks/stats` 一次返回看板表头需要的全部计数，
不用把全量任务拉下来自己算：

```json
{ "data": {
  "total": 42,
  "unassigned": 7,
  "overdue": 3,
  "by_status": { "open": 12, "in_progress": 8, "done": 21, "cancelled": 1 },
  "by_assignee": [
    { "actor_id": "0193...", "counts": { "open": 1, "in_progress": 3, "done": 5, "cancelled": 0 } }
  ],
  "estimate": {
    "total":     { "optimistic": 4800, "likely": 9600, "pessimistic": 19200, "expected": 10400 },
    "remaining": { "optimistic": 1200, "likely": 2400, "pessimistic": 4800,  "expected": 2600 },
    "unestimated_tasks": 9,
    "unestimated_tasks_remaining": 4
  }
} }
```

- **汇总节点不计入任何一个数。** 封面是子任务的重述，算进去等于每件活数两遍，
  总数会随「拆得多细」而变
- `by_status` **永远带齐四个键**（含 0）。看板的列不该随数据变来变去
- `by_assignee` 只含手上至少有一个任务的 actor，按 `actor_id` 排序；
  **无人认领的不在里面**，它是独立的 `unassigned`，不是一个 id 为 null 的人
- `estimate.total` 是「这个项目曾经被认为值多少」，`remaining` 只算 `open` + `in_progress`
- **`unestimated_tasks` 是条数不是分钟**，要和 `total` 一起读；`unestimated_tasks_remaining`
  和 `remaining` 一起读。对半个 backlog 求的和，渲染出来和对全部求的和长得一样
- 一个估时都没有时 `total` / `remaining` 是 `null`，不是 0
- 要显示人名，用 `GET /actors` 自己关联 —— 这里只给 id

---

## 11. WebSocket：实时对话

REST 负责持久化，**实时聊天走 WebSocket**。

- 端点：`/socket`（Phoenix Socket，可用 `phoenix.js`）
- Topic：**`conversation:{conversation_id}`**
- **无认证**（见 §12）

```js
const socket = new Socket("/socket", {})
socket.connect()

// 按话题寻址，不是按 pi 进程
const channel = socket.channel(`conversation:${conversationId}`, {})
channel.join()
```

**按话题寻址而不是按进程寻址**，这带来两件事：

1. **join 不启动任何进程** —— 用户点开只是想读，不该为此开一个 pi
2. **频道比进程活得久** —— pi 挂掉时你收到一条 `exit`，但**频道还在**。
   再发一条消息就会起一个新进程，你不需要重新 join、也不需要去查新的 id

**离开频道不会让话题转冷。** 转冷是显式的 `close` 消息，或 `POST /conversations/{id}/close`。

### 客户端 → 服务端

| 事件 | payload | 说明 |
|---|---|---|
| `prompt` | `{message, refs?, images?, actor_id?, on_missing_refs?, streamingBehavior?}` | 正常对话 |
| `command` | `{type: "get_state", ...}` | 原始 RPC 命令。**需要进程已在跑，不会去启动一个** |
| `answer` | `{ui_id, value \| confirmed \| cancelled}` | 回答 AI 的提问 |
| `pending_ui` | `{}` | 重新拉取待回答的问题 |
| `close` | `{}` | 转冷：关进程，消息一条不少，频道保留 |

`prompt` 的 `refs` 与 §6 消息的 refs 同构。**任何一个 ref 解析失败，整条 prompt 被拒**，
不会「悄悄丢掉引用后照发」—— 半个问题比没有问题更糟，模型会自信地回答一份它根本没看到的文档。

失败分两种，处理方式不同：

| `reason` | 含义 | 前端该做什么 |
|---|---|---|
| `ref_not_found` | 引用的东西**没了**（文档归档、附件删除）。`details.refs` 列出**全部**失效项 | 弹窗列出来问「忽略并发送？」；用户确认后带 `"on_missing_refs": "skip"` 重发 |
| `invalid_ref` | 引用**格式错**（缺 `document_id`、未知 type） | 这是前端 bug，不要提供「忽略」，直接报错 |

`skip` 时失效的引用不会凭空消失，而是渲染成 `<reference status="unavailable">` 标记 ——
否则模型面对「精简这段」却没有「这段」，还完全不知道本该有东西，跟悄悄丢掉没区别。

> **为什么需要这个开关**：失效的引用**可能来自重放的历史消息**，前端删不掉它们。
> 没有这个开关，一个三周前引用过、现已归档的文档会让整个话题**永远打不开**。

带 `actor_id` 时，这条用户消息会**自动落库**；没带就只聊不记录。

第一条消息还会**自动开热**（话题没有 pi 进程时起一个）。可能的失败：

| `reason` | 含义 |
|---|---|
| `assistant_actor_required` | 话题没设 `assistant_actor_id`，不知道该以谁的身份回答 |
| `session_limit_reached` | 所有运行中的会话都卡在等人回答，而这些永不驱逐。提示用户去关一个 |
| `agent_unavailable` | pi 起不来 |
| `not_running` | 只可能来自 `command` / `answer` —— 它们不会去启动进程 |

### 服务端 → 客户端

| 事件 | 说明 |
|---|---|
| `event` | 对话帧：`message_start` / `message_update` / `message_end` / `turn_start` / `turn_end` |
| `ui_request` | AI 在等人回答 |
| `ui_resolved` | `{ui_id}`，该问题已被（可能是另一个标签页）回答 |
| `pending_ui` | join 后立即推送一次，让晚到的客户端也能看到几小时前的提问 |
| `conversation_updated` | `{data}`，话题自身那一行变了 —— 目前只有「刚被自动命名」这一种。`data` 与 `GET /conversations/{id}` 的 `data` 同构，直接拿去更新详情标题和列表 |
| `exit` | pi 进程结束。**频道不关**，再发消息即起新进程 |

`conversation_updated` **推给该话题的全部订阅者**，不只是发起 prompt 的那条连接 ——
标题得送到另一个标签页去。它可能在 `turn_end` 之后才到，属于正常；
原有的 `turn_end` 后刷新列表可以保留，作为兜底。

流式渲染用 `message_update`；**落库只在 `message_end`**（后端自动做，前端不用管）。

### 「等你回答」不能省

pi 的提问**永不超时**。一个话题卡在等人回答，不去点就永远卡着，进程也一直占着。
这是并发设计里**唯一不能省的 UI 元素** —— 必须在话题列表和 tab 角标上体现。

四种提问（`select` / `confirm` / `input` / `editor`）都必须提供**「取消 / 跳过」**，
AI 会把取消当作「用户拒绝回答」并继续往下走。

---

## 12. 已知缺口与限制

按对前端的影响排序：

### 🟢 已修复：话题开热（原阻断性缺口）

早先版本没有任何入口能启动一个绑定到话题的 pi 会话，导致消息自动落库整条链路是死的。
现在**发第一条消息就会自动开热**，重放也由后端在发送时注入。
如果你看到旧文档提到「手动补写消息」或「先调 open 接口」的做法，那都已经不需要了。

### 🟢 已修复：提案只能改已有 block

早先提案只有 `(block, conversation)` 一种形状，落地时只可能是一次 `update`，
所以**拆段、合段、增删段、调序都表达不出来** —— 模型返回两段 markdown，
结果是一个块里塞了两段，提交成功但块粒度悄悄退化了。

现在有 `scope: "document"`（整篇重写，服务端编译成 op 列表）和 `scope: "title"`。
如果你看到旧文档说「要插入段落只能走 `POST /revisions`」，那已经不需要了。

同时 `superseded` 也有产生方了：采纳整篇重写时，该文档其他 live 的块级/document 级提案
会被标成它。**前端需要处理这个状态** —— 它意味着「你这条提案被一次整篇改动冲掉了」。

### 🟡 其他

| 缺口 | 说明 |
|---|---|
| **无认证** | REST 和 WebSocket 都完全公开。WebSocket 尤其值得优先处理 —— 它能驱动 AI 并替人回答确认框 |
| **无分页** | 所有列表一次返回全部。`messages` 有 `after_position`/`limit`，但没有 `next_cursor`。文档、批注、提案多了会变慢 |
| **rebase 不处理「重构」** | 期间有人增删或调序了块（只有直连 `POST /revisions` 能做到），rebase 会 `rebase_conflict` + `reason: "restructured"`，需要重新生成。走提案流程的改动不会触发它 |
| **移动块不保留 `block_id`** | 整篇重写里调换段落顺序，会被编译成删+插，新段落拿到新 id（锚在上面的批注因此脱锚）。分辨「移动」和「巧合」需要相似度判断，猜错会把历史挂到错误的段落上，所以宁可不猜 |
| **文档级提案不能部分采纳** | 「我只想要它改第 3 段的部分」做不到,是全有全无。`block_ops` 是最小编辑脚本,不是一串人类意义上的改动,取子集不成立 —— 见下面举例三 |
| **重放上限 200 轮** | 安全阀，不是预算 —— 一百轮聊天几千 token，引用的文档还跨轮去重，离上下文窗口差一个数量级。设这么高是因为撑爆窗口是**硬失败**（话题打不开），降级好过报错 |
| **「开个话题决定」需要前端组装** | 后端提供了 `proposal` ref 类型，但没有一键创建裁决话题的接口。前端自己建话题 + 塞 refs |
| **批注快照会过期** | `block_text` / `selected_text` 是创建时的快照，正文改了就对不上。UI 需要能表达「原文已改」 |
| **`messages` 无保留策略** | 永久存储，将来按需加 |
| **落选提案会累积** | 同上，等有量了再定清理策略 |
| **Task 无前置依赖** | 有父子（WBS），但没有平级任务之间的「A 完成后 B 才能开始」。`task_blocked` 还没有产生方（`dependency_cycle` 目前只用于父子成环） |
| **Task 无燃尽图** | 只有一次性聚合计数，没有按天曲线 |
| **任务文档生成未做** | 「按几份文档一键生成 WBS + 每个任务的 spec」还在设计，目前任务只能一条条建 |
| **Task 无跨项目视图** | 只能按项目列，没有「我的全部任务」入口。用 `assignee_id` 逐项目查 |
| **跨文档话题无全局入口** | 话题不属于任何文档，但目前只能从文档侧的批注反查进去 |

#### 举例：上面三条限制长什么样

以下都是实际跑出来的结果，不是设想。文档初始为两段 `## 灰度` / `## 回滚`。

**一、rebase 遇到「重构」**

话题提了整篇重写，期间**有人走 `POST /revisions` 插了一段 `## 监控`**：

```json
{
  "error": "rebase_conflict",
  "details": { "reason": "restructured", "added": ["019ff0eb-dba8-..."], "removed": [] }
}
```

`added` / `removed` 给出块 id 的差集（纯调序时两者都为空）。这种要重新生成，rebase 帮不上。
**注意触发条件很窄** —— 块级提案落地只产生 `update`，永远不会造成这个；
另一条整篇重写落地会把你这条 `superseded`，也走不到这里。只有直连 revision API 会。

**二、调序 → 新 id → 批注脱锚**

提案只是把两段调换，**一个字都没改**。编译出来是：

```json
[
  { "op": "delete", "block_id": "…db63-78d0…" },
  { "op": "insert_after", "after_block_id": "…db63-74c6…", "content": "## 灰度" }
]
```

提交后：

```
## 回滚 -> …db63-74c6…   （id 保住了）
## 灰度 -> …db8b-7ba3…   （新 id，原来是 …db63-78d0…）
```

于是锚在「灰度」上的批注：

```
批注的 block_id  = …db63-78d0…
文档现在的 id 们 = […db63-74c6…, …db8b-7ba3…]
锚点还在吗       = false
```

**UI 必须能表达这个状态。** 批注还留着 `block_text` 快照（这里是 `"## 灰度"`）,
所以你能显示「这条批注原本指向：## 灰度（已移动或改写）」,
但没法自动重新定位 —— 见「批注快照会过期」那条。

**三、为什么不能只采纳一部分**

三段文档 `## 灰度` / `## 回滚` / `## 监控`。人眼看到的提案做了两件事：
**把「回滚」拆成两段**，且**改写「监控」**。实际编译出来只有两个 op：

```
update       ## 回滚演练
insert_after ## 监控, 我改的
```

注意它和人的直觉**不对应**：`## 监控` 那个块被 `update` 成了「回滚演练」,
而改写后的监控内容是 `insert_after` 进来的。这就是「最小编辑脚本」的样子 ——
它不是「两件改动」的列表,而是达成目标序列的最短路径。

所以「只要监控那部分」在 op 层面无法表达。试图配 `block_ids` 会被直接拒：

```json
{ "error": "conflicting_commit", "details": {} }
```

**正确做法**：让话题重新出一版只做想要的那件事的整篇重写（重新 propose 就地覆盖同一条），
或者退回块级提案。

---

## 13. 端到端流程参考

```
① 人选中正文 → POST /documents/{id}/annotations          （○ 待办）
② 选中 N 条批注开话题 → POST /conversations
   → 首条消息的 refs 就是这 N 条批注
③ join conversation:{id} → 发消息（自动开热）        （● 讨论中）
   AI 想改文档 → POST /documents/{id}/proposals
     定点改一段   → 默认 scope（block）
     重构整篇     → scope: "document"，响应带 block_ops 供你渲染 diff
     只是改名     → scope: "title"
   若返回 contended=true → 文档上标出争用
     block 级标在段落上；document/title 级标在文档头部
④ 争用裁决 → POST /proposals/{id}/decide                  （赢家仍是 live）
   只点名提案，三种作用域同一个调用
   或新建空话题，把两条提案作为 proposal ref 喂进去（中立，不从任一方 fork）
⑤ AI 写回结论 → POST .../replies（带 source_message_id）  （❗ 待你处理）
⑥ 人审阅 → POST /documents/{id}/commit
   带 resolve_annotation_ids 勾选本次解决的批注
   整篇重写要额外带 document_proposal_id（不点名不会被采纳）
   ↓ 一个事务
   新 revision + 批注转 resolved + 提案转 accepted        （无标记，完成）
   ↑ 若 409 stale_proposal → POST /proposals/{id}/rebase 后重试，不要重新生成
⑦ POST /conversations/{id}/close                          （话题转冷，记录永久保留）
```

---

## 附：相关设计文档

想知道「为什么这么设计」，按需读：

| 文档 | 内容 |
|---|---|
| `docs/document-annotations.md` | 批注 = 结论，status 生命周期 |
| `docs/document-conversations.md` | 对话 = 过程，多话题并发、冷热会话 |
| `docs/document-working-session.md` | 改动 = 提案 → commit，争用与裁决 |
| `docs/ui-document-workspace.md` | 前端完整规格（布局、四档标记、交互） |
| `docs/ui-document-workspace-edge-cases.md` | 边界情况 |
| `docs/ai-document-cli.md` | 客户端 CLI 与 Task 执行层的定位消歧 |
| `openapi.yaml` | 字段级契约，以此为准 |
