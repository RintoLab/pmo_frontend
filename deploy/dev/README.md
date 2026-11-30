# RINTO-32：用 Compose 隔离前后端联调

适用于受信 Docker 宿主。不替换 `pnpm dev` 或生产发布。预览只在宿主回环发布，不加入 `preview-ingress`。Vite 只代理 `/api` 和 `/socket`，不加载 Tidewave 插件，`/tidewave` 返回 404。

## 选择并启动

1. 按 [后端 PR #11](https://gitea.kenton.wang/Rinto/pmo_backend/pulls/11) 的 `deploy/dev/README.md`，从所选后端 worktree 用原生 Compose 启动带独立 pgvector 库的实例，等 `up --build --wait` 成功。记录后端 Compose 项目名、实例名和实际 Git SHA。不要借用共享 PMO 库或生产凭据。
2. 从含本模板的前端 checkout，把 `deploy/dev/frontend.env.example` 复制到任务目录，选择对应的后端项目和实例。如后端项目为 `pmo-be-task17-main`、实例为 `task17-main`，模板将加入 `pmo-be-task17-main_pairing` 并设置 `API_PROXY_TARGET=http://api-task17-main:4000`。Vite 不接收宿主端口或 sandbox token。
3. 选择全新的前端 Compose 项目名；下面两条使用相同的 `-p`、`-f`、`--env-file`。不要让旧 shell 里的同名 `PMO_DEV_*` / `COMPOSE_*` 覆盖任务配置。

```sh
# 从包含本模板的前端仓根执行；FE_ENV 指向已填写的前端实例 env。
docker compose -p pmo-fe-task17 -f compose.dev.yaml --env-file "$FE_ENV" up --build --wait
docker compose -p pmo-fe-task17 -f compose.dev.yaml --env-file "$FE_ENV" port web 5173
```

前端 feature × 后端 main、前端 main × 后端 feature、双 feature 都只换各自的 worktree 和实例 env。构建使用所选 checkout 的源码；需可复验的 SHA 时用干净 worktree。若前端选的是尚无本模板的 main，在前端实例 env 中额外设置以下两项，并仍从**包含模板**的 checkout 执行上面的命令：

```dotenv
PMO_DEV_FRONTEND_CONTEXT=/absolute/path/to/frontend-main-worktree
PMO_DEV_FRONTEND_DOCKERFILE=/absolute/path/to/template-checkout/deploy/dev/Dockerfile
```

Dockerfile 只复制应用所需文件；不会复制 Git、dotenv、Pi 配置或发布脚本。启动不需要 Python、绑定 JSON 或 issue 附件。用一次性 sandbox token 做业务鉴权测试时，只在测试请求里传 token，不写入前端 env 或交给仅查源码的 Pi。

## 从所选后端取 Pi 端口

**由有 Docker 权限的宿主操作者执行**，不是由源码 agent 执行。对同一选定后端沿用启动时完全相同的 Compose 项目、文件和实例 env。示例在 Bash 中运行（`BACKEND_COMPOSE`、`BE_ENV` 指向对应文件）：

```bash
be=(docker compose -p pmo-be-task17-main -f "$BACKEND_COMPOSE" --env-file "$BE_ENV")
container=$("${be[@]}" ps -q api) && [[ $container =~ ^[0-9a-f]{64}$ ]] &&
  [[ $(docker inspect --format '{{.State.Health.Status}}' "$container") == healthy ]] &&
  address=$("${be[@]}" port api 4000) && [[ $address =~ ^127\.0\.0\.1:([1-9][0-9]{0,4})$ ]] &&
  port=${BASH_REMATCH[1]} && (( port <= 65535 )) && printf '%s\n' "$port"
```

任何一步失败都停止；不要回退 main 或扫描端口。将查到的当前整数端口、所选实例和预期 SHA 交给任务 Pi；需要额外确认同一版本的两个运行实例时，同时提供 `docker inspect --format '{{.Config.Hostname}}' "$container"` 的结果。固定单实例且本会话内不重建时，可以在启动 Pi 的 shell `export PMO_BACKEND_PORT="$port"`。该值不是 Tidewave 内置默认值。切换目标或重建后，暂停旧调用、重查并明确告诉**同一个** Pi 会话新端口；外部 shell 的 `export` 不会改动正在运行的 Pi。

## 在任务 Pi 中查后端

在同一 Docker **宿主**使用已升级的后端 checkout（Tidewave 锁定 `0.9.2`）。按后端指南准备 Hex/Rebar 和锁定依赖；不要读生产 dotenv，不需要单独的 Mix 项目。在受信的任务工作区注册一次（不改全局配置）：

```sh
# DB_* 只供 Mix 加载开发配置；proxy 不连接数据库。
export PMO_BACKEND_CHECKOUT=/absolute/path/to/upgraded/pmo_backend
pi mcp add -l tw_phoenix --cwd "$PMO_BACKEND_CHECKOUT" --env MIX_ENV=dev \
  --env DB_HOST=127.0.0.1 --env DB_USER=pilot --env DB_PASSWORD=build-only \
  -- mix tidewave.proxy --no-browser-tools
# 首次启动时审查并信任任务配置；已开的 Pi 执行 /reload。
pi mcp list --json
```

每个工具调用都必须显式传 **整数** `port`。读取源码前，先用该端口调用 `tw_phoenix.project_eval`，核对 `RINTO_INSTANCE_ID` 和 `RINTO_WORKTREE_SHA`；若提供了当前容器标识，再核对 `HOSTNAME`。只有匹配后才调用 `get_source_location`；用 `project_eval` 读取函数时，在同一 eval 内先重核身份再读取。例如本次授权的端口为 `49172`，定位工具参数为 `{"reference":"RintoPMO.Embeddings.Worker.perform/1","port":49172}`。缺端口、查询失败或身份不符就停止，不用旧端口。原生 proxy 能转到其他宿主回环端口，不是多租户权限控制；不要给源码 agent Docker socket 或业务凭据。

## 重建和清理

后端重建只改宿主映射时，Vite 的 Docker 内网目标不变，不必重启；Pi 要按上述流程重取端口。更换后端项目或实例时，更新前端 env 后重建对应前端。停机先暂停相关工具调用，再停前端，以便后端拆除外部联调网。沿用原前端的 Compose 参数：

```sh
docker compose -p pmo-fe-task17 -f compose.dev.yaml --env-file "$FE_ENV" down
```

最后由后端操作者清理自己的 Compose 项目和私有卷。前端 `down` 不删除后端网络或数据库；不要清理共用入口或其他任务的卷。
