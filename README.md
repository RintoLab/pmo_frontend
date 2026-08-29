# Rinto PMO Frontend

知识库前端（Vite + React + TypeScript）。项目管理是知识库上的一种工作流。

对应设计文档：`~/Kenton/pmo_doc`，任务清单 P9。

## 当前范围

后端已就绪的 API：

- 项目 CRUD / 归档
- 项目仓库配置
- 参与者（actors）
- 仓库凭据（repo credentials）
- **文档顶层资源**：列表（全部 / `project_id` / `project_id=none`）、创建、详情、软归档、修订列表

前端已实现：

- **T9.1** 脚手架：REST 客户端、Token 配置、错误码到人话映射
- **项目列表 / 详情**：新建、编辑、归档；仓库增删改；项目内文档摘要入口
- **设置**：参与者（人 / AI persona）、仓库凭据
- **首页橱窗**：混合导航页，各展示少量文档与项目；完整列表进 `/documents`、`/projects`
- **T9.2 文档浏览（顶层）**：与项目并列的导航；全部 / 按项目 / 未归属；导入 Markdown（可不选项目）；归档；阅读页路由 `/documents/:id`
- **T9.3 / T9.4** 阅读器、批注与话题 UI 已接入真实 API；历史视图展示修订列表（编号 diff 待后端）
- **提案 / 争用 / 提交**：正文段落标记待提交改动与争用；可对比提案、裁决竞争版本、带提案引用开裁决话题，并按 block 选择改动与本次解决的批注后创建新修订
- **拆解 / 落库**：正式文档可拆成任务文档（WebSocket 看进度）；任务文档采纳后可落库。状态看板与 WBS 使用项目任务列表
- **排期与复盘**：`/planning` 提供跨项目 Backlog、四周容量装箱、溢出/阻塞/未估时区、日历请假、计划 vs 实际甘特和难度校准；计划落点完全读取 `/schedule`，不在前端推算

文档树父节点、改归属、反向链接、取消归档等能力等对应 API 就绪后再补。

## 开发

```bash
pnpm install
pnpm dev
```

环境变量（`.env`）：

| 变量 | 说明 | 默认 |
|---|---|---|
| `API_BASE_URL` | API 基址 | `/api/v1` |
| `API_TOKEN` | 临时使用的部署级共享 Token | 空 |
| `API_PROXY_TARGET` | 开发代理目标 | `http://localhost:4000` |
| `SOCKET_URL` | Phoenix Socket 地址 | `/socket` |

开发时 Vite 把 `/api` 代理到 Phoenix。请确保后端在 `4000` 端口运行，或改代理目标。

`predev` / `prebuild` 会把允许提供给浏览器的配置生成为 `public/runtime-config.js`。应用代码不再通过 `import.meta.env` 读取配置；`API_TOKEN` 目前仍会随前端产物公开，账号登录完成后可直接从运行时配置中移除。

### R-Nacos 生产配置

Gitea Actions 构建时会登录 R-Nacos，把整份 env 配置保存为 `.env.production.local`，再生成前端运行时配置。R-Nacos 中默认使用：

- Namespace：`HOME`（Namespace ID 同样为 `HOME`，通过 Actions Variable `NACOSNAMESPACE` 提供）
- Group：`PMO_FE`
- Data ID：`.env`
- 类型：`properties` 或 `text`
- 配置内容：

```dotenv
API_BASE_URL=/api/v1
API_TOKEN=your-temporary-token
SOCKET_URL=/socket
# 目标服务器上的内部 Nginx 将 /api、/socket 转发到此地址
BACKEND_UPSTREAM=https://pmo-api.kenton.wang
```

仓库需要配置以下 Actions 值：

| 类型 | 名称 | 说明 |
|---|---|---|
| Variable | `NACOSURL` | R-Nacos 地址，可填写服务根地址或以 `/nacos` 结尾的地址 |
| Variable | `NACOSUSER` | OpenAPI 登录用户名 |
| Variable | `NACOSNAMESPACE` | 实际 Namespace ID；当前 R-Nacos 中填写 `HOME` |
| Secret | `NACOSPASS` | OpenAPI 登录密码 |

Namespace 显示名称、Group 和 Data ID 已在构建工作流中固定。工作流优先使用 `NACOSNAMESPACE` 作为 `tenant`；未配置时才根据 `HOME` 的显示名称动态查询实际 Namespace ID。R-Nacos 地址、用户名和 Namespace ID 使用 Actions Variables，密码使用 Secret。

### 自动部署

