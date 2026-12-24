# PMO 前端基础设施组件（Sandbox）

本目录提供开发、测试、QA、联调与临时验收（统一按 Sandbox 处理）的前端 Web 参考部件。正式生产构建、Nginx 模板与发布流程见 [`release/`](release/README.md)，Sandbox 不依赖 `infra/release/`。

## 组成与依赖

- **部件职责**：[`infra/sandbox/`](sandbox/compose.yaml) 基于 Node 24.10.0 运行 [`web.mjs`](sandbox/web.mjs)（监听 `8080`），提供静态制品与 SPA 回退、内存动态 `/config.json`、`/healthz` 探活、`/api/v1/` 与 `/socket/websocket` 代理，以及可选 S3 预签名对象转发（非 Vite dev/preview server）。
- **四部件依赖**：构建 `dist` 不依赖令牌、API 或 MinIO；运行时默认连接同网络的 `http://api:4000` 与同一套 `http://minio:9000` 及业务桶（PostgreSQL、MinIO、Sandbox API 见 `pmo_backend/infra/README.md`）。
- **同网互通**：前后端参考 `compose.yaml` 均使用默认网络。分别启动时统一指定 `-p "${PMO_SANDBOX_PROJECT:-pmo-sandbox}"`（勿传 `--remove-orphans`）或合并 `-f`，即可在 `pmo-sandbox_default` 网络按服务名互通。

## 构建与启动

以下命令均在 `pmo_frontend` 根目录执行。

### 1. 构建镜像与前端制品

[`Dockerfile`](sandbox/Dockerfile) 已开放 `/home/dev` 遍历权限，并将 Corepack、npm 缓存、pnpm store 及 XDG 配置/缓存/数据/状态目录统一重定向至 `/tmp` 下的 `1777` 目录（默认运行用户 `10001:10001`）。挂载宿主机目录构建时建议传 `--user "$(id -u):$(id -g)"` 保持属主一致；若用默认 `10001` 构建，须确保宿主机 `node_modules` 与 `dist` 对 UID `10001` 可写。运行时仅挂载 `/app` 与 `/app/dist`（启动仅校验 `dist/index.html` 存在），无需挂载 `node_modules`。

```sh
docker build --platform linux/amd64 -t "${PMO_FRONTEND_IMAGE:-pmo-frontend-sandbox:local}" infra/sandbox
docker run --rm --user "$(id -u):$(id -g)" \
  --mount "type=bind,src=${PMO_FRONTEND_WORKTREE:-$PWD},dst=/app" \
  --mount "type=bind,src=${PMO_FRONTEND_NODE_MODULES:-$PWD/node_modules},dst=/app/node_modules" \
  --mount "type=bind,src=${PMO_FRONTEND_DIST:-$PWD/dist},dst=/app/dist" \
  "${PMO_FRONTEND_IMAGE:-pmo-frontend-sandbox:local}" sh -ec '
    corepack pnpm@11.18.0 install --frozen-lockfile
    corepack pnpm@11.18.0 run build
  '
```

### 2. 环境变量与配置注入

参考 [`compose.yaml`](sandbox/compose.yaml) 默认通过可选 `env_file`（`PMO_FRONTEND_ENV_FILE`，默认 `infra/sandbox/frontend.env`，不存在时跳过；含 `#` 的值须加引号）将配置注入容器 `process.env`，样例见 [`frontend.env.example`](sandbox/frontend.env.example)。如需单变量覆盖，可使用 `docker compose run -e KEY=VALUE`、`compose.override.yaml`，或在挂载 `/run/pmo/frontend.env`（`web.mjs` 按 `util.parseEnv` 读取作为基线）时配合显式非空容器环境变量覆盖。

| 变量 | 归属 | 约束与跨仓配对 |
| --- | --- | --- |
| `WEB_ORIGIN` | `web.mjs`（必填） | `http(s)://` origin（允许端口，无路径/尾斜线，如 `http://localhost:8080`），须匹配请求 `Host`。**注意**：后端 `RINTO_FRONTEND_ORIGIN`（`config/runtime.exs` -> `RintoPMO.References.Web.parse_origin/1`）在 `:dev` 下只要非空即强制 `https://`；仅当 `WEB_ORIGIN` 为 `https://` 时同步设置 `RINTO_FRONTEND_ORIGIN`，本地 `http://` 联调时后端必须留空 `RINTO_FRONTEND_ORIGIN`。 |
| `S3_ORIGIN` | `web.mjs`（可选） | 浏览器对象存储 `http(s)://` origin（允许端口，可与 `WEB_ORIGIN` 同机不同端口但不可同 `Host`，配对 `RINTO_S3_DOWNLOAD_ENDPOINT`）；留空则关闭 S3 转发。 |
| `S3_BUCKET` | `web.mjs`（启用 `S3_ORIGIN` 必填） | 合法桶名，配对后端 `RINTO_S3_BUCKET`。 |
| `API_UPSTREAM` / `S3_UPSTREAM` | `web.mjs`（可选） | 默认 `http://api:4000`、`http://minio:9000`，按请求动态解析 DNS。 |
| `TRUSTED_PROXY_IPS` | `web.mjs`（可选） | 逗号分隔直连对端 IP 白名单；留空默认放行所有对端（`/healthz` 始终放行）。 |
| `API_TOKEN` | `/config.json`（可选） | [`src/runtime-config.mjs`](../src/runtime-config.mjs) 校验非空白可见 ASCII（`0x21`–`0x7E`）；访问受保护 API/WS 时须配对 `RINTO_TOKEN`。 |
| `RESOURCE_LINK_ALLOWED_HOSTS` | `/config.json`（可选） | `runtime-config.mjs` 校验逗号分隔合法主机名、IPv4 或 `[IPv6]`（禁通配符、协议或路径）。 |
| `SKETCHBOOK_PREVIEW_ORIGIN` | `/config.json`（可选） | 与 `WEB_ORIGIN`、`S3_ORIGIN` 不同源的 `http(s)://` origin（允许端口；前端仅在隔离域名 HTTPS 或 `http://localhost` / `127.0.0.1` / `[::1]` 启用预览）。 |

### 3. 启动 Web 服务

Compose 可选变量（含默认值）：`PMO_FRONTEND_IMAGE`（`pmo-frontend-sandbox:local`）、`PMO_FRONTEND_PORT`（`127.0.0.1:8080`）、`PMO_FRONTEND_WORKTREE`（`../..`）、`PMO_FRONTEND_DIST`（`${PMO_FRONTEND_WORKTREE:-../..}/dist`，自动跟随工作树路径）、`PMO_FRONTEND_ENV_FILE`（`./frontend.env`）、`PMO_FRONTEND_USER`（`10001:10001`）。

```sh
# 先按 frontend.env.example 准备 infra/sandbox/frontend.env（或设置 PMO_FRONTEND_ENV_FILE）
docker compose -p "${PMO_SANDBOX_PROJECT:-pmo-sandbox}" -f infra/sandbox/compose.yaml up -d web
```

## 可选最小业务连通性检查

- **探活**：`GET http://127.0.0.1:8080/healthz`（或同网络内 `GET http://web:8080/healthz`）返回 `204`。
- **页面、配置与 API**：按 `WEB_ORIGIN` 请求 `GET /`、`GET /config.json` 返回 `200`；后端已初始化且 `API_TOKEN` 配对 `RINTO_TOKEN` 时，带 `Authorization: Bearer <API_TOKEN>` 请求 `GET /api/v1/actors/me` 返回 `200`。
