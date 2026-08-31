# 08 · 开发指南

## 快速开始

```bash
pnpm install
cp .env.example .env      # 按需填 API_TOKEN
pnpm dev
```

Node 用 24.x（CI 跑 `node-24.10`），pnpm 用 11.18.0（CI 通过 Corepack 固定）。

## 脚本

| 命令 | 说明 |
|---|---|
| `pnpm dev` | 开发服务器（`predev` 先生成运行时配置） |
| `pnpm build` | `tsc --noEmit` + `vite build`（`prebuild` 先生成运行时配置） |
| `pnpm lint` | oxlint |
| `pnpm test` | vitest 单次运行 |
| `pnpm preview` | 预览构建产物 |

**`pnpm build` 包含完整类型检查**，所以漏翻的 i18n key、未使用的变量
（`noUnusedLocals` / `noUnusedParameters`）都会让构建失败。

## 环境变量

写在 `.env`（以及 `.env.local` / `.env.<mode>` / `.env.<mode>.local`）：

| 变量 | 说明 | 默认 |
|---|---|---|
| `API_BASE_URL` | API 基址 | `/api/v1` |
| `API_TOKEN` | 临时使用的部署级共享 Token | 空 |
| `API_PROXY_TARGET` | 开发代理目标 | `http://localhost:4000` |
| `SOCKET_URL` | Phoenix Socket 地址 | `/socket` |
| `BACKEND_UPSTREAM` | **仅部署用**，目标机内部 Nginx 的后端地址 | `http://127.0.0.1:4000` |

## 运行时配置注入

应用代码**不读 `import.meta.env`**。配置走一层生成的运行时文件：

```
.env* + process.env  →  scripts/generate-runtime-config.mjs
                     →  public/runtime-config.js
                     →  globalThis.__RINTO_CONFIG__
                     →  src/config.ts
```

```js
globalThis.__RINTO_CONFIG__ = Object.freeze({ apiBaseUrl, apiToken, socketUrl })
```

细节：

- 读取顺序 `.env` → `.env.local` → `.env.<mode>` → `.env.<mode>.local`，
  **`process.env` 最后覆盖**（Actions / shell 直接给的变量优先）。
- 读文件失败时只吞掉 `ENOENT` / `EACCES` / `EPERM`——
  某些环境会阻止子进程直接读受保护的 `.env`，值已由 mise 注入环境变量。其他错误照抛。
- 序列化时把 `<` 转义成 `<`，防止 `</script>` 提前闭合。
- 好处：**同一份构建产物可以换配置重新部署**，不用重新 build。
- 代价：**`API_TOKEN` 会随前端产物公开**。这是当前临时方案，账号登录做完后
  可以直接从运行时配置里摘掉。

## 开发代理

`vite.config.ts` 把两条路径代理到 `API_PROXY_TARGET`：

| 路径 | 说明 |
|---|---|
| `/api` | `changeOrigin: true` |
| `/socket` | `changeOrigin: true`, **`ws: true`** |

所以本地开发要么后端跑在 `:4000`，要么改 `API_PROXY_TARGET`。

`tidewave/vite-plugin` 也挂在 plugins 里。

## 测试

vitest，测试文件与被测代码**并置**（`foo.ts` 旁边放 `foo.test.ts`）。
排除 `node_modules` / `dist` / `.worktrees` / `.pnpm-store`。

已有测试覆盖两类：

- **`src/lib/*`**：视图模型转换与纯逻辑——`boardFromTasks`、`wbsFromTasks`、
  `ganttFromSchedule`、`docDiff`、`lineDiff`、`markdownSegments`、`documentImport`、
  `taskEstimate`、`scheduleErrors`、`conversations.*`、`inlineRefs`、`repoSync` 等。
- **`src/api/*`**：请求构造与响应解析——`annotations`、`proposals`、`tasks`、
  `schedule`、`settings`、`documents.decomposition`、`jobs`、`estimations`、`repos`、
  三个 channel 客户端、`apiToken`。

`scripts/` 下的部署脚本也有测试（`r-nacos-deployment.test.mjs`、
`lark-deploy-notification.test.mjs`）。

### 写测试的取向

**把逻辑挤进 `lib/` 再测**，而不是渲染组件测。页面组件基本没有测试，
这是有意的取舍：转换规则（上卷、装箱切片、diff、状态推导）才是易错的地方，
而它们都是纯函数。

## 代码规范

- oxlint 配置在 `.oxlintrc.json`，开了 `react` 与 `oxc` 两个插件，
  `react/rules-of-hooks` 是 error。
- 路径一律用 `@/` 别名，不写相对路径爬目录。
- `verbatimModuleSyntax` 打开，**类型导入必须写 `import type`**。
- 注释用中文，说「为什么」而不是「是什么」；现有代码里大量注释都在解释
  某个约定背后的坑（例如「turn_end 可能略早于 Recorder 提交」），沿用这个风格。

## 提交与发布

- **直接提交到 `main`**，不开特性分支。
- 提交前跑 `pnpm test` 与 `pnpm lint`。
- 提交信息前缀：`feat` / `fix` / `test` / `docs` / `chore` / `refactor` / `chore(deps)`。
- **bump 版本要同时改 `VERSION` 和 `package.json`**，
  两者不一致会让部署工作流直接失败（见 [09](09-deployment.md)）。
