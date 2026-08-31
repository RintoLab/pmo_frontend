# 01 · 领域模型

前端视角的领域概念。字段以 `src/types/` 为准。

## 0. 三层划分

| 层 | 实体 | 回答的问题 |
|---|---|---|
| 结论 | 文档 Document / 修订 Revision / 批注 Annotation | 我们认下了什么 |
| 过程 | 话题 Conversation / 消息 Message | 我们是怎么讨论出来的 |
| 改动 | 提案 Proposal / 争用 Contention / 提交 Commit | 正文怎么变的 |
| 执行 | 任务 Task / 排期 Schedule | 谁在什么时候做 |

任务层与文档编辑循环**正交**：任务消费文档，不参与批注与提案。

---

## 1. 文档 Document

顶层资源，**不挂在项目下**（`project_id` 可为 `null`，表示未归属）。

```ts
interface Document {
  id: string
  project_id: string | null
  status: 'draft' | 'formal' | 'applied'
  archived_at: string | null          // 非空 = 已软归档
  inserted_at: string | null
  updated_at: string | null
  latest_revision: DocRevisionSummary | DocRevision
}
```

**标题与正文都在 `latest_revision` 上**，不在文档本体。取标题用
`documentTitle(doc)`（`src/types/docs.ts`），它回退到 `doc.id`。

### 生命周期 `status`

| 值 | 含义 |
|---|---|
| `draft` | 创建时的默认态，人还没背书 |
| `formal` | 人已采纳（`POST /documents/:id/formalize`）；**只有 formal 能拆解** |
| `applied` | 已被下游消费（落库）；当前前端版本通常遇不到 |

> 勿与拆解 attempt 的 `status`（`pending/running/succeeded/failed`）混淆。

### 修订 Revision

```ts
interface DocRevisionSummary {
  id: string
  document_id: string
  title: string
  change_summary: string | null
  parent_id: string | null   // 修订链上的上一版，不是文档树父节点
  inserted_at: string
}
interface DocRevision extends DocRevisionSummary { blocks: DocBlock[] }
```

**`parent_id` 是版本链，不是目录树。** 文档树父节点这个能力当前不存在。

### Block

```ts
interface DocBlock {
  id: string                    // = API 的 block_id，跨修订稳定
  content: string               // 完整 markdown 片段，可含标题/列表/表/代码围栏
  position: number | string     // 真实 API 是单调整数
  actor_id?: string | null
  kind?: BlockKind | null       // @deprecated 仅 mock
  heading_level?: number | null // @deprecated 仅 mock
}
```

- block 是**写入侧**切好的 markdown 片段，粒度由 CLI / 调用方决定，后端不做语义切分。
- 真实 API 不返回 `kind` / `heading_level`；渲染时由前端 `markdownSegments.ts` 自行拆段。
- 归一入口 `normalizeDocBlock()`，排序入口 `documentBlocks(detail)`（按 `position`，
  数字比数字、字符串走 numeric localeCompare，最后用 id 兜底）。

### 派生：拆解 Decomposition

```ts
interface Decomposition {
  id: string
  source_document_id: string
  result_document_id: string | null   // 成功后指向一篇普通 draft 文档
  status: 'pending' | 'running' | 'succeeded' | 'failed'
  error: string | null                // failed 时原样转述模型/供应商错误
  inserted_at: string
  updated_at: string
}
```

派生关系记在 attempt 上，**不记在文档字段里**。终态不再变，重试 = 新 attempt。

---

## 2. 批注 Annotation

**批注只有两个状态：未确认 / 已确认。没有 open / resolved / dismissed。**

```ts
interface Annotation {
  id: string
  document_id: string
  actor_id: string
  actor_kind: 'ai' | 'human'
  actor_name: string
  block_id: string | null
  block_text: string | null        // 创建时的 block 正文快照
  selected_text: string | null
  content: string
  body: string                     // 兼容旧 UI 的别名 = content
  confirmed_at: string | null      // null = 未确认；非 null = 已确认
  confirmed_by_revision_id: string | null
  anchors: AnnotationAnchor[]      // 由 block_id/selected_text 派生
  replies: AnnotationReply[]
  inserted_at: string
  updated_at: string
  kind: AnnotationKind             // UI only：后端无此字段，默认 comment
}
```

