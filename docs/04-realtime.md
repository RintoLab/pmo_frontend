# 04 · 实时通道

前端用 `phoenix` JS 客户端连四个 topic。全部实现在 `src/api/*Channel.ts` 与
`src/api/piSession.ts`，共用 `src/api/phoenixSocket.ts`。

## 共享 socket

```ts
acquireSocket()   // 首次创建并 connect，之后复用；引用计数 +1
releaseSocket()   // 计数归零时 disconnect 并丢弃实例
```

- **一条 websocket 承载全部 channel**，地址 `config.socketUrl`（默认 `/socket`）。
- 认证：`params: () => token ? { token } : {}`，**每次（重）连都重新读 token**。
- 重连退避固定表 `[500, 1000, 2000, 5000, 10000] ms`，之后恒为 10s。
- `waitForSocketOpen(socket, 8000)`：join 前先等连接就绪，超时返回 false。
  socket 层的 error **不立即失败**，交给重连，等 timeout 兜底。

### 服务端进程与连接解耦

会话 / 话题进程在服务端独立存活。**断开连接不会杀进程，离开频道也不会。**
所有 client 都区分两个动作：

| 方法 | 含义 |
|---|---|
| `detach()` | 只离开频道，服务端该跑的继续跑 |
| `closeProcess()` / `close()` | 真的把进程关掉 |

### join 结果

统一为 `{ ok: true } | { ok: false; reason: string }`，
`reason` ∈ `closed` / `joining` / `timeout` / `join_failed` / 服务端给的 reason。

### push 结果

```ts
{ ok: true; response: unknown } | { ok: false; reason: string; details?: unknown }
```

`receive('ok'|'error'|'timeout')` 三路都覆盖，**push 从不 reject**。
未 join 时直接返回 `{ ok: false, reason: 'not_joined' }`。

---

## 1. `conversation:{id}` — 话题

`src/api/conversationChannel.ts`。这是主力通道。

### 生命周期语义

| 动作 | 效果 |
|---|---|
| join | **不启动 pi 进程**，只读安全 |
| push `prompt` | 自动转热 + 落库用户消息 + 驱动 AI |
| 收到 `exit` | 进程退出，**频道仍在**，再发 prompt 即起新进程 |
| `detach()` | 离开频道，**不转冷** |
| push `close` / `POST /conversations/:id/close` | 转冷 |

### 服务端 → 前端

| 事件 | payload | 用途 |
|---|---|---|
| `pending_ui` | `PiUiRequest[]` | 有阻塞型 UI 待应答 |
| `event` | `PiEventFrame` | 对话帧：消息、流式增量、工具结果 |
| `conversation_updated` | `Conversation` | 标题自动生成、改名等元数据变化 |
| `ui_request` | `PiUiRequest` | 新的阻塞 UI |
| `ui_resolved` | `{ ui_id }` | 该 UI 已被别处应答 |
| `exit` | 状态 | 进程退出 |

`conversation_updated` 兼容三种包装：`{data: Conversation}`（正式协议）、
`{conversation: ...}`、以及直接就是 Conversation。

`ui_request` 也做归一：接受 `id` 或 `ui_id` 两种字段名。

### 前端 → 服务端

| push | payload |
|---|---|
| `prompt` | 见下 |
| `answer` | `PiAnswerPayload` |
| `pending_ui` | `{}` → 回 `{ pending_ui: [...] }`，重连后补状态 |
| `close` | `{}` → 转冷 |

```ts
type PromptPayload = {
  message: string
  record: true                    // 持久化用户消息；署名由 channel token 决定
  provider: string                // 普通对话直接选模型，不借用专用 actor
  model: string
  thinking_level: string
  refs?: MessageRefInput[]        // 与 REST message refs 同构
  images?: Array<{ type: 'image'; data: string; mimeType: string }>
  on_missing_refs?: 'skip'        // 失效引用：用户确认后带 skip 重发
  streamingBehavior?: 'steer' | 'followUp'
}
```

**任一 ref 解析失败，整条 prompt 被拒**，`details` 里会说明是哪个。
前端弹确认后带 `on_missing_refs: 'skip'` 重发。

### 事件帧 PiEventFrame

```ts
type PiEventFrame = {
  type: string
  message?: PiAgentMessage                       // user | assistant | toolResult
  toolResults?: PiToolResultMessage[]
  assistantMessageEvent?: PiAssistantMessageEvent // 流式增量
  assistant_message_event?: ...                   // snake_case 变体
  tool_results?: ...
}
```

