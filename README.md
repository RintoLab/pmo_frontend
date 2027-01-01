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

前端与 `pmo_backend` PR #80 起的无项目契约配套：从首页打开 `/requirements/:id`，关联任务读取 `/api/v1/tasks`，文档仅按需传入 `requirement_id`。无需预建项目，不兼容历史项目嵌套接口。

联调回归：将 `scripts/fixtures/projectless_client_test.exs` 复制到**隔离的后端测试副本**的 `apps/rinto_pmo_web/test/`，设置 `FRONTEND_ROOT` 指向已安装依赖的前端目录，然后在该副本运行 `mix test apps/rinto_pmo_web/test/projectless_client_test.exs`。测试使用真实 Phoenix、测试库和 Chromium，检查从页面读取文档、查看任务/规划和创建需求时不产生项目请求。

已接入的能力：

- **草稿本（Draft Books）**：`/worksets` 围绕一个目的组织人与 Agent 协作所需的临时文档，可用于审阅、讨论、排查和执行准备，无需关联项目；列表默认只显示“进行中”，可筛选“已完成”或“全部状态”。支持标记完成和重新打开，点击详情页标题可复制 `rinto://draft_book/<id>` 引用链接，点击 ID 可复制网页链接；还支持 Markdown 直接编辑、历史查看与恢复、版本冲突合并和归档。完成后仍可编辑，归档后只读；不进入普通文档列表。未保存草稿保留在当前浏览器会话中。 草稿本内的[画本](deploy/sketchbook/README.md)可在同页切换具名交互稿。
- **习惯**：在 `/habits/:habitId` 选用或创建标签并绑定，也可仅解除绑定；在 `/habits` 按标签、确认及归档状态组合筛选。依赖已迁移的 RINTO-93 后端（见后端 `HABIT_LABELS.md`）。无独立标签管理页。
- **事实**：在知识库侧栏与习惯、案例同级。`/facts` 默认显示总列表（含归档），可在知识库侧栏按普通标签筛选。依赖已迁移的 RINTO-97 后端（`GET /api/v1/facts`）。
- **属性与标签**：在「设置 → 属性管理」(`/settings/properties`) 新建多选属性，允许暂不添加可选值。名称和可选值原样提交，由服务端按目标 PostgreSQL 的规则转换为小写保存，页面只读位置用 CSS 显示大写。可改名、追加或调整顺序，已保存项不能删除。需求的「管理」和独立文档的「文档信息」可逐项编辑标签；每次勾选和取消立即保存，关闭不会撤销。未确认的写入先核对再重试。知识库标签保持只读。属性选项的 ID 就是绑定和筛选使用的标签 ID。
- **验证**：`pnpm build` 后运行 `node scripts/check-properties.mjs`（Chromium + 纯本地 HTTP 夹具，`RINTO268_SCREENSHOTS` 可指向截图目录）。真联调按 `deploy/dev/README.md` 核对一次性后端项目、实例、SHA 和代次。仅在新建隔离库中，核实实际 `datctype` 为 `en_US.utf8` 后，给测试进程设置 `RINTO268_CTYPE=en_US.utf8`、`RINTO268_ISOLATED_DB=yes`、`API_PROXY_TARGET=http://127.0.0.1:<本次映射端口>`、沙箱 Web 令牌 `RINTO268_ACTOR` 与切换前预置、原仅授权 `document-list_labels`、`document-bind_label`、`document-unbind_label` 的 `RINTO268_MCP`、仅授权 `document-show` 的另一个 `RINTO297_SHOW`（不得给关系样本加读权），以及分别仅授权 `property-write`、`property-list`、`label-list` 的三个沙箱令牌 `RINTO268_WRITE`、`RINTO268_PROPERTY_READ`、`RINTO268_LABEL_READ`。执行 `node scripts/check-properties-live.mjs`。脚本会写入测试属性、文档、需求和绑定；完成后销毁专用实例与卷，不使用共享或生产凭据。
- **MCP 凭据**：在设置 → MCP Token（`/settings/mcp-tokens`）按公开 ID 核对。普通编辑只改操作的格，部分格关闭后保存前反拨恢复原范围。保存为全或空后不能用本页重建部分。旧文档标签查询与已退役的 `tool:reference-resolve` 分别只留失效历史（前者适用详情随读带直接标签，后者不授予 `tool:link-convert` 链接转换）。旧协议首次使用握手未协商的能力族须重新初始化；已协商族在同一有效会话的下一次请求按新授权鉴权。
- **明确补全才扩权**：单枚或完整可管理清单（含筛选外 Agent，不含个人）按每枚已经占有的格补齐，含过去有意未授项，无整批撤销。管理接口需匹配 r8.2；后端未证明旧写已隔离、限制名单已核实时不得开放。仅当前枚确定未写的专用拒绝可继续；404、超时或回读不符表示结果未确认，停止后续，刷新并重新核对，不自动重试或回滚。
- **验证**：`pnpm build && node scripts/check-mcp-tokens.mjs` 默认本地夹具、Chromium；可设 `CHROME_PATH`、`SCREENSHOT_DIR`。真实模式与 `node scripts/check-planning-grants.mjs` 分别使用全新一次性隔离库（清单为空，已建 human 和启用的合成 Multica Agent，按后端手册先排空并隔离旧写、核实限制、确认 isolated 模式）。仅在受信测试进程设置 `MCP_TEST_ISOLATED=yes`、`MCP_TEST_BACKEND=http://127.0.0.1:<实际映射端口>` 和该代次 `MCP_TEST_WEB_BEARER`。脚本会签发、改权和撤销，测试后销毁各自专用实例和卷。不输出凭据或留存网络录制。`check-mcp-tokens` 可另设同库同代次另一回环节点 `MCP_TEST_NODE_A`（同样格式），由 A 验 2025-11-25 两组握手及 2026-07-28 无会话对照，网页经 B 改权；未设则不测旧会话。重启失效与退役旧凭据须另验。
- **参与者**：人 / AI persona，以及四个系统角色槽位（标题 / 拆解 / 估算 / 批注）
- **文档**：顶层资源，独立文档库与需求关联文档分离；支持 Markdown 导入、软归档、修订列表。Web 审阅只支持在当前文档上预览并确认选发。跨文档原子批量选发当前仅暴露 REST `POST /api/v1/commits`（`action=preview` 后 `action=publish`），没有 Web 或 MCP 批量选发入口。
- **批注与话题**：阅读器高亮、划选建批注、确认 / 取消确认、人类与 AI 回复；
  话题走 WebSocket，支持流式、附件、@资源引用
