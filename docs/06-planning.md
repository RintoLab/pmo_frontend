# 06 · 排期与执行

覆盖 `/planning`、`/calendar`、首页看板 / 甘特、项目 WBS。

## 核心原则

> **计划落点完全由服务端决定，前端不做任何推算。**

甘特的计划条来自 `GET /schedule` 的实际装箱切片，
实际条来自 `GET /history`，箭头来自 `GET /dependencies`。
**不再用 `due_on` 或估时自己排。**

前端唯一的写入动作是 `PATCH /tasks/:id { planned_start_on }`——
「把这条任务选进某一周」——之后重新拉 `/schedule` 看服务端怎么装。

---

## `/planning` 排期页

三个 tab（`?tab=`）：`schedule`（默认）/ `gantt` / `calibration`，
外加 `?project=<id>` 过滤、`?task=<id>` 打开任务详情浮层。

时间窗固定为**四周**：`rangeStart = mondayOf(today)`，`rangeEnd = rangeStart + 27 天`。

### schedule tab

三路并发取数（只在该 tab 激活时才请求）：

| 数据 | 来源 |
|---|---|
| 装箱结果 | `GET /schedule?from&to` |
| Backlog 池 | `GET /tasks?live=true&scheduled=false&sort=plan`，再过滤 `kind=work` |
| 已排期任务 | `GET /tasks?kind=work&live=true&scheduled=true&sort=plan` |
| 日历产能 | `GET /calendar/days?from&to` |

`ScheduleBoard` 展示：Backlog 列 + 四周列，每周显示

- `capacity` / `allocated`（当前周的 capacity **不含已经过去的天**）
- `calendar_known`：这一周的日历数据是否已知
- **`overflow`**：本周容量不足没装下的
- **`blocked`**：因为前置没装下而无法装箱的
- `unestimated`：已排期但 `estimate === null` 的任务，单独提示

### 拖动任务 = 改期

`moveTask(taskId, plannedStartOn)`：

- **`kind === 'summary'` 直接拒绝**，容器不参与排期。
- 同一时刻只允许一个任务在移动（`movingTaskId` 互斥）。
- 失败时（典型 422：`dependency_out_of_order` / `dependency_cycle` / `task_blocked`）
  走 `src/lib/scheduleErrors.ts` 生成人话。错误 `details` 里的依赖任务 id
  会**再逐个 `GET /tasks/:id` 补标题**，让消息说「要等 XX 完成」而不是一串 uuid；
  补标题失败就退回短 id，**不掩盖原始 422**。
- 无论成功失败都重新拉 `/schedule`，不做乐观更新。

### gantt tab

`PlanningGanttPanel` + `src/lib/ganttFromSchedule.ts`。

```
planStart/planEnd   ← /schedule 里该任务的首尾日切片
actualStart/actualEnd ← /history 的 started_at → completed_at | today
sigma               ← (P − O) / 6，单位天，画在计划条尾部作为误差范围
edges               ← /dependencies；两端都在图内才 visible，否则进 externalEdges
```

- 时间轴范围由所有出现过的日期算出，最短 14 天。
- **没有持久化的「迭代」实体**，所以 `ungrouped: true` 时不画虚构的迭代边界线。
- `depth` 是按 `parent_id` 算的 WBS 缩进层级。

### calibration tab

`GET /calibration` → `CalibrationPanel`，两块：

| 块 | 内容 |
|---|---|
| 周表 | 每周 `completed` / `comparable` / `expected_minutes` / `actual_minutes` / `unestimated` / `unmeasured` |
| 难度分档 | 每个 Fibonacci 档位的任务数、已测量数、**实际耗时中位数** |

`comparable` 是「既有估时又有实际耗时」的可比样本数；
`unestimated` / `unmeasured` 是明确的缺口计数，用来判断这周的数字可不可信。

难度分档回答的是「我们这里的 5 点大概是多少分钟」，用于反过来校准估算。

---

## `/calendar` 日历页

