# 03 · REST API

本篇只收录**前端此刻真的会调用**的端点，逐条对照 `src/api/*.ts` 抄写。
后端可能还有更多端点；未被前端使用的记在 [10-gaps.md](10-gaps.md)。

## 通用约定

- **基址** `config.apiBaseUrl`，默认 `/api/v1`（末尾斜杠会被剥掉）。
- **认证** 每个请求带 `Authorization: Bearer <token>`，token 来自
  `globalThis.__RINTO_CONFIG__.apiToken`。为空时不带该头。
- **响应包装** 单体 `{ data: T }`，列表 `{ data: T[] }`。
  日历列表额外带 `imports`，创建提案额外带 `live_proposals` / `contended`。
- **入口** `src/api/client.ts` 导出 `api.get/post/postForm/patch/put/delete`、
  `apiRequest`、`apiBlob`。`delete` 与部分 `post` 走 `expectEmpty`，不解析 body。
- **取消** 所有函数最后一个参数都是可选 `AbortSignal`。

### 错误

失败一律抛 `ApiError`（`src/api/errors.ts`）：

```ts
class ApiError extends Error {
  status: number                          // 网络失败为 0
  code: string                            // body.code ?? body.error ?? 由 status 推
  fieldErrors: Record<string, string[]>
  details: unknown
  body: ApiErrorBody | null
  get isValidation(): boolean             // status===422 || code==='validation_error'
  get isNotFound(): boolean               // status===404 || code==='not_found'
  get summary(): string                   // 拼好的人话，直接丢 toast/banner
}
```

- 网络层失败 → `status: 0, code: 'network_error'`。
- **校验错误有两种 body 形状**，前端都吃：
  `{ errors: { field: [msg] } }` 与 `{ details: { field: [msg] } }`，
  后者还可能嵌套成 `details.revisions = [{ title: ["can't be blank"] }]`。
- `code` 与 `field` 各有一张 i18n 映射表（35 个错误码 / 23 个字段名），
  查不到就原样显示。错误码全集见下方附录。

---

## 1. 参与者与模型

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/actors` | 全部参与者 |
| GET | `/actors/:id` | 单个 |
| POST | `/actors` | `ActorCreateInput`（human 与 ai 两种形状） |
| PATCH | `/actors/:id` | `ActorUpdateInput` |
| GET | `/ai_models` | `{ provider, models[] }[]`，驱动 provider/model/thinking_level 三级选择 |

Actor 无删除接口，停用走 `enabled: false`。

AI actor 必填 `provider` / `model` / `thinking_level`；
`thinking_levels` 的可选集合**因模型而异**，由 `/ai_models` 返回。

## 2. 系统设置

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/settings` | 返回四个槽位的完整 `Actor` 对象（不是 id） |
| PUT | `/settings/:key` | body `{ actor_id: string \| null }`，`null` 清空 |

`:key` ∈ `title_actor` / `decomposition_actor` / `estimation_actor` / `annotation_actor`。
**响应是完整 settings**，调用方直接整体替换本地状态。

## 3. 项目

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/projects` | `ProjectSummary[]` |
| GET | `/projects/:slug` | `Project`（含 `repos`） |
| POST | `/projects` | `{ name, slug, description }` |
| PATCH | `/projects/:slug` | 同上可选 |
| DELETE | `/projects/:slug` | **归档**，不是物理删除 |

**项目按 `slug` 寻址，不是 id。**

### 仓库

| 方法 | 路径 |
|---|---|
| GET / POST | `/projects/:slug/repos` |
| GET / PATCH / DELETE | `/projects/:slug/repos/:id` |
| POST | `/projects/:slug/repos/:id/sync` → `{ data: Job }` |

`ProjectRepo` 带 `last_synced_at` / `last_sync_error`，同步状态展示逻辑在
`src/lib/repoSync.ts`。

### 仓库凭据

| 方法 | 路径 |
|---|---|
| GET / POST | `/repo_credentials` |
| GET / PATCH / DELETE | `/repo_credentials/:id` |

`token` 只写不读：`RepoCredential` 响应里没有 token 字段。

## 4. 文档

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/documents` | 见下方查询参数 |
| POST | `/documents` | `DocumentCreateInput` |
| GET | `/documents/:id` | `DocumentDetail`（`latest_revision` 含 blocks） |
| DELETE | `/documents/:id` | **软归档** |
| POST | `/documents/:id/formalize` | draft → formal，**幂等**；`applied` 会 422 |
| POST | `/documents/:id/decompose` | **202 + attempt**，不是结果 |
| GET | `/documents/:id/decomposition` | 最近一次 attempt，从未拆过为 `null` |
| POST | `/documents/:id/file_breakdown` | **201 + 扁平任务列表**；只能一次，随后文档变 applied |
| GET | `/documents/:id/revisions` | `DocRevisionSummary[]` |
| GET | `/documents/:id/revisions/:revId` | `DocRevision`（含 blocks） |

