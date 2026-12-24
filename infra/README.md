# PMO 前端基础设施组件（Sandbox）

本目录提供开发、测试、QA、联调与临时验收（统一按 Sandbox 处理）使用的前端 Web 参考部件。正式镜像构建、Nginx 模板与发布流程位于 [`release/`](release/README.md)，Sandbox 部件不依赖 `infra/release/`。

## 组成与依赖

- **部件定位**：[`infra/sandbox/`](sandbox/compose.yaml) 基于 Node 24.10.0 运行 `infra/sandbox/web.mjs`（监听 `8080`），提供构建静态资源、动态 `/config.json`、同源 `/api/v1/` 与 `/socket/websocket` 代理及 S3 签名对象转发（非 Vite dev/preview server）。
- **四部件依赖**：
  - 构建 `dist` 不依赖令牌、API 或 MinIO。
  - 运行依赖同环境的后端 `api:4000` 与同一套 `minio:9000` 实例及业务桶（后端 API、PostgreSQL、MinIO 参考部件见 `pmo_backend/infra/README.md`）。
- **组合方式**：仓库中的 `compose.yaml` 仅为参考片段。自组单实例联调环境时，可直接将前端 Web、后端 API、PostgreSQL 与 MinIO 合并到同一份 Compose 的**同一实例网络**互通，无需拆分 `app_private` / `sandbox_ingress` 双网。

## 构建与启动

### 1. 构建镜像与前端制品

从前端仓根目录执行（`PMO_FRONTEND_WORKTREE`、`PMO_FRONTEND_NODE_MODULES`、`PMO_FRONTEND_DIST` 为宿主机绝对路径）：

```sh
docker build --platform linux/amd64 -t "$PMO_FRONTEND_IMAGE" infra/sandbox
docker run --rm --pull never \
  --mount "type=bind,src=$PMO_FRONTEND_WORKTREE,dst=/app" \
  --mount "type=bind,src=$PMO_FRONTEND_NODE_MODULES,dst=/app/node_modules" \
  --mount "type=bind,src=$PMO_FRONTEND_DIST,dst=/app/dist" \
  "$PMO_FRONTEND_IMAGE" sh -ec '
    corepack pnpm@11.18.0 install --frozen-lockfile
    corepack pnpm@11.18.0 run build
  '
```

`web.mjs` 启动时会扫描 `dist` 目录（不满足即以 `exit 1` 退出）：
- 必须存在 `dist/index.html`；
- 不得包含符号链接；
- 不得包含静态 `config.json` 或 `runtime-config.js`。

### 2. 运行配置与环境变量

1. **前端环境文件 `/run/pmo/frontend.env`**（由 `PMO_FRONTEND_ENV_FILE` 只读挂载，样例见 [`frontend.env.example`](sandbox/frontend.env.example)）：
   - 使用 Node `util.parseEnv` 解析（**含 `#` 的值必须加引号**，区别于后端三个参考 Compose 的 `env_file.format: raw`）。
   - `API_TOKEN`：**必填**，须与后端 `RINTO_TOKEN` 一致，且 `web.mjs` 拒绝空值或占位符（如 `<...>`、`${...}`、`change-me`、`replace-me`、`placeholder`）。
   - `RESOURCE_LINK_ALLOWED_HOSTS`：可选，逗号分隔的合法资源链接主机名。
   - `SKETCHBOOK_PREVIEW_ORIGIN`：可选，独立 HTTPS origin，不可与 `WEB_ORIGIN` 或 `S3_ORIGIN` 同源。

2. **容器环境变量**（直接传入容器环境，不从 `frontend.env` 读取；`web.mjs` 代码硬校验）：

| 环境变量 | 说明与跨仓配对条件 |
| --- | --- |
| `WEB_ORIGIN` | 规范小写 `https://` origin（无端口、无路径、无查询、无尾斜线），与后端 `RINTO_FRONTEND_ORIGIN` 一致；经代理转发须保留对应 `Host` 头。 |
| `S3_ORIGIN` | 与 `WEB_ORIGIN` **不同**的规范小写 `https://` origin（无端口、无路径），与后端 `RINTO_S3_DOWNLOAD_ENDPOINT` 一致（同时用于签发浏览器 PUT/GET）；转发须保留对应 `Host` 头。 |
| `S3_BUCKET` | 合法桶名（不含 `..` 且非 IP），与后端 `RINTO_S3_BUCKET` 一致。 |
| `TRUSTED_PROXY_IPS` | 逗号分隔的直连 `web:8080` 对端 IP（精确 IPv4/IPv6，不支持 CIDR 或转发头）；调用方对端 IP 不在列表中时，除回环 `GET /healthz` 外均返回 `403`。 |

3. **上游解析与挂载约束**：
   - `web.mjs` 启动时将 `api:4000` 与 `minio:9000` 各**唯一**解析为 1 个私网 IP（RFC1918 或 IPv6 ULA）并在进程内缓存；上游容器重建换 IP 后需重启 Web。
   - 运行时只读挂载 `PMO_FRONTEND_WORKTREE` → `/app`（保留 `web.mjs` 对 `../../src/runtime-config.mjs` 的相对引入）、`PMO_FRONTEND_DIST` → `/app/dist`、`PMO_FRONTEND_ENV_FILE` → `/run/pmo/frontend.env`，无需挂载 `node_modules`。

### 3. 启动参考部件

如直接运行参考 [`infra/sandbox/compose.yaml`](sandbox/compose.yaml)，除上述变量与挂载路径外，还需提供 `PMO_FRONTEND_IMAGE`、`ISSUE_UUID` 与 `SANDBOX_NETWORK`（自组单实例 Compose 可合入同一实例网络并省略双网配置）。在 `infra/sandbox/` 下执行：

```sh
docker compose -f compose.yaml up -d --no-build --no-deps web
```

## 可选最小业务连通性检查

- **容器内探活**：`GET http://127.0.0.1:8080/healthz` 返回 `204`。
- **经受信任对端访问**：携带 `WEB_ORIGIN` 对应 `Host`，`GET /`、`GET /config.json` 及携带 `Authorization: Bearer <API_TOKEN>` 的 `GET /api/v1/actors/me` 返回 `200`。
