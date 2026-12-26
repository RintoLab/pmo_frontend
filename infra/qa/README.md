# PMO Web 全流程正向验证（QA Client）

本目录声明连接真实 PMO Sandbox 执行全栈浏览器正向验证（[`e2e/`](../../e2e/)）的标准一次性测试容器与报告预览方式。生产构建资源位于 `infra/release/`，QA 验证不依赖该目录。

## 1. 标准浏览器测试镜像

- **镜像仓库**：`gitea.kenton.wang/rinto/qa-playwright:latest`
- **当前已验证摘要**：`gitea.kenton.wang/rinto/qa-playwright@sha256:b2191b453dc4468724b7d4c06a43b0f6942c416b2b01a113d017b29ddb7cf448`
- **内置组件**：Ubuntu 24.04（`linux/amd64`）、Node.js `24.20.0`、`@playwright/test@1.62.1`、开源 Chromium 内核、`fonts-noto-cjk` 中文字体、`jq`、`zip/unzip`。镜像已配置 `/node_modules -> /opt/qa/node_modules`，无需在业务仓 `node_modules` 中安装 `@playwright/test` 即可离线直跑。

## 2. 被测 Sandbox 前置条件

1. 待验 PMO Sandbox（前端 Web + 后端 API + PostgreSQL + MinIO）已按 [`infra/README.md`](../README.md) 与 `pmo_backend/infra/README.md` 启动并对齐待验提交 SHA。
2. 后端已完成数据库迁移与人类操作者初始化（`mix ecto.setup && mix rinto.actors.setup_human` 或增量 `mix ecto.migrate`），且前端 `API_TOKEN` 与后端 `RINTO_TOKEN` 已配对（浏览器请求 `GET /config.json` 与 `GET /api/v1/actors/me` 返回 `200`）。
3. 一次性 QA 容器直接从外部访问 Sandbox 暴露的真实 Web 入口（`E2E_BASE_URL`，如 `https://<issue>-web.${SANDBOX_DOMAIN}`），无需合入 Sandbox 实例 `compose.yaml` 私网。

## 3. 运行常驻全流程正向考卷

在 `pmo_frontend` 目标提交工作树根目录执行。源码目录以**只读（`readonly`）**挂载到 `/work`，Trace 与 HTML 报告输出到宿主机独立临时目录 `QA_ARTIFACTS_DIR`，保证工作树零污染：

```sh
QA_IMAGE="${QA_IMAGE:-gitea.kenton.wang/rinto/qa-playwright@sha256:b2191b453dc4468724b7d4c06a43b0f6942c416b2b01a113d017b29ddb7cf448}"
QA_ARTIFACTS_DIR="${QA_ARTIFACTS_DIR:-$(mktemp -d)}"

docker run --rm \
  -e E2E_BASE_URL="${E2E_BASE_URL:?Set E2E_BASE_URL to the Sandbox Web origin, e.g. https://rinto-xx-web.sandbox.kenton.wang}" \
  --mount "type=bind,src=${PMO_FRONTEND_WORKTREE:-$PWD},dst=/work,readonly" \
  --mount "type=bind,src=${QA_ARTIFACTS_DIR},dst=/tmp/qa-artifacts" \
  "$QA_IMAGE" \
  playwright test -c e2e/playwright.config.ts
```

可选环境变量：

- `E2E_API_TOKEN`：默认无需填写（预检与前置种子会自动从 `${E2E_BASE_URL}/config.json` 读取 `apiToken`）；仅在特殊无内置令牌入口时显式传入。
- `E2E_IGNORE_HTTPS_ERRORS=1`：仅当内网临时入口使用自签名证书时开启，默认关闭。

运行产物（位于 `${QA_ARTIFACTS_DIR}`）：

- `${QA_ARTIFACTS_DIR}/playwright-report/`：完整静态 HTML 报告与内嵌交互 Trace。
- `${QA_ARTIFACTS_DIR}/test-results/`：逐条用例的 `trace.zip` 与失败现场截图。

## 4. 按需预览交互式 Trace 报告

全绿通过时将验收结论与必要截图写入本单 `Draft Book` 即可；当用例失败需要排障或人工抽查红点交互回放时，可按需用同一镜像只读挂载 `${QA_ARTIFACTS_DIR}/playwright-report` 启动静态报告服务（接入 Sandbox 内网路由时按环境规范标注归属标签 `rinto.issue`）：

```sh
docker run --rm \
  --mount "type=bind,src=${QA_ARTIFACTS_DIR}/playwright-report,dst=/report,readonly" \
  -p "${QA_REPORT_BIND:-127.0.0.1:9323}:9323" \
  "$QA_IMAGE" \
  playwright show-report /report --host 0.0.0.0 --port 9323
```

## 5. 目录结构与项目约定

```text
e2e/
├── playwright.config.ts   # 桌面视口 1440×900、zh-CN、全程录制 Trace、外部产物目录
├── global-setup.ts        # 入口连通性预热 + /config.json 与 /api/v1/actors/me 配对快检
├── fixtures/
│   └── base.ts            # 运行隔离前缀、场景感知异常观察器、进场即锁定的前置 Seed 辅助
├── pages/
│   └── workbench.ts       # 从根入口 / 出发的主导航语义辅助（禁中途直跳深层 URL）
├── specs/                 # 供人类 15 秒审阅的中文正向验收剧本（每条约 10 行）
└── journeys/              # 与 specs 一一对应、按中文 test.step 对齐的确定性脚本
```