### 列表查询参数

| 参数 | 值 |
|---|---|
| `project_id` | `<uuid>` = 该项目；`none` = 未归属；不传 = 全部 |
| `status` | `draft` / `formal` / `applied`，不传 = 不过滤 |

两个参数可组合。

### 创建 body

```ts
{
  title: string
  project_id?: string | null
  change_summary?: string | null
  blocks?: Array<{ actor_id: string; content: string }>   // content 是完整 Markdown 片段
}
```

Markdown 导入的切分在前端 `src/lib/documentImport.ts` 完成。

### 拆解异步流程

```
POST /documents/:id/decompose  →  202 { data: Decomposition(pending) }
                               →  join document:{id}，收 decomposition / decomposition_output
断线                            →  GET /documents/:id/decomposition 补状态（不回放过程输出）
成功                            →  result_document_id 指向新的 draft 任务文档
```

`file_breakdown` 的响应与 `GET /projects/:slug/tasks` **同构**：
扁平一维、按文档顺序、带 `parent_id`，前端自己拼树。

## 5. 批注

全部挂在文档下。

| 方法 | 路径 | body |
|---|---|---|
| GET | `/documents/:docId/annotations` | — |
| POST | `/documents/:docId/annotations` | `{ actor_id, content, block_id, block_text, selected_text }` |
| GET | `/documents/:docId/annotations/:id` | — |
| PATCH | `/documents/:docId/annotations/:id` | — |
| DELETE | `/documents/:docId/annotations/:id` | — |
| POST | `/documents/:docId/annotations/:id/confirm` | 可选 `{ confirmed_by_revision_id }` |
| DELETE | `/documents/:docId/annotations/:id/confirm` | 取消确认 |
| POST | `/documents/:docId/annotations/:id/reply` | 无 body，**排一次 AI 回复**，返回 `{ data: Job }` |
| POST | `/documents/:docId/annotations/:annId/replies` | `{ actor_id, content }`，人类回复 |
| PATCH / DELETE | `/documents/:docId/annotations/:annId/replies/:replyId` | — |
| GET | `/documents/:docId/annotations/:annId/conversations` | 反查讨论过它的话题 |

注意区分：

- **`/reply`（单数）= 让 AI 写**，异步，响应永远是 job 不是内容，
  结果通过 `document:{id}` 频道的 `annotation_reply` 事件回来。
- **`/replies`（复数）= 人类自己写**，同步返回 reply。

前端会把 `AnnotationCreateInput.body` 映射成 `content`，把 `anchors[0]`
拆成 `block_id` / `block_text` / `selected_text`（**只取第一个锚点**），
再用 `/actors` 的结果补上 `actor_kind` / `actor_name` 后归一成 `Annotation`。

### 整体评审（让 AI 通读）

| 方法 | 路径 | body |
|---|---|---|
| POST | `/reviews` | `{ document_ids: string[] }` → **202 + Job** |

平的、不挂在文档下：这是一个操作，不是某篇文档的子资源。一次收一组
（上限 8 篇，超了 `422 too_many_documents`，`details.limit` 给上限），
跨文档的矛盾只有放进同一次模型调用才找得到。

- 产出是**批注**不是提案：AI 把意见落成若干条批注，锚在具体 block 上
- 结果通过 `document:{id}` 频道的 `document_review` 事件回来（见 [04](04-realtime.md)）；
  断线补查走 `GET /jobs/:id`
- 事件不带正文，收到后重新 `GET /documents/:id/annotations`
- 同一组文档在飞时重复 POST 原样返回同一个 job（`document_ids` 排序去重后比对，
  顺序与重复不算数）；换一组是真的再跑
- `422 no_documents` 空数组；`404` 有一篇不存在；`422 no_annotation_actor`
  与「让 AI 回复」同一个角色槽位