**wire 上 camelCase 与 snake_case 都可能出现**，用
`getAssistantMessageEvent(frame)` 取值，不要直接读字段。
流式合并逻辑在 `src/types/piSession.ts`：`applyAssistantMessageEvent`、
`mergeThinkingSegments`、`extractTextContent` / `extractThinkingContent` / `extractToolCalls`。

`thinking` 内容**只在前端内存**，不落库；话题转冷或重开就没了。

### 阻塞型 UI

只有四类 dialog 会到前端：

| method | 字段 | 应答 |
|---|---|---|
| `select` | `title`, `options[]`, `timeout?` | `{ ui_id, value }` |
| `confirm` | `title`, `message`, `timeout?` | `{ ui_id, confirmed }` |
| `input` | `title`, `placeholder?`, `timeout?` | `{ ui_id, value }` |
| `editor` | `title`, `prefill?` | `{ ui_id, value }` |

取消一律 `{ ui_id, cancelled: true }`。守卫函数 `isPiUiRequest()`。

---

## 2. `document:{id}` — 文档

`src/api/documentChannel.ts`。

- **join 不启动任何东西**，只读安全。
- **按文档寻址，不按拆解 attempt 寻址**。
- **过程输出不回放**：中途 join 只能拿到当前行及之后的 chunk。

| 事件 | payload | 说明 |
|---|---|---|
| `decomposition` | `Decomposition \| null` | 拆解状态行；解析出 `undefined` = 畸形，忽略；`null` = 明确没有 attempt |
| `decomposition_output` | `{ decomposition_id, chunk }` | 模型过程输出，逐段追加 |
| `annotation_reply` | `{ job_id, annotation_id, status: 'succeeded'\|'failed', error }` | AI 批注回复完成 |
| `document_review` | `{ job_id, document_id, status: 'succeeded'\|'failed', error, count }` | 整体评审在这篇上的终态；`count` 是落在**这一篇**的批注条数（0 = 没找出问题，不是失败） |

无 push。断线补状态走 `GET /documents/:id/decomposition`。

`annotation_reply` **只给终态，不给内容**，收到后要重新拉批注。
`document_review` 同理：一次评审涉及几篇就有几个频道各推一次，
**没有流式对应物**，出来就是一批批注。

---

## 3. `task:{id}` — 任务

`src/api/taskChannel.ts`。只有一个事件，无 push。

| 事件 | payload |
|---|---|
| `estimation` | `{ job_id, kind: 'difficulty'\|'time', status: 'succeeded'\|'failed', error }` |

**数字不在消息里**，`succeeded` 之后必须重新拉任务。
`detach()` 不影响后台估算作业。断线补查走 `GET /jobs/:id`。

---

## 4. `pi_session:{id}` — 裸会话

`src/api/piSession.ts`。不经由话题实体、直接对一个 pi 进程说话的通道。

join 参数：`{ create: true }`（默认）表示不存在则创建；传 `{ create: false }` 只连已有。

| 事件 | 与 conversation 通道的差异 |
|---|---|
| `pending_ui` / `event` / `ui_request` / `ui_resolved` / `exit` | 相同 |
| — | **没有 `conversation_updated`**（没有话题实体可更新） |

| push | 说明 |
|---|---|
| `prompt` | `PiPromptPayload`，**没有 `record` / `refs` / provider 三件套** |
| `answer` | 同 conversation |
| `command` | 直接下命令 |
| `get_messages` | 拉当前进程内的消息 |
| `pending_ui` | 补 pending 状态 |
| `close` | 关进程 |

会话注册表在 `src/lib/piSessionRegistry.ts`。

---

## 断线恢复清单

| 场景 | 补状态方式 |
|---|---|
| 话题流式中途断 | 重连 join → push `pending_ui` → `GET /conversations/:id/messages?after_position=` |
| 拆解中途断 | `GET /documents/:id/decomposition`（过程输出丢失，不可回放） |
| 估算中途断 | `GET /jobs/:id`；404 = 早就结束 |
| AI 批注回复中途断 | `GET /jobs/:id` + 重拉批注 |
| 整体评审中途断 | `GET /jobs/:id` + 重拉批注（事件只在终态推一次，不回放） |