- **提案 / 争用 / 提交**：正文段落标记待提交改动与争用，可对比、裁决、
  带提案引用开裁决话题，并按 block 选择改动与本次确认的批注后创建新修订
- **拆解 / 落库**：正式文档拆成任务文档（WebSocket 看进度），任务文档采纳后落库
- **排期与复盘**：`/planning` 提供全量 Backlog、四周容量装箱、溢出 / 阻塞 / 未估时区、
  计划 vs 实际甘特和难度校准；**计划落点完全读取 `/schedule`，不在前端推算**
- **日历**：`/calendar` 按月查看产能，支持全天与部分请假
- **看板**：首页提供需求工作台与状态视图；无项目概念或项目页。
- **飞书通知**：在「通知 → 输出目标 → 飞书 Bot」（`/notifications?tab=targets#feishu-notify`）扫码开通、绑定收件人、验证并设置默认 bot。需配置飞书通知中继，见下文。
- **多语言与主题**：zh-CN / en-US，14 套主题 + 文档字体字号与代码 / 图表副主题

尚未接入的能力见 [docs/10-gaps.md](docs/10-gaps.md)。

## 前端运行时配置

同一镜像可以用于多个环境。网页启动先从同源读取 `/config.json`（不缓存），校验失败则提示刷新，不启动业务请求，也不回退到旧 JS 或本地存储。REST 固定用 `/api/v1`，Phoenix 固定用 `/socket`；域名和代理上游都不是网页配置。

下面是 **Compose 的 web 服务片段**（同一网络内需要 `api:4000`）：

```yaml
services:
  web:
    image: ${PMO_FRONTEND_IMAGE:?use a verified image digest}
    ports: ["127.0.0.1:8080:80"]
    env_file: ./frontend.env
    healthcheck:
      test: ["CMD-SHELL", "wget -q -O /dev/null http://127.0.0.1/config.json"]
```

也可使用 `environment:` 设置相同变量。只使用**前端专用** env；入口脚本只读取以下字段，原子写入静态 JSON 后才启动 Nginx，不连接 R-Nacos：

