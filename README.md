# Rinto PMO Frontend

知识库前端（Vite + React 19 + TypeScript）。项目管理是知识库上的一种工作流。

文档承载**结论**，话题承载**过程**，提案 → 提交 → 修订承载**改动**，任务承载**执行**。

## 快速开始

```bash
pnpm install
cp .env.example .env
pnpm dev
```

开发时 Vite 把 `/api` 与 `/socket` 代理到 Phoenix（默认 `http://localhost:4000`，
改 `API_PROXY_TARGET` 可换目标）。

跨 worktree 联调、私有 Tidewave 注册及实例清理，见 [Compose 与 Tidewave 联调指南](deploy/dev/README.md)。

| 命令 | 说明 |
|---|---|
| `pnpm dev` | 开发服务器 |
| `pnpm build` | 类型检查 + 生产构建 |
| `pnpm lint` | oxlint |
| `pnpm test` | vitest |
| `pnpm preview` | 预览构建产物 |

## 文档

完整文档在 [`docs/`](docs/README.md)，按当前代码整理，可作为独立资料导出。

| # | 文档 |
|---|---|
| 01 | [领域模型](docs/01-domain-model.md) —— 文档 / 批注 / 话题 / 提案 / 任务 |
| 02 | [代码结构](docs/02-architecture.md) —— 目录分层、数据流、路由表 |
| 03 | [REST API](docs/03-rest-api.md) —— 前端实际调用的全部端点与错误约定 |
| 04 | [实时通道](docs/04-realtime.md) —— 四个 Phoenix channel |
| 05 | [文档工作台](docs/05-document-workspace.md) —— `/documents/:id` 交互规格 |
| 06 | [排期与执行](docs/06-planning.md) —— 装箱、甘特、校准、日历、看板、WBS |
| 07 | [国际化与主题](docs/07-i18n-theming.md) |
| 08 | [开发指南](docs/08-development.md) —— 环境、脚本、配置注入、测试 |
| 09 | [部署](#发布) —— Gitea 容器镜像和 Compose |
| 10 | [已知缺口](docs/10-gaps.md) —— 契约缺口、死代码、技术债 |

`docs/_legacy/` 是后端交接来的旧文档原件，**已知与代码不符**，仅作追溯。

## 当前范围

已接入的能力：

- **工作集（Worksets）**：`/worksets` 围绕一个目的组织人与 Agent 协作所需的临时文档，可用于审阅、讨论、排查和执行准备，无需关联项目；列表默认只显示“进行中”，可筛选“已完成”或“全部状态”。支持标记完成和重新打开，点击详情页标题可复制 `rinto://workset/<id>` 引用链接，点击 ID 可复制网页链接；还支持 Markdown 直接编辑、历史查看与恢复、版本冲突合并和归档。完成后仍可编辑，归档后只读；不进入普通文档列表。未保存草稿保留在当前浏览器会话中。
- **项目**：CRUD、归档
- **参与者**：人 / AI persona，以及四个系统角色槽位（标题 / 拆解 / 估算 / 批注）
- **文档**：顶层资源，支持全部 / 按项目 / 未归属；Markdown 导入、软归档、修订列表
- **批注与话题**：阅读器高亮、划选建批注、确认 / 取消确认、人类与 AI 回复；
  话题走 WebSocket，支持流式、附件、@资源引用
- **提案 / 争用 / 提交**：正文段落标记待提交改动与争用，可对比、裁决、
  带提案引用开裁决话题，并按 block 选择改动与本次确认的批注后创建新修订
- **拆解 / 落库**：正式文档拆成任务文档（WebSocket 看进度），任务文档采纳后落库
- **排期与复盘**：`/planning` 提供跨项目 Backlog、四周容量装箱、溢出 / 阻塞 / 未估时区、
  计划 vs 实际甘特和难度校准；**计划落点完全读取 `/schedule`，不在前端推算**
- **日历**：`/calendar` 按月查看产能，支持全天与部分请假
- **看板 / WBS**：首页跨项目状态看板，项目详情页 WBS 树
- **飞书通知**：在「设置 → 飞书通知」（`/settings/feishu-notify`）扫码开通、绑定收件人、验证并设置默认 bot。需配置飞书通知中继，见下文。
- **多语言与主题**：zh-CN / en-US，14 套主题 + 文档字体字号与代码 / 图表副主题

尚未接入的能力见 [docs/10-gaps.md](docs/10-gaps.md)。

## 环境变量

| 变量 | 说明 | 默认 |
|---|---|---|
| `API_BASE_URL` | API 基址 | `/api/v1` |
| `API_TOKEN` | 临时使用的部署级共享 Token | 空 |
| `API_PROXY_TARGET` | 开发代理目标 | `http://localhost:4000` |
| `TIDEWAVE_ALLOWED_ORIGINS` | Tidewave 允许的来源，多个值用逗号分隔 | Tidewave 默认规则 |
| `SOCKET_URL` | Phoenix Socket 地址 | `/socket` |
| `RESOURCE_LINK_ALLOWED_HOSTS` | 允许解析的 HTTP(S) 资源链接域名，逗号分隔 | 空；不默认放行任何域名 |

`predev` / `prebuild` 会把允许提供给浏览器的配置生成为 `public/runtime-config.js`。
应用代码不通过 `import.meta.env` 读配置。**`API_TOKEN` 目前仍会随前端产物公开**，
账号登录完成后可直接从运行时配置中移除。详见
[docs/08-development.md](docs/08-development.md#运行时配置注入)。

资源链接白名单按 hostname 精确匹配，忽略大小写和端口，不自动允许子域名或通配符。
白名单完全以环境变量为准，正式域名、当前页面域名及本机开发地址均需显式配置。
例如在 Nacos 的 `HOME / PMO_FE / .env` 中添加 `RESOURCE_LINK_ALLOWED_HOSTS=pmo.kenton.wang,localhost`，
多个域名用逗号分隔，值不含协议、端口或路径。从受保护的配置源生成部署机上的
`runtime-config.js` 后，按 Compose 操作说明重新绑定文件并刷新页面即可生效，
无需重新打包应用代码。浏览器不会实时订阅 Nacos。
站内相对链接和 `rinto://` 链接继续支持；白名单外的网址保留原文，不触发资源查询。

## 飞书通知联调

RINTO-25 按 R2.2 §3、§4、§8（固定修订 `01a225f3-e0c4-7eb6-a911-b5a78a4f9a89`），接入后端 [PR #8](https://gitea.kenton.wang/Rinto/pmo_backend/pulls/8) 的 `bd6ecf6e161fc8e980ecfde987f1f5d00ebf6127`。

- 使用隔离数据库并执行迁移。在后端设置 `RINTO_NOTIFY_ENABLED=true`、`RINTO_NOTIFY_KEY_FILE`（服务端可读的受限密钥文件）、`RINTO_NOTIFY_LINK_ORIGINS`（此次验收链接的 HTTPS origin）。仅可信内网可访问通知接口。备用单聊绑定按后端 `deploy/notify-relay.md` 安装监听器并配置飞书权限；缺少监听能力时页面提示但不发口令。
- 本机联调可用 `API_BASE_URL=/api/v1 API_TOKEN=<隔离实例的 PMO actor token> API_PROXY_TARGET=<后端地址> pnpm dev --host 127.0.0.1`。共享联调使用静态构建与受控 API 代理，不开放开发服务器或 Tidewave。不要把飞书应用密钥或中继密钥放入任何前端配置。
- 页面使用 `/api/v1/notify` 管理接口，按 bot 状态显示测试进度、诊断码和测试回执 ID。内网复验可凭 ID 查 `GET /notify/{id}`，前端不代理中继报送或回执路由。扫码会话 ID 存在当前标签的会话存储；绑定口令只在签发它的页面临时显示，刷新不会恢复该口令。
- 离线浏览器复验：`pnpm build && node scripts/check-feishu-notify.mjs`（可设 `CHROME_PATH`、`SCREENSHOT_DIR`）。实机需由本人扫码，确认手机收到「PMO 飞书通知测试」后再设为默认。测试私信用于核对收件人，不含原文链接；应另通过内网调用提交带许可链接的业务通知，并在手机验证跳转。

## 发布

生产容器从本仓根目录执行 `docker build -t pmo-frontend:trial .`。镜像内是 Vite 静态产物和 Nginx，不运行开发服务器；`/api/` 和 `/socket` 代理至 Compose 服务 `api:4000`。浏览器专用 `runtime-config.js` 在部署时只读挂载，不从构建环境注入 token。

Gitea Actions 无需发布开关。推送到 `main`（含合并 PR）会在测试和构建通过后更新 `latest`，请在合并前确认。推送匹配 `VERSION` 的 Git tag `vX.Y.Z` 会在测试和构建通过后发布同名版本镜像，不更新 `latest`。普通分支、PR、引用删除和不匹配的发版 tag 均不发布。**bump 版本要同时改 `VERSION` 和 `package.json`**。将正式版本日志中的 `Deploy image: …@sha256:…` 和后端镜像引用成对交给管理员现有的 Compose 管理流程。Actions 不连目标机；更新 `latest` 不部署，也不影响已运行的容器。

发布任务在 `node-24.10` 验证、测试和编译；`image-builder` 只用产物打包 OCI 镜像，`ubuntu-24.04` 负责推送。前后端共用的 `compose.yaml`、Actions 配置项、隔离复验和切换／回退步骤见后端仓库的 [Compose 操作说明](https://gitea.kenton.wang/Rinto/pmo_backend/src/branch/main/deploy/compose/README.md)。
