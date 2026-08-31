# 02 · 代码结构

## 技术栈

| 项 | 选型 |
|---|---|
| 构建 | Vite 8 + `@vitejs/plugin-react` |
| 语言 | TypeScript 7（`strict`、`noUnusedLocals`、`noUnusedParameters`、`verbatimModuleSyntax`） |
| UI | React 19 + react-router-dom 7 |
| 样式 | Tailwind 4（`@tailwindcss/vite`）+ CSS 变量主题 |
| 组件 | Radix UI primitives + `components/ui` 自维护壳（shadcn 风格，未引入 shadcn CLI） |
| 图标 | lucide-react |
| 实时 | `phoenix` JS 客户端 |
| 渲染 | shiki（代码高亮）、mermaid（图表） |
| 测试 | vitest |
| Lint | oxlint |
| 包管理 | pnpm |

路径别名 `@/*` → `./src/*`，在 `tsconfig.json` 与 `vite.config.ts` 两处都配了。

## 目录分层

```
src/
  api/        # 传输层：REST 封装 + Phoenix channel 客户端 + 响应解析
    mock/     # demo 页用的本地假数据（不持久化）
  types/      # 领域类型 + 归一/派生纯函数
  lib/        # 纯逻辑：视图模型转换、diff、格式化、排序（全部可单测）
  hooks/      # React 状态胶水
  components/ # 展示组件
    ui/       # 无业务的基础件（button/dialog/table/...）
    docs/ board/ gantt/ wbs/ planning/ calendar/ chat/ projects/ layout/
  pages/      # 路由级容器
  i18n/       # 字典与 Provider
  theme/      # 主题注册表与 Provider
  config.ts   # 运行时配置读取
```

### 分层规矩

1. **`api/` 不认识 React。** 它只做 fetch / channel、错误归一、响应校验。
2. **`lib/` 是纯函数。** API 数据 → 视图模型的转换全在这里，因此可以脱离 DOM 单测。
   典型：`boardFromTasks.ts`、`wbsFromTasks.ts`、`ganttFromSchedule.ts`、`docDiff.ts`。
3. **`types/` 里允许放纯函数**，但只放与类型强绑定的归一逻辑
   （如 `normalizeDocBlock`、`documentBlocks`、`isPiUiRequest`）。
4. **`pages/` 负责取数与编排**，`components/` 尽量只吃 props。
5. 每个 `lib/*.ts` 与关键 `api/*.ts` 都有同名 `.test.ts` 并置。

### 数据流

```
                 ┌─ REST ──> api/*.ts ──> types/*(归一) ──┐
后端 Phoenix ────┤                                        ├──> lib/*(视图模型) ──> components
                 └─ WS ────> api/*Channel.ts ─────────────┘
                                                     ▲
                                 pages/* 用 useAsync 编排取数、缓存、reload
```

取数统一走 `hooks/useAsync.ts`：接收 `(signal) => Promise<T>` 与依赖数组，
返回 `{ data, error, loading, reload }`，卸载时 abort。

## 路由表

以 `src/App.tsx` 为准。所有路由都嵌在 `AppShell` 下。

| 路径 | 页面 | 说明 |
|---|---|---|
| `/` | `HomePage` | 工作台：项目卡片 + 跨项目看板 / 甘特（`?view=board\|gantt`，`?project=<id>` 过滤） |
| `/documents/:docId` | `DocumentPage` | 文档工作台，见 [05](05-document-workspace.md) |
| `/projects/:slug` | `ProjectDetailPage` | 项目详情，tab = `wbs` / `docs` / `settings` |
| `/planning` | `PlanningPage` | 排期，tab = `schedule` / `gantt` / `calibration` |
| `/calendar` | `CalendarPage` | 日历与请假 |
| `/conversations` | `ConversationsPage` | 全局话题页 |
| `/settings/profile` | `ProfilePage` | 系统角色（四个 actor 槽位） |
| `/settings/actors` | `ActorsPage` | 参与者管理 |
| `/settings/credentials` | `CredentialsPage` | 仓库凭据 |
| `/demo/annotations` | `AnnotationDemoPage` | **临时**：批注体验页，本地 mock，不持久化 |
| `/demo/board` | `BoardDemoPage` | **临时**：看板 backlog 列体验页 |

### 重定向

| 来源 | 去向 | 原因 |
|---|---|---|
| `/documents` | `/` | 独立文档列表页已下线，首页承担导航 |
| `/projects` | `/` | 同上 |
| `/sessions` | `/conversations` | 改名 |
| `/planning?tab=calendar` | `/calendar` | 日历从 tab 提为独立页 |
| `/projects/:slug/documents/:docId` | `/documents/:docId` | 文档已是顶层资源 |
| `*` | `/` | 兜底 |

> `/documents` 与 `/projects` 是**重定向而非列表页**。对应的
> `DocumentListPage.tsx` / `ProjectListPage.tsx` / `SessionsPage.tsx` 目前无人引用，
> 见 [10-gaps.md](10-gaps.md)。

## 布局壳 AppShell

- 固定 `h-14` 顶栏：PMO 标识 → 主导航（排期 / 日历 / 话题）→ 语言、主题、设置。
- **Full-bleed 页面**（占满剩余视口、内部自己滚）：`/`、`/documents/:id`、
  `/conversations`、`/demo/annotations`。其余页面套 `min(1360px, 100% - 40px)` 内容宽。
- `DocReaderSettingsProvider` 挂在壳层而非文档页，这样全局切主题时能立刻
  取消文档副主题覆盖。
- `<ChatWindow />` 挂在壳底，**站点级悬浮话题窗**，任意页面可用。

## 页面清单速查

| 组件 | 行数量级 | 职责 |
|---|---|---|
| `DocumentPage` | ~3.1k | 阅读 / 历史双模式 + 批注 + 话题 + 提案 + 拆解，全站最重 |
| `PlanningPage` | ~420 | 三 tab 编排 + Backlog 装箱操作 |
| `HomePage` | ~420 | 项目 CRUD + 跨项目看板 / 甘特 |
| `ProjectDetailPage` | ~296 | WBS / 文档 / 设置三 tab |
| `CalendarPage` | ~111 | 日历面板容器 |
| `ConversationsPage` | ~20 | 极薄，实际内容在 `components/chat` |

页面之间的 overlay（任务详情、话题详情）统一用 `useSearchParamOverlay`
把状态放进 query string，因此可分享、可后退。
