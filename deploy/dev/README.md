# RINTO-32：隔离的前后端联调

这是受信 Docker 宿主的试点，不替换 `pnpm dev` 或生产发布。使用本任务自己的后端 pgvector 库，不接共享 PMO 库。前端只在宿主回环发布预览，不加入 `preview-ingress`；不要把此 Vite 开发服务挂到公网。预览只转发 `/api` 和 `/socket`，不用 Vite Tidewave 插件，`/tidewave` 返回 404。

## 选择组合并启动

前置：Docker Compose、Git、Node 24+、可拉取 Dockerfile 的基础镜像。按 [后端开发环境指南（pmo_backend PR #11）](https://gitea.kenton.wang/Rinto/pmo_backend/pulls/11) 启动所选后端。后端用同一 Compose 项目的 `docker compose port api 4000` 发现实际回环端口、校验实例身份并原子发布任务绑定。前端不创建后端、数据库或绑定。记录格式：

```text
{ roles: { <角色>: { instance_id, sha, container_id, host, port,
                      api_proxy_target, pairing_network, … } } }
```

绑定路径使用绝对路径，文件权限 0600，不含 token。前端启动端重新读取所选角色并校验当前 Docker 容器、健康状态、唯一回环映射和网络别名。缺绑定或校验失败不会启动，更不会回退 main。选不同的 `pmo-fe-*` 项目名；每个项目的 up/rebind/down 由同一操作者串行执行。

```sh
export RINTO_DEV_BINDINGS=/absolute/task-private/bindings.json

# 每条命令中的角色需要由这次后端启动端绑定到实际实例。
node scripts/dev-pair.mjs up pmo-main    pmo-fe-front-only   my-frontend-feature
node scripts/dev-pair.mjs up pmo-feature pmo-fe-backend-only origin/main
node scripts/dev-pair.mjs up pmo-feature pmo-fe-both          my-frontend-feature
```

`FRONTEND_REF` 是本仓的 Git ref 或 SHA；镜像从该提交快照构建，不带未提交文件、项目级 Pi 配置或 dotenv。需要试新的前端代码时先提交到任务分支再运行 up。不要求 main 含本试点模板：从含模板的 checkout 运行命令，选择 `origin/main` 即可。完成时输出所选前端 SHA 和实际预览地址。Vite 只得到 `API_PROXY_TARGET=http://api-<instance>:4000`，不会收到后端的宿主端口或 token。用一次性 sandbox token 做认证探测，不通过 `VITE_*`、运行时 JS 或镜像分发。

## 在任务 Pi 中查后端

在 Docker **宿主**使用已升级到 Tidewave **0.9.2** 的后端 checkout 运行官方 Mix 任务。命令的工作目录是后端仓根，不是前端目录，也不随选择的实例变化。按后端指南从该 checkout 安装 Hex/Rebar、获取锁定依赖并编译；不需要单独的 Mix 项目。不要使用生产 dotenv 或 Vite 的旧 Tidewave MCP 配置。

```sh
# 从受信任的 Pi 任务工作区执行。DB_* 只供 Mix 加载开发配置；proxy 不连接数据库。
export PMO_BACKEND_CHECKOUT=/absolute/path/to/upgraded/pmo_backend
pi mcp add -l tw_phoenix --cwd "$PMO_BACKEND_CHECKOUT" --env MIX_ENV=dev \
  --env DB_HOST=127.0.0.1 --env DB_USER=pilot --env DB_PASSWORD=build-only \
  -- mix tidewave.proxy --no-browser-tools
# 首次启动时审查并信任任务配置；已开的 Pi 执行 /reload。
pi mcp list --json
```

单实例且会话内不重建时，可以从已验证的绑定导出 `PMO_BACKEND_PORT`（示例使用 `jq`）：

```sh
binding=$(node scripts/dev-pair.mjs binding pmo-main) &&
  PMO_BACKEND_PORT=$(printf '%s\n' "$binding" | jq -er '.port') &&
  export PMO_BACKEND_PORT
```

`PMO_BACKEND_PORT` 不是 Tidewave 的内置变量。调用方读取该值，校验为 1–65535 的整数，显式作为 `port` 参数传给工具，并照常核实实例身份。它不是容器内的 `4000`，也不会更新已启动 Pi 的环境；需要在同一会话切换实例或重建时，不使用该快照。

对于多角色或可能重建的会话，启动任务 Pi 前保留 `RINTO_DEV_BINDINGS`。给 agent 提供含模板的 checkout 路径和目标角色，按以下规则调用（不需要让 agent 使用 Docker）：

1. 每次操作前运行 `node <checkout>/scripts/dev-pair.mjs binding <角色>`。失败则立即停止。不扫描端口、不使用上次端口、不回退到 main。
2. 调用 `tw_phoenix.project_eval`，显式传本次读取的整数 `port`，比较目标的 `System.fetch_env!("RINTO_INSTANCE_ID")`、`System.fetch_env!("RINTO_WORKTREE_SHA")`、`System.fetch_env!("HOSTNAME")` 是否分别等于记录的实例、SHA、容器 ID 前 12 位。任何不符或调用失败则停止。
3. 用同一个 proxy 的 `get_source_location` 定位源码，显式传已校验的端口。用 `project_eval` 读对应的函数时，在同一 eval 内先核对上述三个值再读取。若另起一个操作，重读绑定；不要把文件内容缓存到 MCP 配置。

绑定文件不是 ACL：原生 Mix proxy 可访问宿主的其他回环端口。不同租户或不互信的 agent 不能使用本试点。不要把 Docker socket、sandbox 业务 token 或共享库凭据交给只需读源码的 agent。

## 重建、撤销和清理

同一后端只换宿主映射时，由后端启动端先撤记录并暂停在途读取，重建、验证，再原子发布；Vite 的容器地址没变，不需要重建，Pi 下次调用重新取端口。若换后端实例/网络，停止旧联调，再以新绑定启动前端。清理时先撤目标绑定并停止相关 Pi 工具使用，然后停止引用它的前端：

```sh
node scripts/dev-pair.mjs down pmo-fe-front-only
```

最后由拥有后端的操作者清理其 Compose 和私有卷。前端 `down` 不需要仍有有效绑定，也不删除后端的外部 pairing 网或数据库。试点前端镜像不由 `down` 删除，可按输出 SHA 手动删除对应的 `pmo-dev-<项目>:<SHA>` 镜像。
