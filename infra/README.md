# PMO Sandbox：Web 参考部件

[`Dockerfile`](sandbox/Dockerfile) 固定 linux/amd64、非 root 的 Node 24.10.0 工具链；[`compose.yaml`](sandbox/compose.yaml) 是 Web 运行参考；[`frontend.env.example`](sandbox/frontend.env.example) 只供配置首建参考。**构建 Web 不需令牌、API 或 MinIO；运行仍依赖同实例 API 和 MinIO。** 这不是 Vite 开发/预览服务，也不是整套沙箱。资源分配和实例操作使用 Sandbox Skill；API、验库、授权与原库桶配对见 [后端 `infra/README.md`](https://gitea.kenton.wang/Rinto/pmo_backend/src/branch/main/infra/README.md) 的 API 一节，实际取用按配对提交核对。

正式镜像构建、Nginx 模板与发布脚本位于 [`release/`](release/README.md)；开发、测试、独立 QA 和 Sandbox 部件不得依赖 `infra/release/`。

## 准备制品

在获准的隔离准备网络中，仅放行必要的依赖下载，不接入口、不挂业务配置。用专属、干净且可写的同版工作树（安装会写临时文件），排除 `.env*`、`public/config.json`、`public/runtime-config.js` 和旧产物；准备空的、专属的 `node_modules` 和 `dist` 目录。以下从前端仓根运行，挂载源为已核对权限的绝对路径，`PMO_FRONTEND_IMAGE` 为实例专用本地标签。

```sh
docker build --platform linux/amd64 -t "$PMO_FRONTEND_IMAGE" infra/sandbox
docker run --rm --pull never --network "$PMO_PREP_NETWORK" \
  --mount "type=bind,src=$PMO_FRONTEND_WORKTREE,dst=/app" \
  --mount "type=bind,src=$PMO_FRONTEND_NODE_MODULES,dst=/app/node_modules" \
  --mount "type=bind,src=$PMO_FRONTEND_DIST,dst=/app/dist" \
  "$PMO_FRONTEND_IMAGE" sh -ec '
    corepack pnpm@11.18.0 install --frozen-lockfile
    corepack pnpm@11.18.0 run build
  '
```

核对工作树和锁文件未变、`dist/index.html` 与其引用资源齐备。运行用同一提交、同一个本地镜像 ID 和这次成功准备的 `dist`；失败时保留最后可用制品，不拿旧缓存或残缺产物顶替，也不重打运行标签。

## 配置与运行

- **配置文件。** 从获准 R-Nacos 沙箱 `DEFAULT_GROUP` 取 `<小写单号>-frontend`。`PMO_FRONTEND_ENV_FILE` 指向工作树和构建上下文外的受限文件，只读挂到 `/run/pmo/frontend.env`。Web 用 Node `util.parseEnv`（含 `#` 的值需引用），不是后端三个部件的 Compose `env_file.format: raw` 字面加载，也不能用 `source` 读取。只在确认缺失、获准且能防覆盖时按样例首建；人工现值（含空值和额外字段）优先。拒读、冲突或结果不明不是缺失；必填无效时停止，不用样例回填或重放结果未知的写入。
- **浏览器配置。** `API_TOKEN` 须匹配同实例 human 的后端 `RINTO_TOKEN`，Web 拒空值及占位。`RESOURCE_LINK_ALLOWED_HOSTS` 是资源链接主机白名单，不是 CORS；`SKETCHBOOK_PREVIEW_ORIGIN` 仅可用另行获准的独立 HTTPS 域。`/config.json` 同源、`no-store`，只下发 `apiToken`、`resourceLinkAllowedHosts`、可选 `sketchbookOrigin`；令牌仍对访问者可读，只用受控沙箱、专用凭据和合成数据。Web 不拿 DB、S3、管理或配置中心凭据；密件、配置正文和签名地址不进仓、命令参数、日志或证据。
- **运行挂载。** 参考 Compose 的 `context: .` 是本仓 `infra/sandbox/`。用 `PMO_FRONTEND_WORKTREE`、`PMO_FRONTEND_DIST` 只读挂 `/app`、`/app/dist`，不挂 `node_modules`；保留 `node infra/sandbox/web.mjs` 到 `../../src/runtime-config.mjs` 的相对引用。配置、制品或私网解析不符合要求即拒启。

| Web Compose 环境变量（不从 `frontend.env` 读取） | 对端条件 |
| --- | --- |
| `WEB_ORIGIN`、`S3_ORIGIN` | 两个不同的规范 HTTPS 源 W/S，无路径、查询、显式端口或尾斜线。W 等于后端 `RINTO_FRONTEND_ORIGIN`，S 等于 `RINTO_S3_DOWNLOAD_ENDPOINT`（同时用于签发浏览器 PUT 和 GET）。 |
| `S3_BUCKET` | 等于 `RINTO_S3_BUCKET`；S 和后端私网 `http://minio:9000` 指向同一原部署及私桶，`RINTO_S3_REGION` 与 `MINIO_SITE_REGION` 一致；后端用 `custom/path/service`。 |
| `TRUSTED_PROXY_IPS` | 逗号分隔的入口直连 Web 的实际对端 IP，不是访客 IP、CIDR 或转发头。 |
| `ISSUE_UUID`、`SANDBOX_NETWORK` | 保留 `rinto.issue` 归属标签、内部 `app_private` 和已有外部入口网。Web:8080 仅接应用私网与受控入口，不接数据库网、不映射宿主端口。 |

Web 启动时将 `api:4000`、`minio:9000` 各唯一解析并固定到一个本实例私网 IP（RFC1918/IPv6 ULA）；地址检查不能证明实例归属或替代网络隔离。**替换 API / MinIO 或改址前先停 Web**，核新映射与原配对后再启。可在 Web 部件目录用 `docker compose --env-file <非密参数文件> config --quiet` 核参考配置。待后端验库与 `private` 通过、API 和 MinIO 已备，在已核对网络与挂载的实例 Compose 中执行 `docker compose … up -d --no-build --no-deps web`。`private` 不带 route，但仍必须配双域，不可用 dev 默认值替代。回环 `/healthz` 的 204 只证明本地进程。

### RINTO-24 双域实例的跨跳入口

以下只适用于已获准接入双域的实例，不适用于仅有回环地址的[离线 QA 域](qa/README.md)。

- **外部地址与内段协议分开确定**。W、S 始终使用不同的规范小写 HTTPS 域名，默认端口，无路径、尾斜线或查询。本环境的链路是 `浏览器 → HTTPS → Nginx（终止 TLS）→ HTTP → Traefik（192.168.11.219:18080）→ HTTP → web:8080`。因此组装本实例时，Web、S3 两条 Router 都绑定实际接收 HTTP 的入口（本例记作 `SANDBOX_ENTRYPOINT`），均不设置 `tls=true`；只接受 TLS 的 Router 匹配不到这一跳。不要把外部 origin 或签名地址改为内网 HTTP。其他环境须先核 TLS 终止位置和 Traefik 实收协议，再选择入口和 TLS 设置，不能照搬本例。
- **双域分流**：用小写单号作 `<I>`，在实例编排中为 Traefik 配置两组 Router/Service，分别命名为 `<I>-web`、`<I>-s3`，各只匹配 W、S 对应的原始 `Host`，显式绑定各自的 Service，均指向本实例同一 `web:8080`；`traefik.docker.network` 取实际 `SANDBOX_NETWORK`。仅调整本实例路由，不修改共享 Nginx 或 Traefik。
- **跨跳透传**：Nginx 和 Traefik 都须保留原始 `Host`、路径、查询串和签名头。S 从签发到 MinIO 验签始终用外部 S Host，不能换成上游地址、增删路径前缀、解码再编码、重排查询或改动已签的 `Content-Type`、`If-None-Match` 等头。两条路由均不重定向、不自动重试、不缓存、不叠加第二套 CORS。

## 入口开放与停用

- **同一个 Web，两种入口。** 受控入口保持 Host、原路径/查询及签名所需头。W 提供页面、`/config.json`、同源 `/api/v1/` 和 `/socket/websocket`，转发 Bearer/Upgrade，不补令牌、不转 Cookie。S 仅接 W 来源的签名暂存 PUT、成品 GET 及对应预检；Web 单处提供 CORS，由 MinIO 验签，不附 PMO 凭据。不跟重定向、不自动重放；断流或 502/504 不能证明写入失败。
- **先验证再开放。** 只放受控验证流量；核真实双域 TLS、同源 API/WS、S 的预检与签名暂存 PUT，并在私网读回同键内容；另核一个已绑定样本的 GET，用实测结果通过后端 `routed` 后才可认定入口可用。`private` 或回环健康检查不能替代它。
- **明确通知后才刷新。** 无轮询或热载；重读人工现值，核影响和配对，只重建受影响服务并从消费端确认。仅前端非密配置变化只重建 Web、刷新页面，不动 API、human 或库桶，不迁库；令牌双端协调切换并关闭旧连接。
- **原配对或有效过期规则关键失证，按错配停写。** 不启动、不刷新、不迁移、不恢复写。只停 Web 不代表 API/Oban 等实际写入和自动重启已停，MinIO 还会自主过期。按后端 API 一节核实停写及在途结果、保全原资源；不换桶改规则、不回填、不重放未知写入或自动退版本。核清原配对与兼容性并获准后才恢复，权限或观察不足的部分交有权人员。

### RINTO-24 双域实例的分跳核对

仅对上述双域实例，按「配置与运行」「入口开放与停用」核实原库、原桶、卷、有效窗口和生命周期。开放前在受控验证流量中分开记录以下结果，只留状态码、实例归属、长度和摘要等非敏感证据：

1. **内段 HTTP**：从获准的内网验证点请求 `http://192.168.11.219:18080`，显式带 W 的原始 `Host`（不带内网端口），逐一 GET `/`、`/documents`、`/config.json`，核 200 和响应类型。前两项带 `Accept: text/html` 模拟页面导航；普通 `*/*` 请求 `/documents` 不会回退到 SPA，可能误判为路由 404。配置只在受限进程内核验，不打印响应。换用 S 的原始 `Host`，对本桶合法暂存路径发 OPTIONS，带 `Origin: <W>` 和 `Access-Control-Request-Method: PUT`，核 204 和允许来源。对照 Router、Service 和本实例 Web 确认两域未串路。内段探测不携令牌或签名；预检不证明 MinIO 验签成功。
2. **外部 HTTPS**：分别核 W、S 的 DNS 和证书。从隔离浏览器经 Nginx 访问 W 的上述三个路径，核前两项均为本版 SPA（200），第三项为 200、`no-store` 的配置 JSON，不能是 SPA、跳转或错误页，不输出正文。再按上面的双域验证要求从 W 使用外部 S 签名地址实做上传、下载，并用私网读回核对原桶与合成样本。不能用本机探针、直连 Traefik、预检或同源附件预览代替外部验证。
3. **错配即停**：内段成功而外部 404 时，先核 TLS 终止位置、入口协议、原 Host 和两条 Router 的匹配，不凭单次响应断定根因。若路由错配或原实例、原桶无法确认，按上文「入口开放与停用」的错配停写要求保全回交，不换域、换桶或放宽信任范围绕过。

以下实测须有对应的双域验证及变更授权，不属于离线 QA 操作：

- W 实测页面直刷、`/config.json` 白名单和禁缓存，`/api/v1/actors/me` 命中本实例 human、错令牌 401、WS 101 且拒绝异源。用 W 上的合成 PNG 取聊天暂存授权，确认浏览器预检和 S 签名 PUT 成功（按返回头，不带 PMO 凭据、不跳转、不传 referrer），由后端对证暂存行及私网同键同内容；暂存不是绑定。另取合法已绑定的合成样本，用仅经受控内存交接的短期签名从 S GET，核内容、类型、`Content-Disposition: attachment`、`Cache-Control: private, no-store`；不以同源预览代替。错桶、缺签、错来源须拒绝。
- 真实刷新用隔离 R-Nacos 单元改一项非密白名单字段，确认通知前运行值不变、明确通知后只有 Web 被重建且页面读取新值，额外字段保留不下发。镜像/权限、受控入口、原桶身份、已绑定样本、安全签名交接或通知缺条件时，逐项标未验，不能用健康码或替身补证。

## 维护自检

从仓根用固定工具链执行 `node --test infra/sandbox/entry.check.mjs` 和 `corepack pnpm@11.18.0 test`、`corepack pnpm@11.18.0 run lint`、`corepack pnpm@11.18.0 run build`。入口自检用合成配置与回环上游，Compose 静默校验只检查配置；均不证明现场 DNS、TLS、鉴权、验签或入口可用，不是启动步骤。