- **单 block 锚点。** `anchors` 是前端为高亮与卡片派生出来的数组，
  实际后端只存 `block_id` + `selected_text` + `block_text`。
- **确认可撤销**：`POST .../confirm` 与 `DELETE .../confirm` 成对。
- `confirmed_by_revision_id` 记录是哪次提交把它确认掉的。
- `kind`（`agree|comment|disagree|remove`）纯粹是 UI 的快捷创建意图，
  发请求时会被压成 `content`，读回来一律是 `comment`。

### 回复 AnnotationReply

`content` + `position`，同样带 `body` 别名。有两条创建路径：
人类回复 `POST .../replies`，让 AI 回复 `POST .../reply`（异步 job，见 04）。

---

## 3. 话题 Conversation

```ts
type Conversation = {
  id: string
  title: string | null
  title_source?: 'auto' | 'manual' | null
  title_generated_at?: string | null
  actor_id: string | null              // 发起人
  assistant_actor_id: string | null    // AI 人格；未设则发消息被拒
  pi_session_id: string | null         // 声称在承载的 pi 进程
  hot: boolean                         // 是否真有活进程 —— 以此为准
  replay_pending?: boolean             // 刚起进程，下一条还欠它回放历史
  inserted_at: string
  updated_at: string
}
```

**`pi_session_id` 非空只是「声称」，判断能不能立刻对话要看 `hot`。**

### 话题不挂 document_id

话题与文档、批注的关系**由消息的 `refs` 派生**，不是关联表。
反查接口：`GET /documents/:docId/annotations/:annId/conversations`。

### 冷热

| 动作 | 效果 |
|---|---|
| join 频道 | 不启动进程，只读安全 |
| 频道 `prompt` | 自动转热 + 落库用户消息 + 驱动 AI |
| 频道 `exit` 事件 | 进程退出，频道还在，再发即起新进程 |
| 离开频道 | **不转冷** |
| 频道 `close` / `POST /conversations/:id/close` | 转冷；消息保留 |

话题**没有删除接口**。

### 消息与引用

```ts
type ConversationMessage = {
  id: string; conversation_id: string; actor_id: string
  role: 'user' | 'assistant'
  content: string          // 原始文本，不是展开后的 prelude
  position: number
  refs: MessageRef[]
  inserted_at: string; updated_at: string
}
```

引用 payload 形态（`MessageRefInput`）：

| type | 额外字段 |
|---|---|
| `document` | `id` |
| `annotation` | `id`, `document_id` |
| `proposal` | `id`, `document_id` |
| `project` | `slug` |
| `attachment` | `id` |

任一 ref 解析失败，**整条 prompt 被拒**；用户确认后可带 `on_missing_refs: 'skip'` 重发。

### UI 派生状态（后端不存）

```
waiting ← 有 pending_ui
running ← 本轮流式中
cold    ← !hot
其余    → idle
unread  ← 暂不区分（无已读语义）
```

---

## 4. 提案 / 争用 / 提交

**人类审阅界面不直接编辑正文。** 正文改动一律经由提案。

```ts
type ProposalStatus = 'live' | 'accepted' | 'rejected' | 'superseded'

interface BlockProposal {
  id: string
  document_id: string
  block_id: string
  conversation_id: string | null
  actor_id: string
  content: string              // 对该 block 的完整替换文本
  base_revision_id: string
  status: ProposalStatus
  decided_by_actor_id: string | null
  decided_at: string | null
  inserted_at: string; updated_at: string
}
```

### 争用 Contention

同一 `block_id` 上有 **>1 条 `live` 提案** 就是争用：

```ts
type Contention = { block_id: string; proposals: BlockProposal[] }
```

创建提案的响应会直接告诉你是否撞车：

```ts
type ProposedResponse = { data: BlockProposal; live_proposals: number; contended: boolean }
```

### 裁决 decide

`POST /documents/:id/proposals/:pid/decide { actor_id }`

采用该版；**同 block 其余 live 提案转 `rejected`，赢家仍是 `live`，尚未提交。**
裁决只是消除争用，不改正文。

### 提交 commit