| 前端变量 | 说明 | 缺省 |
|---|---|---|
| `RESOURCE_LINK_ALLOWED_HOSTS` | 例如 `docs.example.org,localhost`；逗号分隔，hostname 精确匹配，忽略大小写和末尾的点；不接受协议、端口、路径、通配符 | 不识别任何外部域名；相对链接和 `rinto://` 不受影响 |
| `API_TOKEN` | **仅限原本已提供给受信浏览器的共享令牌**，沿用 REST Bearer / WS token；不读取后端 `RINTO_TOKEN` 或任何替代值 | 不带凭据；需要鉴权的端点会拒绝 |

**迁移旧镜像时**，先核对原入口（包括 `/config.json`）只对同一批受信访问者开放，且 API/WS 已走同源。只从已核对的**旧浏览器配置**转交域名和现有浏览器令牌，不要把后端 env 给 web。删除 `runtime-config.js` 只读挂载及其路径变量，健康检查改为请求 `/config.json`；不要挂载 JSON。保留旧镜像、旧 JS 与模板以便配套回退。若旧站依赖跨源地址或无法保证相同的入口访问控制，停止切换；不要把私密凭据放进 JSON 或放宽代理权限。

修改 `frontend.env` 后用 `docker compose up -d --no-deps --force-recreate web` 重建容器，再刷新网页；只 `restart` 不会重新注入 env，不需要重建镜像。非法配置会导致启动失败。勿打印完整 JSON、env 或 Compose 渲染结果。构建物不含部署配置；旧 checkout 若有生成的 `public/runtime-config.js`，在本地构建前先移出 `public/`。

本地 `pnpm dev` / `pnpm preview` 由 Vite 提供同一份白名单 JSON；开发代理用 `API_PROXY_TARGET`（默认 `http://localhost:4000`），Tidewave 来源用 `TIDEWAVE_ALLOWED_ORIGINS`。二者都不进入网页配置。使用隔离令牌，不开放开发服务器。

镜像隔离复验：安装前端依赖并准备本地前后端 release 镜像、项目 smoke 使用的 pgvector 镜像和 Playwright Chromium，运行 `node scripts/check-image-config.mjs <前端镜像> <后端镜像>`（可设 `CHROME_PATH`）。脚本新建临时库、凭据和回环端口，同一浏览器切换 A/B 域名后核对文档引用、REST/WS、缓存和失败状态，结束时移除专用栈和卷。不传部署 env。

## 草稿本网页设计稿（RINTO-113）

在草稿本目录的「原型」点 `+`（已选稿时从 `+⌄` 选择「新建原型」或向该稿追加文件），选择单 HTML、多个文件或整个成品目录，确认相对入口路径后保存。选择目录会把**目录内的文件作为一个包**提交，不包含所选根目录名；ZIP 需先解压。可指定目标子目录、分批追加文件，不能覆盖同路径文件。若先交了资源，后追加指定的 HTML 入口，条目会从待补入口变为可预览。上限为每稿 200 文件、共 5 MiB、每文件 2 MiB；归档后只读。

提交或点选条目即进入 `/worksets/:worksetId/prototypes/:prototypeId`，右侧运行作品自己的页面、脚本和相对导航。当前可预览稿行尾的「刷新预览」重新申请短时授权并回到入口，稿内临时状态可能丢失。目录收起时先展开；重选、收折或调整窗口不刷新。切稿或通过「概览」或路径册名返回本册会销毁 iframe。书签只保存 PMO 条目地址，不分享或记录临时预览地址。这个入口与旧 Markdown 画本独立，不使用 `SKETCHBOOK_PREVIEW_ORIGIN`。

