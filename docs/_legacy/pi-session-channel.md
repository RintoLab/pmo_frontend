# Pi Session Channel 对接手册

前端通过 WebSocket 接入 AI 会话：接收流式对话、回答 agent 的确认请求。

相关模块：`RintoPMO.OSProcess`（进程管理）、`RintoPMO.Agent.PiSession`（会话）、
`RintoPMOWeb.PiSessionChannel`（前端接口）。

---

## 1. 快速开始

```js
import {Socket} from "phoenix"

const socket = new Socket("/socket")
socket.connect()

const chan = socket.channel(`pi_session:${sessionId}`, {create: true})

chan.on("pending_ui",  ({pending_ui}) => pending_ui.forEach(showDialog))
chan.on("event",       frame => renderConversation(frame))
chan.on("ui_request",  req   => showDialog(req))
chan.on("ui_resolved", ({ui_id}) => dismissDialog(ui_id))
chan.on("exit",        ({status}) => showDisconnected(status))

chan.join()
  .receive("ok",    () => console.log("joined"))
  .receive("error", ({reason}) => console.error(reason))

chan.push("prompt", {message: "帮我看看这个函数"})
```

端点：`/socket`（仅 websocket，未开 longpoll）。

---

## 2. 核心概念

### 会话独立于连接

会话是**服务端**的长驻进程，不随浏览器标签页存亡：

| 动作 | 会话 | pi 进程 |
|---|---|---|
| 前端断开 / 离开 channel | 存活 | 存活 |
| 重新 join | 恢复，补推未答问题 | 不变 |
| `close` 消息 | 结束 | 被回收 |
| BEAM 重启 | 丢失 | 被回收 |

这样设计是为了让「挂起等人」成立——用户关掉页面、几小时后回来，问题还在。

### 挂起没有超时

agent 提问后会**无限期**等待，服务端不会替用户做决定，也没有任何定时器会自动取消。
代价是：没人回答的会话会一直占着一个 node 进程。**谁创建谁负责 `close`。**

### 会话不持久化

会话状态在 pi 的 OS 进程内存里。进程崩溃或 BEAM 重启后，会话及其未答问题一并丢失，
且**不会自动重启**（`restart: :temporary`）——重启一个空会话只会误导调用方。

前端应对：join 收到 `{reason: "not_found"}` 时，按「会话已过期」处理。

---

## 3. 消息参考

### Join

```js
socket.channel(`pi_session:${id}`, {})              // 附加到已有会话
socket.channel(`pi_session:${id}`, {create: true})  // 不存在则创建
```

| 结果 | 含义 |
|---|---|
| `ok` | 已接入 |
| `error {reason: "not_found"}` | 会话不存在且未要求创建 |
| `error {reason: "pi_not_found"}` | 服务端找不到 pi 可执行文件 |

Join 成功后**立刻**收到一条 `pending_ui` 推送，内含当前所有未答问题（可能为空数组）。
这是断线重连后恢复 UI 的依据，不要跳过。

### 前端 → 服务端

| 事件 | 载荷 | 回复 |
|---|---|---|
| `prompt` | `{message, images?, streamingBehavior?}` | 整轮结束后 `{success: true}` |
| `command` | `{type: "...", ...}` 任意 RPC 命令 | 该命令的 response |
| `answer` | `{ui_id, value \| confirmed \| cancelled}` | `ok` / `error` |
| `pending_ui` | `{}` | `{pending_ui: [...]}` |
| `close` | `{}` | `{closed: true}`，随后 channel 关闭 |

**`prompt` / `command` 的回复是异步的**，可能等很久（触发提问时会等到人回答之后）。
期间 channel 保持可用——这是刻意设计：否则用户无法通过同一个 channel 回答那个问题。

`answer` 的三种形态对应不同 `method`：

```js
chan.push("answer", {ui_id, value: "B"})        // select / input / editor
chan.push("answer", {ui_id, confirmed: true})   // confirm
chan.push("answer", {ui_id, cancelled: true})   // 任意 method，表示拒绝
```

`select` 的 `value` 必须是 `options` 数组里的**原字符串**，不是索引。

错误回复：`{reason: "unknown_ui_request"}`（问题不存在或已被回答）、
`{reason: "invalid_answer"}`（三种形态都不匹配）、`{reason: "unknown_event"}`。

### 服务端 → 前端

| 事件 | 载荷 | 说明 |
|---|---|---|
| `pending_ui` | `{pending_ui: [request]}` | 仅 join 后推一次 |
| `event` | pi 的对话帧 | 见下 |
| `ui_request` | 见下 | 需要人确认 |
| `ui_resolved` | `{ui_id}` | 该问题已答，可关闭弹窗 |
| `exit` | `{status}` | pi 结束，channel 随即关闭 |