- 拿到的条数可能比预期少：模型指错 block 会降级成无锚批注、
  指了不在集合里的文档那条丢弃、死链只拒那一条 —— `count` 是实际落库条数

## 6. 提案 / 争用 / 提交

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/documents/:id/proposals` | 可过滤 `status` / `block_id` / `conversation_id` |
| POST | `/documents/:id/proposals` | `{ block_id, conversation_id, actor_id, content }` |
| GET | `/documents/:id/proposals/:pid` | 单条 |
| POST | `/documents/:id/proposals/:pid/decide` | `{ actor_id }` |
| GET | `/documents/:id/contentions` | `{ block_id, proposals[] }[]` |
| POST | `/documents/:id/commit` | `DocumentCommitInput` → 新 `DocRevision` |
| GET | `/conversations/:id/proposals` | 话题的跨文档工作集（见下） |
| POST | `/commits` | 一个事务提交 N 篇（见下） |

创建提案的响应比别处多两个字段：

```ts
{ data: BlockProposal, live_proposals: number, contended: boolean }
```

commit body：

```ts
{
  actor_id: string
  base_revision_id: string
  block_ids?: string[]
  confirm_annotation_ids?: string[]
  source_conversation_id?: string | null
  title?: string
  change_summary?: string | null
}
```

### 跨文档工作集与批量提交

```
GET /conversations/:id/proposals
→ { data: { document_count, proposal_count,
            documents: [{ document: Document, proposals: [{...BlockProposal, contended }] }] } }
```

`Documents.live_conversation_proposals` 的 HTTP 出口。一次拿到整个审核界面要的东西：

- **按文档分组**，每组带那篇的当前标题；文档顺序 = 话题最先碰到它的顺序
- **`contended`** = 同一个槽上还有别人的 live 提案，在这里算好，
  不用前端为每篇再打 `/contentions`
- 只给 live 的；空 = 话题没挂着东西，404 = 话题不存在，两回事

```
POST /commits  { commits: [{ ...DocumentCommitInput, document_id }, ...] }
→ 201 { data: [DocRevisionSummary, ...] }
```

**一个事务，N 个 revision** —— 之前连发 N 次单篇 commit，中途失败会留下「改了一半」的状态。

- 每条 = `POST /documents/{id}/commit` 的入参 + `document_id`；
  `actor_id` / `source_conversation_id` 每条各写各的
- 任何一条失败 → **整批回滚**，错误 `details.document_id` 指出是哪一篇
- `409 stale_document` / `409 unresolved_contention`；`422 duplicate_document`
  同一篇出现两次；`400` commits 空/缺 document_id
- 单篇提交没有废弃：改一篇就用 `POST /documents/{id}/commit`，没必要包数组

## 7. 话题与消息

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/conversations` | 可选 `?actor_id=` |
| POST | `/conversations` | `{ title?, actor_id?, assistant_actor_id? }` |
| GET | `/conversations/:id` | — |
| PATCH | `/conversations/:id` | `{ title?, assistant_actor_id? }` |
| POST | `/conversations/:id/close` | 转冷，关 pi 进程，消息保留 |
| GET | `/conversations/:id/messages` | `?after_position=&limit=` |
| GET | `/conversations/:id/messages/:msgId` | — |
| POST | `/conversations/:id/messages` | `{ actor_id, role, content, refs? }` |

**正常聊天不要用 `POST .../messages`**，走 channel 的 `prompt`
（自动落库 + 转热 + 触发 AI）。REST 创建消息只留给需要直接写历史的场景。
话题**没有 DELETE**。

### `listCompletedTurnMessages` 的重试

`turn_end` 可能略早于 Recorder 提交 assistant 消息。前端按
`[0, 40, 80, 160, 320] ms` 退避轮询 `after_position` 之后的增量，
直到最后一条是 `assistant` 为止；超时返回 `complete: false`，
**调用方此时应保留本地流式结果，不要用服务端结果覆盖**。