后端契约：[RINTO-112 `8a8062e` 说明](https://gitea.kenton.wang/Rinto/pmo_backend/src/commit/8a8062e0dfec01397b216c5a989a9bb7f2ecc6b5/deploy/workset-prototypes.md)。需运行迁移并配置独立预览来源与匹配的前端来源；若环境限制 `frame-src`，只放行该预览来源，不放宽主站脚本策略。无隔离服务时不回退到同源或 `srcdoc`。

真实浏览器复验（仅一次性本地后端）：先 `pnpm build`，设置 `PROTOTYPE_SANDBOX=1`、`API_PROXY_TARGET=http://localhost:<后端端口>`、沙箱浏览器 `API_TOKEN`、`FRAME_PORT`（默认 5173，与后端允许嵌入的 `http://localhost:<端口>` 一致）。预览监听地址使用 `http://127.0.0.1:<预览端口>`。运行 `node scripts/check-workset-prototypes-live.mjs`；可选 `WORKSET_SCREENSHOTS` 指向已有截图目录，`CHROME_PATH` 指定 Chromium。脚本使用真实应用与 API 创建临时草稿本，使用后销毁测试库。

## 知识库 v4.2 联调（RINTO-106）

知识库列表和详情只读 `GET /api/v1/knowledge-library`，Habit 和 Fact 共享普通标签、是否已确认和是否归档筛选。两页默认不筛选。链接可用 `confirmed`、`archived` 指定 `true` 或 `false`，用 `label_ids=A,B` 配合 `label_match=any|all` 筛选多个标签（默认 ANY）；旧链接的 `label_id=A` 仍按单标签筛选。Fact 有当前修订和待审更正时仍归入已确认。确认按钮只提交当前展示的代次或候选和预期当前修订。Web 不再提供知识归档或标签写入；常规管理使用原生 MCP。

`/habits/:id`、`/facts?fact=…&evidence=…` 按资源 ID 读取。旧项目级 Fact 列表、检索及项目书签不再支持，不转换为标签或全库查询。Web 不再调用旧知识 REST。

C 批用 `node scripts/check-knowledge-revisions.mjs` 验证生效/管理/确版拆分、双差异、冲突重读、旧卡、确版讨论、四源分页与 414。它以真实浏览器运行应用，但 HTTP 是冻结协议的合成件，不构成双仓联验。`scripts/check-knowledge-confirmation.mjs` 保留为 A+B 旧接口/视觉基线回归；其默认进入待审等断言不适用于 C。

真实四源联验先在**一次性本机隔离**的 A+B+C 后端写入合成夹具（用独立关键词，各来源一项），再用 `RINTO35_QA_ISOLATED=yes RINTO35_QA_ORIGIN=http://127.0.0.1:<端口> RINTO35_QA_TERM=<夹具关键词> RINTO35_QA_ACTOR=<合成令牌> node scripts/check-knowledge-paired.mjs`。脚本只把浏览器 HTTP 转发到这台回环 API，业务搜索请求固定 `limit=1`，用真实游标、实际计数和确版入口，禁止业务写入。414 实际逐跳、候选变更/并发、记录配版和回执裁剪由后端隔离验证补证。可用 `CHROME_PATH` 指定 Chromium。

## 聊天图片隔离联调（RINTO-151）

- `node scripts/check-chat-images.mjs`：真实浏览器，PMO 和对象存储均为替身。只验证前端行为。
- `python3 scripts/check-chat-images-isolated.py ../pmo_backend`：在受信 Docker 宿主上，使用实现修订 5 的后端 checkout，创建临时 PostgreSQL 和私有 RustFS，迁移空库，用 Chromium 实际选图、直传、发送和重载预览。需安装项目依赖、后端开发依赖、Python `boto3`、Docker，以及 Playwright Chromium（或设置 `CHROME_PATH`）。脚本生成独立凭据，结束时删除容器和沙箱日志，不需要已有 PMO 或 Multica token。
- 隔离后端的 **Multica 是替身**，分别模拟接纳、拒绝、已保存但响应丢失。测试在转发边界检查图片已能下载；暂存内容无效或数据库拒绝绑定时，上游不能收到消息。另检查未发送图片过期回收、旧 PUT 无法覆写正式图片、裸 UUID 历史图片可读，以及失败/不明确时不会为附件自动重发。

## 飞书通知联调

RINTO-25 按 R2.2 §3、§4、§8（固定修订 `01a225f3-e0c4-7eb6-a911-b5a78a4f9a89`），接入后端 [PR #8](https://gitea.kenton.wang/Rinto/pmo_backend/pulls/8) 的 `bd6ecf6e161fc8e980ecfde987f1f5d00ebf6127`。

- 使用隔离数据库并执行迁移。在后端设置 `RINTO_NOTIFY_ENABLED=true`、`RINTO_NOTIFY_KEY_FILE`（服务端可读的受限密钥文件）、`RINTO_NOTIFY_LINK_ORIGINS`（此次验收链接的 HTTPS origin）。仅可信内网可访问通知接口。备用单聊绑定按后端 `deploy/notify-relay.md` 安装监听器并配置飞书权限；缺少监听能力时页面提示但不发口令。
- 本机联调可用 `API_TOKEN=<隔离实例的 PMO actor token> API_PROXY_TARGET=<后端地址> pnpm dev --host 127.0.0.1`。共享联调使用静态构建与受控 API 代理，不开放开发服务器或 Tidewave。不要把飞书应用密钥或中继密钥放入任何前端配置。
- 页面使用 `/api/v1/notify` 管理接口，按 bot 状态显示测试进度、诊断码和测试回执 ID。内网复验可凭 ID 查 `GET /notify/{id}`，前端不代理中继报送或回执路由。扫码会话 ID 存在当前标签的会话存储，刷新后重新打开添加弹窗可继续；主动关闭弹窗会清除待恢复的 ID 并停止前端轮询，下次打开显示新建表单。绑定口令只在签发它的页面临时显示，刷新不会恢复该口令。
- 离线浏览器复验：`pnpm build && node scripts/check-feishu-notify.mjs`（可设 `CHROME_PATH`、`SCREENSHOT_DIR`）。实机需由本人扫码，确认手机收到「PMO 飞书通知测试」后再设为默认。测试私信用于核对收件人，不含原文链接；应另通过内网调用提交带许可链接的业务通知，并在手机验证跳转。

## 发布

生产容器从本仓根目录执行 `docker build -f infra/release/Dockerfile -t pmo-frontend:trial .`。镜像内是 Vite 静态产物和 Nginx，不运行开发服务器；`/api/` 和 `/socket` 代理至 Compose 服务 `api:4000`。`/r/:type/:id` 加载 SPA，浏览器用现有 API 客户端向后端请求 `target_path`。成功后用目标页替换当前历史记录；失败留在入口页，不读取资源。公网入口不得把 `/r/` 代理至 Phoenix，也不要代注入 Bearer 或将 token 写入 URL。按后端 `deploy/stable-references.md` 配置 `RINTO_FRONTEND_ORIGIN`。部署参数在容器启动时生效，见上面的 Compose 片段。

稳定入口的浏览器复验：`node scripts/check-document-reader.mjs` 使用隔离 HTTP 样例；`node scripts/check-stable-reference-live.mjs` 使用真实后端。在**一次性空库**与本地回环 API 上运行后者：先 `pnpm build`，设置 `REFERENCE_SANDBOX=1`、`API_PROXY_TARGET=http://127.0.0.1:<后端端口>`、沙箱 `API_TOKEN`、未占用的 `REFERENCE_PORT` 及本地 TLS 文件 `REFERENCE_KEY` / `REFERENCE_CERT`。后端 `RINTO_FRONTEND_ORIGIN` 须为 `https://127.0.0.1:<REFERENCE_PORT>`。脚本创建全部六类合成对象并经 MCP `link-convert` 产出稳定地址，从另一站点的普通链接逐一打开，检查 `no-store` 无重定向落点、刷新和后退，再验 401 及删除块后的 404（并确认删块后 `link-convert` 仍可纯格式转换），结束时撤销临时沙箱 MCP Token。不会连接 Multica 或改写已有 issue。

Gitea Actions 无需发布开关。推送到 `main`（含合并 PR）会在测试和构建通过后更新 `latest`，请在合并前确认。推送匹配 `VERSION` 的 Git tag `vX.Y.Z` 会在测试和构建通过后发布同名版本镜像，不更新 `latest`。普通分支、PR、引用删除和不匹配的发版 tag 均不发布。**bump 版本要同时改 `VERSION` 和 `package.json`**。将正式版本日志中的 `Deploy image: …@sha256:…` 和后端镜像引用成对交给管理员现有的 Compose 管理流程。Actions 不连目标机；更新 `latest` 不部署，也不影响已运行的容器。

发布任务在 `builder-x86_64`（统一 Builder 镜像）验证、测试和编译；`image_builder-x86_64` 接收编译产物，打包并直接推送镜像，不编译或部署。前后端共用的 `infra/release/compose.yaml`、Actions 配置项、隔离复验和切换／回退步骤见后端仓库的 [Compose 操作说明](https://gitea.kenton.wang/Rinto/pmo_backend/src/branch/main/infra/release/README.md)。