工作流由 `main`、任意 tag 或手动执行触发。本地发布版本读取仓库根目录的 `VERSION`，并强制校验它与 `package.json` 的 `version` 一致；版本不一致时工作流直接失败。因此 bump version 时需要同时更新这两个文件。最近一次成功发布的版本和 commit 记录在 R-Nacos 的 `HOME/PMO_FE/.deployment`（`properties` 类型）中。只有应用切换和健康检查成功后才更新该记录，发布失败不会提前写入成功状态。

| 触发方式 | 版本相同 | commit 相同 | 行为 |
|---|---|---|---|
| `main` | 是 | 任意 | 跳过 |
| `main` | 否 | 任意 | 发布 |
| tag | 是 | 是 | 跳过，避免同一 commit 二次发布 |
| tag | 是 | 否 | 强制发布 |
| tag | 否 | 任意 | 强制发布 |
| 手动 | 任意 | 任意 | 无条件强制发布 |

需要发布时，工作流会将 `dist` 打成 `tar.gz`，通过 SSH 上传至目标服务器，并以版本目录 + `current` 符号链接原子切换。默认发布到 `/apps/pmo_frontend`。随后安装 `deploy/nginx/pmo_frontend.conf.template` 生成的内部 HTTP origin 配置、校验并 reload。切换后会通过目标服务器本机 Nginx 检查首页、`runtime-config.js`、`/api/v1` 和 `/socket/websocket`；连续 10 次检查失败会恢复上一个前端版本并让 Actions 失败。服务器默认保留最近 5 个版本。

需要配置：

| 类型 | 名称 | 必填 | 默认值 / 说明 |
|---|---|---|---|
| Variable | `DEPLOYHOST` | 是 | Debian 目标主机名或 IPv4 地址 |
| Variable | `DEPLOYPORT` | 否 | SSH 端口，默认 `22` |
| Variable | `DEPLOYROOT` | 否 | 发布目录，默认 `/apps/pmo_frontend` |
| Secret | `DEPLOY_PRIVATE_KEY` | 是 | `deploy` 与 `root` 共用的 SSH 私钥；对应公钥需加入两个用户的 `authorized_keys` |
| Secret | `DEPLOYKNOWNHOSTS` | 否 | 可不配置；未配置时工作流自动使用 `ssh-keyscan` 获取，配置后则可校验预先信任的主机公钥 |
| Secret | `LARK_APP_ID` | 是 | 飞书企业自建应用的 App ID |
| Secret | `LARK_APP_SECRET` | 是 | 飞书企业自建应用的 App Secret |
| Secret | `LARK_CHAT_ID` | 是 | 接收部署通知的飞书群 `chat_id` |

工作流会在判断发布条件之前通过企业自建应用机器人创建一张卡片，随后更新同一张卡片：无需发布时标记为“已跳过”，实际发布时在任务结束后标记为发布成功、发布失败或已取消。卡片展示版本、Ref、Commit、判断说明和 Gitea 运行链接。通知步骤设置为非阻塞，飞书接口异常不会改变部署结果。应用机器人需要加入目标群，并开通发送消息和更新卡片所需权限。

飞书自定义机器人 Webhook 只能发送一次性卡片，无法更新原消息，因此同卡片更新方案不使用 `LARK_WEBHOOK_URL` 和 `LARK_SIGNING_SECRET`；这两个已有 Secret 可以保留，但不会被当前工作流读取。

`BACKEND_UPSTREAM` 是目标服务器上内部 Nginx 代理的后端地址；当前后端域名可配置为 `https://pmo-api.kenton.wang`。它从 R-Nacos 的 `PMO_FE/.env` 读取；未配置时默认使用 `http://127.0.0.1:4000`，无需再创建同名 Actions Variable。内部 Nginx 会携带正确的 upstream Host 与 TLS SNI。

部署明确区分两个用户：`deploy` 负责上传、解包以及切换 `/apps/pmo_frontend/current`，因此 `/apps` 及项目目录保持归 `deploy` 所有；`root` 仅负责在 Debian 上通过 `apt-get` 安装 Nginx（尚未安装时）、写入 `/etc/nginx/conf.d/pmo_frontend.conf`、停用 Debian 自带的默认站点，以及校验、启动或 reload Nginx。两个用户使用同一份 SSH 私钥直接登录，不依赖 `sudo`。

这里不配置公网域名和 TLS，统一作为 `default_server` 监听内部 HTTP；前置反向代理负责域名、SSL 终止，并应传递 `Host`、`X-Forwarded-Proto` 与 WebSocket Upgrade 头。内部 Nginx 默认代理 `/api/` 和 Phoenix `/socket`，其余路径提供前端静态文件及 React Router history fallback。

## 脚本

- `pnpm dev` — 开发服务器
- `pnpm build` — 类型检查 + 生产构建
- `pnpm lint` — oxlint
- `pnpm test` — vitest
- `pnpm preview` — 预览构建产物