`event` 只包含五种对话帧，其余（状态栏、widget、未知新类型）在服务端已被丢弃：

| type | 用途 |
|---|---|
| `message_start` | 消息开始 |
| `message_update` | **流式增量**，含 `text_delta` / `thinking_delta` / `toolcall_delta` |
| `message_end` | 消息完成 |
| `turn_start` / `turn_end` | 一轮 = 一次助手回复 + 工具结果 |

只要最终结果不要打字机效果的话，监听 `turn_end` 即可，不必处理 delta 拼接。

---

## 4. 确认请求（`ui_request`）

四种阻塞型 method，字段来自 pi 的 `rpc-types.d.ts`：

| method | 字段 | UI |
|---|---|---|
| `select` | `title`, `options[]` | 单选 |
| `confirm` | `title`, `message` | 是/否 |
| `input` | `title`, `placeholder?` | 单行输入 |
| `editor` | `title`, `prefill?` | 多行编辑 |

`id` 是问题自己的 UUID，和你 `command` 用的 id 是**两套编号**，回答时用前者。

### 什么时候会出现

**AI 在对话里提问不走这个通道**——那只是普通 assistant 文本，出现在 `event` 里，
回答方式就是下一条 `prompt`。

`ui_request` 只来自 extension。当前已安装的 extension 中，只有 `pi-mcp-adapter` 会发起
阻塞型请求，且集中在三条路径：MCP elicitation（服务器要结构化输入）、MCP sampling 审批、
MCP browser request。**纯聊天流程不会触发。**

其余 extension 只发 `setStatus` / `setWidget` / `notify` 这类不阻塞的帧，已在服务端丢弃。

---

## 5. 服务端 API

不经过 channel 时（后台任务、Oban worker 等）直接用：

```elixir
alias RintoPMO.Agent.PiSession

{:ok, pid} = PiSession.Supervisor.start_session(id: "my-session")
{:ok, resp} = PiSession.command(pid, %{"type" => "get_state"})
{:ok, questions} = PiSession.pending_ui(pid)
{:ok, _req} = PiSession.answer(pid, ui_id, {:value, "B"})
:ok = PiSession.close(pid)

PiSession.subscribe(session_id)   # 订阅事件，与 channel 并列
```

事件形如 `{:pi_session, session_id, {:ui_request, request}}`。

**注意**：`command/3` 默认 30 秒超时。可能触发提问的命令应传 `:infinity`，
或用 Task 发出、不等返回值、改从事件流取结果。超时只是调用方放弃等待，
命令仍在飞行中，人回答后会话状态会自愈。

无人可问的场景（后台任务）应立即 `answer(ui_id, :cancelled)` ——
pi 侧的取消分支是正常返回路径，不是异常。

---

## 6. 已知限制

**没有认证。** `PiSocket.connect/3` 接受任何连接。这与项目现状一致（REST API 同样开放，
`Actor` schema 明确不含认证字段），但这个 socket 能驱动 AI 执行 bash、能替人点「同意」，
风险高于只读 REST 面。接入点在 `PiSocket.connect/3`，建议尽早处理。

**子进程缓冲。** 若出现「没有流式输出、内容在结束时一次性涌出」，先查子进程而非本模块：
stdout 接管道时 C 标准库是块缓冲。实测同一个 python，`-u` 时 59/361/665ms 三次到达，
不加时三条全挤在 928ms。解法在子进程侧（`python -u` / `stdbuf -oL` / 程序自身 flush）。

**extension 环境差异。** pi 默认会发现并加载本机已安装的 extension，
所以开发机和服务器上 agent 的能力集可能不同。`--no-extensions` 能消除差异，
但会连带禁用 bash 沙箱和 MCP，需要时用 `-e` 显式指定要保留的。
当前实现未加此参数，走 pi 默认发现。

**并发写入。** 同一会话的多个 `prompt` 会并发送达 pi。pi 的输入循环不 await
（`void handleInputLine(line)`），响应可能乱序返回，靠 id 配对。前端如需串行需自行排队。

---

## 7. 测试

```bash
mix test apps/rinto_pmo_web/test/rinto_pmo_web/channels/pi_session_channel_test.exs
mix test apps/rinto_pmo/test/rinto_pmo/agent/pi_session_test.exs
```

多数测试用 shell 脚本假扮 pi，不需要真实 pi、不产生模型调用。
标了 `:pi_cli` 的测试跑真实 pi（本机已安装则默认执行）。