## 8. 附件

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/attachments` | `multipart/form-data`：`actor_id` + `file` |
| GET | `/attachments/:id` | 元数据 |
| GET | `/attachments/:id/content` | 二进制（走 `apiBlob`） |
| DELETE | `/attachments/:id` | — |

仅支持模型可读的图片：`image/png` / `jpeg` / `gif` / `webp`。
上传时若文件无名，按 mime 生成 `pasted-image.<ext>`（jpeg → `jpg`）。

## 9. 任务

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/tasks` | 跨项目，支持全部筛选参数 |
| GET | `/projects/:slug/tasks` | 项目内，参数同上 |
| GET | `/tasks/:id` | — |
| PATCH | `/tasks/:id` | `TaskUpdateInput`，**不含 status / kind** |
| DELETE | `/tasks/:id` | — |
| POST | `/tasks/:id/assign` | `{ actor_id }` |
| POST | `/tasks/:id/claim` | 调用者由 token 决定 |
| POST | `/tasks/:id/release` | — |
| POST | `/tasks/:id/start` | — |
| POST | `/tasks/:id/complete` | 可选 `{ actual_minutes }` |
| POST | `/tasks/:id/cancel` | — |
| POST | `/tasks/:id/reopen` | — |
| GET | `/tasks/:id/dependencies` | `{ depends_on: Task[], dependents: Task[] }` |
| POST | `/tasks/:id/dependencies` | `{ depends_on_id }` |
| DELETE | `/tasks/:id/dependencies/:dependsOnId` | — |
| POST | `/tasks/:id/estimate` | `{ kind: 'difficulty' \| 'time' }` → **202 + Job** |

### 列表筛选参数

`kind` `status` `parent_id`(可 `none`) `assignee_id`(可 `none`) `document_id`
`live` `overdue` `priority` `scheduled` `sort`(`oldest` / `plan`)

### AI 估算

写回任务字段，**不落 attempt**。

```
POST /tasks/:id/estimate {kind} → 202 Job
在线：task:{id} 频道推 estimation（终态，不含数字）
断线：GET /jobs/:id
成功后必须重新拉任务才能拿到新数值
```

## 10. 排期 / 复盘 / 日历

| 方法 | 路径 | 参数 | 说明 |
|---|---|---|---|
| GET | `/schedule` | `from` `to` `project_id` | 按周装箱结果 |
| GET | `/history` | 同上 | 计划 vs 实际 |
| GET | `/dependencies` | `project_id` | `{ task_id, depends_on_id }[]` |
| GET | `/calibration` | 同 `/schedule` | 周产能 + 难度分档中位数 |
| GET | `/calendar/days` | `from` `to` | `{ data: CalendarDay[], imports: CalendarImport[] }` |
| PUT | `/calendar/days/:day/leave` | body `{ minutes, name? }` | 写请假 |
| DELETE | `/calendar/days/:day/leave` | — | 撤销请假 |

**`/schedule` 的落点是服务端算的，前端绝不自行推算。**
全天请假由客户端写 `minutes: 1440`。`:day` 是 ISO 日期。

这一组响应全部经过手写解析器（`src/api/schedule.ts`）逐字段校验，
形状不符直接抛 `ApiError`，不做宽容降级。

## 11. 作业

| 方法 | 路径 |
|---|---|
| GET | `/jobs/:id` |

**404 = 早就结束了，不是错误。** 仅用于断线补查。

---

## 附录：错误码

`src/api/errors.ts` 里有 i18n 文案的全部错误码：

**通用** `validation_error` `not_found` `unauthorized` `forbidden`

**文档 / 提交** `stale_document` `unresolved_contention` `nothing_to_commit`
`unknown_block` `invalid_block_op` `annotation_not_found` `document_not_formal`

**拆解 / 落库** `decomposition_exists` `decomposition_in_flight` `no_decomposition_actor`
`no_chunks` `task_before_chunk` `workspace_not_configured`

**任务** `task_state_conflict` `task_already_claimed` `task_not_splittable`
`task_blocked` `task_not_dependable` `dependency_cycle` `dependency_out_of_order`
`review_round_open`

**估算** `invalid_estimate` `invalid_difficulty` `invalid_actual`
`nothing_to_estimate` `no_estimation_actor`

**批注** `no_annotation_actor` `no_documents` `too_many_documents`

**批量提交** `duplicate_document`

有 i18n 标签的字段名：`name` `slug` `description` `kind` `provider` `model`
`thinking_level` `system_prompt` `enabled` `git_url` `branch` `credential_id`
`username` `token` `title` `project_id` `actor_id` `estimate` `optimistic`
`likely` `pessimistic` `difficulty` `actual_minutes` `planned_start_on`
`priority` `base`