```ts
type DocumentCommitInput = {
  actor_id: string
  base_revision_id: string
  block_ids?: string[]                // 本次要落地哪些 block 的 live 提案
  confirm_annotation_ids?: string[]   // 本次顺带确认哪些批注
  source_conversation_id?: string | null
  title?: string
  change_summary?: string | null
}
```

返回新的 `DocRevision`。相关错误码：`stale_document`（`base_revision_id` 过期）、
`unresolved_contention`（还有 block 在争用）、`nothing_to_commit`、`unknown_block`。

### 完整闭环

```
话题里讨论 → AI/agent 写提案（live）
          → 撞车则 contention → 人裁决 decide（输的转 rejected）
          → 人选 block_ids + confirm_annotation_ids → commit
          → 新 revision，被选中的提案 accepted，被确认的批注写上 confirmed_by_revision_id
```

---

## 5. 任务 Task

```ts
type TaskKind = 'work' | 'summary'
type TaskStatus = 'open' | 'in_progress' | 'done' | 'cancelled'
```

`work` 是叶子，`summary` 是容器。**容器上的所有数值字段都是后代上卷值。**

| 字段 | work | summary |
|---|---|---|
| `estimate` | 三点估时 `{optimistic, likely, pessimistic, expected}`，分钟 | 后代合计 |
| `difficulty` | Fibonacci `1/2/3/5/8/13/21` 或 null | 永远 null |
| `unrated_tasks` | 永远 null | 后代还有几条 work 没打难度 |
| `unestimated_tasks` | 永远 null | 后代还有几条 work 没填估时 |
| `actual_minutes` | 记下的分钟 | 有值后代求和，全空则 null |
| `unmeasured_tasks` | 永远 null | 后代还有几条 work 没记实际耗时 |
| `planned_start_on` | 不早于该日；null = Backlog | 后代最早值 |
| `unscheduled_tasks` | 永远 null | 后代仍在 Backlog 的 work 数 |

其他要点：

- `expected` 是 PERT 加权 `(O + 4M + P) / 6`，**只读**，写入时不要传。
- `difficulty` 是故事点，**不是时长**。
- `priority` 是 `1..5`，1 最高、3 普通，**服务端保证永不为 null**。
- `first_planned_on` 是第一次被选入任何一周的日期，**只读且不随改期移动**（用于算 slip）。
- `document_id` 指向**被拆解的方案文档**，不是任务清单本身；手写任务为 null。
- `title` 是纯文本，**不要当 markdown 渲染**；`description` 是 markdown。
- 读 `estimate` 必须和 `unestimated_tasks` 一起读：**`estimate` 为 null 不等于 0**。

### 状态机

`PATCH /tasks/:id` **不能改 `status` 与 `kind`**，只能走动作端点：
`start` / `complete` / `cancel` / `reopen`，以及 `assign` / `claim` / `release`。

### 依赖

`{ task_id, depends_on_id }`，语义是「`task_id` 要等 `depends_on_id`」。
增删走 `POST|DELETE /tasks/:id/dependencies`。错误码 `dependency_cycle`、
`dependency_out_of_order`、`task_not_dependable`、`task_blocked`。

---

## 6. 参与者 Actor 与系统角色

Actor 分人与 AI persona。四个**系统角色槽位**指定「谁来干某类活」：

```ts
type SettingActorKey =
  | 'title_actor'          // 自动生成话题标题；空则回退到话题自己的 assistant actor
  | 'decomposition_actor'  // 拆解正式文档 → 任务文档；空则拆解被拒（无回退）
  | 'estimation_actor'     // 给任务打难度 / 补估时；空则估算被拒（无回退）
  | 'annotation_actor'     // 按需回复批注；空则「让 AI 回复」被拒（无回退）
```

只有 `title_actor` 有回退，其余三个为空就是硬失败，对应错误码
`no_decomposition_actor` / `no_estimation_actor` / `no_annotation_actor`。

---

## 7. 作业 Job

Oban job 的前端视图，八个队列状态压成三个：

```ts
type JobStatus = 'running' | 'succeeded' | 'failed'
```

没跑完一律 `running`，`completed → succeeded`，`discarded`/`cancelled → failed`。

**`GET /jobs/:id` 返回 404 等于早就结束了，不是错误。**
Job 用于断线补查：在线时结果由 channel 推送，断线重连后用 job id 兜底。
