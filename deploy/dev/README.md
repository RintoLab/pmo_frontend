# Compose 跨 worktree 联调与私有 Tidewave

仅在受信 Docker 宿主使用。联调容器用选中 checkout 的根目录 `vite.config.ts`，不需启动 AINotation 服务。页面及前端 Tidewave 共用**仅发布到宿主回环**的 Vite 端口。Tidewave 的 `project_eval` 能在该容器中执行代码：**不要**把此容器或 Tidewave 路径接入 `preview-ingress`、转发至业务预览域名或开放给不受信客户端。共享业务预览应提供构建后的静态资源和业务 API/WS，不路由到 Vite dev 或任一 Tidewave。前端 Vite 只把 `/api` 和 `/socket` 转给后端；`/tidewave/mcp` 是前端工具，不能用于查询 Phoenix。

## 选择并启动

1. 有跨仓依赖时，在任务上只选一次配对：提供方从约定后端 worktree 按 [后端联调指南](https://gitea.kenton.wang/Rinto/pmo_backend/src/branch/main/deploy/dev/README.md) 启动独立实例。提供方交付 Compose 项目名、实例 ID、实际 Git SHA、受信的私有连接方式、一条能区分目标的真实工具结果和清理负责人。若要对比多个 worktree，分别标记 `base` / `candidate`。不借用共享数据库或生产凭据。
2. 把 `deploy/dev/frontend.env.example` 复制到任务目录并填写提供方交接的项目和实例。例如 `pmo-be-task17-main` / `task17-main` 对应外部网络 `pmo-be-task17-main_pairing` 和 `API_PROXY_TARGET=http://api-task17-main:4000`。不把宿主端口或 sandbox token 写入 Vite 环境。
3. 选用未占用的前端 Compose 项目名。从模板 checkout 启动，后续命令始终使用相同的 `-p`、`-f` 和 `--env-file`。先确认 shell 没有同名 `PMO_DEV_*` / `COMPOSE_*` 覆盖文件。

```bash
# FE_ENV 指向已填写的实例 env。
fe=(docker compose -p pmo-fe-task17 -f compose.dev.yaml --env-file "$FE_ENV")
"${fe[@]}" up --build --wait
"${fe[@]}" port web 5173
container=$("${fe[@]}" ps -q web)
docker inspect --format '{{.Config.Hostname}}' "$container"
```

记录用于构建的实际 checkout SHA（需可复验时从干净 worktree 构建）并保留 Compose 项目和容器标识。容器不复制 Git、dotenv、Pi 配置或发布脚本。当前根配置在联调模式下拒绝缺失或不合法的后端目标，不回落到本地 4000。业务测试所需的一次性 sandbox token 仅用于测试请求，不交给源码工具。

配对可独立选择前后端 worktree。若前端旧 checkout 没有本模板，从**包含新模板**的 checkout 执行上面的命令，在实例 env 中另设：

```dotenv
PMO_DEV_FRONTEND_CONTEXT=/absolute/path/to/selected-frontend-worktree
PMO_DEV_FRONTEND_DOCKERFILE=/absolute/path/to/template-checkout/deploy/dev/Dockerfile
```

镜像加载旧 checkout **自己的** `vite.config.ts` 和锁文件；该 checkout 必须有根 Vite 配置。旧版本可能仍启用 AINotation、使用旧 Tidewave/TypeScript 组合，或放宽 Vite Host/CORS 限制；只能用于受信回环联调，不能把新版本的源码工具验收结论套用到旧版本。不为旧版本挂载另一份配置或悄悄换 ref。

## 在任务 Pi 中注册与验收

仓库 `.pi/mcp.json` 的 `localhost:5173`（前端）和后端仓的 `localhost:4000` 是**各自单仓默认值**，不是跨 worktree 的地址。只在受信的任务目录注册 `tw_frontend` / `tw_backend`，不改全局配置，不覆盖现有 API 文档 MCP，不提交实际端口或凭据。以下变量只取两位提供方明确交付的 URL；同宿主时前端 URL 使用 `compose port` 确认的回环地址及路径 `/tidewave/mcp?include_browser_tools=false`，后端使用交接的完整 URL。若无法访问该私有地址，向提供方报告，不猜端口、不回退 `main`。

```sh
pi mcp add -l tw_frontend --url "$FRONTEND_MCP_URL"
pi mcp add -l tw_backend --url "$BACKEND_MCP_URL"
# 已开的 Pi 执行 /reload；首次使用需审查并信任任务配置。
```

- 先用各自的 `project_eval` 核对身份。前端核对交接中的容器 hostname（例如执行 `return process.env.HOSTNAME`），与提供方记录的 worktree/SHA 对照；后端按其交接核对 `RINTO_INSTANCE_ID`、`RINTO_WORKTREE_SHA`，如有容器标识也应核对。身份不符立刻停止。
- 前端分别调用 `tw_frontend.get_source_location`、`tw_frontend.get_docs`，参数均为 `{"reference":"src/lib/annotations.ts:normalizeSelectionText"}`。应定位到该函数并读回「折叠选区空白，保留词间单空格」。后端查交接中目标独有的函数或实现。仅看到工具列表不算通过。
- Tidewave 0.8.1 的源码工具需要 TS 5 的编译器 API；`.pnpmfile.cjs` 将该 peer 改为插件专用的 `5.9.3`，项目仍使用 TS 7。复验时从干净 checkout 执行 `pnpm install --frozen-lockfile`（联调镜像和 CI 使用 pnpm 11.18.0），再作上述两次实际调用，无需手改 `node_modules`。
- Mix proxy 是需要每次调用显式选端口时的备选，不是上述 HTTP 注册的前置条件；用法见后端指南。

## 重建与清理

只操作已核实归属的实例。后端仅重映射宿主端口时，Vite 的内网代理目标不变；更换后端项目或实例时，更新实例 env 后重建前端。在任一实例重建前暂停工具调用，提供方重新交付地址及身份；用同名 `pi mcp add -l` 更新（作废则用 `pi mcp remove -l tw_frontend` / `tw_backend`），已开的 Pi 执行 `/reload`，重新核对身份及目标特有实现后再继续。

消费方验收并确认用毕后，撤销任务注册，通知提供方清理。前端提供方确认 `ps` 所示容器归属后，用原参数执行 `"${fe[@]}" down`，让后端提供方随后清理自己的实例和私有卷。前端 `down` 不删除后端网络或数据库；不要停其他工作区实例或清理共用预览入口。