按月翻页。取数窗口不是自然月，而是**覆盖整月的完整周**：
`from = mondayOf(monthStart)`，`to = 下月首日所在周的周一 + 6`，
这样月视图不会出现半截周。

```ts
interface CalendarDay {
  day: string
  kind: 'holiday' | 'workday' | null   // 导入日历的例外；仅请假时为 null
  name: string | null
  leave: { minutes, name, ... } | null
  base_capacity_minutes: number        // 日历给的基准
  capacity_minutes: number             // 扣掉请假后的实际
}
```

- `imports` 列出各年份法定节假日的导入来源与时间。
- **请假分全天与部分**：全天由客户端写 `minutes: 1440`，部分则写实际分钟数。
  写入 `PUT /calendar/days/:day/leave`，撤销 `DELETE`。
- 每次写完都整体 reload，不做乐观更新；失败弹 flash 并保持原状。

---

## 看板 TaskBoard

**看板在首页 `/`（`?view=board`），不在项目详情页。** 跨项目，可用 `?project=` 过滤。

`src/lib/boardFromTasks.ts`：

- **只上 `kind === 'work'` 的叶子**，`summary` 是封面不上板。
- 列 = 状态泳道。真实状态机只有三列 `todo / in_progress / done`；
  `BOARD_COLUMN_ORDER` 里的 `pending_review` 是给未来留的，
  当前真实数据走 `BOARD_LIVE_COLUMN_ORDER`。
- **`backlog` 不是后端状态**：`open` 且 `planned_start_on == null` 推导而来，
  排在 todo 左侧，默认隐藏，开关状态持久化到 localStorage。
- `cancelled` 默认不上板，可由筛选打开第五列。
- `blocked` 是**推导展示态**，不写进 `status`。
  当前 `tasksToBoard` 不查依赖，所以真实看板上 `blocked` 恒为 false；
  依赖信息只在 `/demo/board` 与任务详情卡里体现。
- `estimateConfirmed` 就是 `estimate != null`——**没填估时和估时为 0 是两回事**。

卡片详情 `TaskCardDetail` 显示三点估时、难度、实际耗时、上下游依赖、
父子关系、来源文档，并可直接改状态与估算（`TaskEstimationPanel`）。

## WBS

**WBS 在项目详情页 `/projects/:slug?tab=wbs`。**

`src/lib/wbsFromTasks.ts`：项目全部任务按 `parent_id` 拼成完整树，
`planned_start_on` 只作为每行元数据。

| 概念 | 叶子 | 容器 |
|---|---|---|
| `status` | 自身 | 由子任务推导 |
| `estimateHours` | PERT 期望值 | Σ 非 cancelled 叶子后代 |
| `estimateConfirmed` | 自身 | 全部计入估时的叶子后代都已确认 |
| `progress` | — | 子树加权进度 0–1，**cancelled 不计入分母** |
| `blocked` | `todo` 且有未完成上游 | 任一叶子后代 blocked |

森林分两棵：`scheduled`（有 `planned_start_on`）与 `unscheduled`（Backlog）。
**父不在同一分组时，子任务升为根**，避免出现半棵树。

甘特只画真正装进日期的 work；**通览容器与 Backlog 要看 WBS**。

## 首页工作台

`/` 是混合导航页：

- 项目卡片列表（含新建项目：填名字自动 slugify，可手改）
- 跨项目工作视图 `?view=board|gantt`，`?project=<id>` 过滤
- `?task=<id>` 打开任务详情浮层（走 `useSearchParamOverlay`，可分享可后退）

首页的甘特目前仍用 mock 数据（`sample: true`），真实甘特在 `/planning?tab=gantt`。

## AI 估算

在任务详情面板发起：

```
POST /tasks/:id/estimate { kind: 'difficulty' | 'time' }  → 202 Job
join task:{id} → 收 estimation { job_id, kind, status, error }
succeeded 后重新拉任务才能看到数字
```

需要先在 `/settings/profile` 配好 `estimation_actor`，否则 `no_estimation_actor`。
在途 job 缓存在 `src/lib/estimationJobCache.ts`，刷新页面后仍能接上。
