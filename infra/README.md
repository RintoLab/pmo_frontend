# PMO 前端基础设施

## 部件与依赖

前端提供一个 [Sandbox Web 部件](sandbox/compose.yaml)。它用 Node 运行 [`web.mjs`](sandbox/web.mjs)，在容器端口 `8080` 提供静态制品、SPA 回退、动态 `/config.json`、`/healthz` 探活、API 和 WebSocket 代理，以及可选的 S3 预签名对象转发。

构建 `dist` 不依赖令牌、API 或 MinIO。运行时，业务请求需要后端 API；启用 S3 转发时，需连接后端签名所用的同一套存储和桶。后端部件见 `pmo_backend/infra/README.md`。

## 使用场景

- **[日常开发](dev/README.md)**：在 Worktree 中直接运行 Vite，支持源码热更新，不使用静态 Web 容器。
- **[Sandbox Web](#sandbox-web)**：用容器构建并运行静态制品。下文的代理和配置注入方式仅用于该部件。
- **[正式发布](release/README.md)**：生产构建、Nginx 模板与发布流程独立于开发和 Sandbox。

## Sandbox Web

以下命令均在 `pmo_frontend` 根目录执行。联用后端参考部件时，前后端使用同一个 Compose 项目名（如 `-p "${PMO_SANDBOX_PROJECT:-pmo-sandbox}"`），分别启动且不传 `--remove-orphans`，在默认网络中按服务名互通。不要跨仓直接合并 `-f` 文件，Compose 会按首个文件的目录解析相对路径。

### 1. 构建镜像与前端制品

[`Dockerfile`](sandbox/Dockerfile) 已开放 `/home/dev` 遍历权限，并将 Corepack、npm 缓存、pnpm store 及 XDG 配置/缓存/数据/状态目录统一重定向至 `/tmp` 下的 `1777` 目录（默认运行用户 `10001:10001`）。挂载宿主机目录构建时建议传 `--user "$(id -u):$(id -g)"` 保持属主一致；若用默认 `10001` 构建，须确保宿主机 `node_modules` 与 `dist` 对 UID `10001` 可写。运行时仅挂载 `/app` 与 `/app/dist`（启动仅校验 `dist/index.html` 存在），无需挂载 `node_modules`。

```sh
worktree="${PMO_FRONTEND_WORKTREE:-$PWD}"
modules="${PMO_FRONTEND_NODE_MODULES:-$worktree/node_modules}"
dist="${PMO_FRONTEND_DIST:-$worktree/dist}"
mkdir -p "$modules" "$dist"
docker build --platform linux/amd64 -t "${PMO_FRONTEND_IMAGE:-pmo-frontend-sandbox:local}" infra/sandbox
docker run --rm --user "$(id -u):$(id -g)" \
  --mount "type=bind,src=$worktree,dst=/app" \
  --mount "type=bind,src=$modules,dst=/app/node_modules" \
  --mount "type=bind,src=$dist,dst=/app/dist" \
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
# 含令牌的配置请放在仓库外，设置 PMO_FRONTEND_ENV_FILE 指向其绝对路径。
# 默认的 infra/sandbox/frontend.env 未被 Git 忽略。
docker compose -p "${PMO_SANDBOX_PROJECT:-pmo-sandbox}" -f infra/sandbox/compose.yaml up -d web
```

## 可选最小业务连通性检查

- **探活**：`GET http://127.0.0.1:8080/healthz`（或同网络内 `GET http://web:8080/healthz`）返回 `204`。
- **页面、配置与 API**：按 `WEB_ORIGIN` 请求 `GET /`、`GET /config.json` 返回 `200`；后端已初始化且 `API_TOKEN` 配对 `RINTO_TOKEN` 时，带 `Authorization: Bearer <API_TOKEN>` 请求 `GET /api/v1/actors/me` 返回 `200`。
