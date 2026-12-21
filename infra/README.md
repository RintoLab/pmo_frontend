# PMO Sandbox：Web 参考部件

[`sandbox/`](sandbox/) 提供容器化的静态 Web 和受限的同源 API/WS、对象代理：`Dockerfile` 固定 linux/amd64 工具链（Node 24.10.0、Corepack，准备时用 pnpm 11.18.0）；`compose.yaml` 是运行参考；`frontend.env.example` 只供配置首建参考。准备静态制品不需要上游；Web 运行需要能唯一解析同实例 API 和 MinIO，不能当独立预览服务。后端的 API、PG17 + pgvector 与 MinIO 参见 [pmo_backend `infra/README.md`](https://gitea.kenton.wang/Rinto/pmo_backend/src/branch/main/infra/README.md)（实施时读实际配对 SHA）。不依赖发布资产、Vite 开发/预览服务或独立 QA 容器。

## 准备与运行制品

1. 选定两仓 SHA，核 Dockerfile 中基底的实际 linux/amd64 摘要、工具与非 root UID/GID（当前基底 `10001:10001`）及宿主映射。镜像直接使用基底内已核的固定 Node 路径，不依赖挂载工作树的 mise 信任状态。为同一实例预备干净的前端工作树、独占且空的 `node_modules` 和 `dist` 宿主目录，核容器身份的读写权限及嵌套挂载所需的工作树挂载点。排除开发者配置、`.env*`、`public/config.json`、`public/runtime-config.js` 和旧产物。pnpm 冻结安装仍需在 `/app` 写临时文件，因此准备使用专属可写工作树，不挂工程师的日常工作树。准备容器不接共享入口、不加载业务配置或凭据，只允许准备所需的依赖下载。
2. 从 sandbox 部件目录构建工具链镜像，不把工作树、依赖或制品打入镜像。以下从前端仓根执行，`PMO_FRONTEND_WORKTREE`、`PMO_FRONTEND_NODE_MODULES`、`PMO_FRONTEND_DIST` 是已核对的绝对路径；`PMO_FRONTEND_IMAGE` 是本实例专用本地镜像标签。准备使用获准的隔离网络，命令不依赖启动 API 或 MinIO：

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

3. 核工作树（含冻结锁）未变、`dist/index.html` 及其引用的实际资源，记录该次 SHA、基底摘要、本地 image ID 和制品/挂载身份。准备异常时不使用旧或残缺产物，不先替换最后可用制品。运行引用同一个本地镜像和制品，只读挂 `/app`、`/app/dist` 与 `/run/pmo/frontend.env`，无需挂准备阶段依赖目录。工作树须保留 `infra/sandbox/web.mjs` 到 `../../src/runtime-config.mjs` 的关系；Web 从 `/app` 默认执行 `node infra/sandbox/web.mjs`。不要重打同一运行标签指向另一镜像。

## 实例组装

- **先核路径与归属。** `sandbox/compose.yaml` 可以引用或摘服务段，不是总栈。多个 `-f` 的相对路径以首文件为基准（如另设项目目录，核实际解析）；结合后端时重定位双方的 build context、工作树、制品、配置和卷。前端参考的 `context: .` 指向**本仓的 `infra/sandbox/`**，不是实例编排目录或仓库根。将 `PMO_FRONTEND_ENV_FILE` 指向工作树与构建上下文之外的受限配置文件。先用 `docker compose ... config --quiet` 检查结构，再核实际宿主路径、嵌套覆盖、只读模式、构建镜像和网络；不要在输出中倾倒配置。项目用小写单号，专属容器、私网、具名卷核 `rinto.issue=$ISSUE_UUID`、创建身份及原分配，记录实际配对 SHA。既有 `SANDBOX_NETWORK` 为共享外部入口网，不归实例所有。不固定容器名、不映射宿主端口。
- **只保持实际需要的网络连通。** 将参考中的 `app_private` 与本实例 API、MinIO 对齐；Web 运行必须将 `api:4000`、`minio:9000` 各唯一解析到本实例私网目标（RFC1918/IPv6 ULA），不在多个互通网络重复提供别名。服务可以改名；PMO 后端的库检查仍消费 `db:5432`，数据库网不接 Web。私网归属、解析或隔离不明不启用。Web 在启动时固定私网地址；替换 API/MinIO 或改址**前先停 Web**，核新的私网映射、部署及原桶后再启。只有 Web:8080 接既有共享入口，不外露后端、DB 或 MinIO 管理端。
- **两域入口。** 既有入口用不同的规范 HTTPS origin W/S（无路径、查询、显式端口或尾斜线）到同一 Web:8080，按对应 Host 路由并保持原 Host、路径、查询及签名头。W 承接页面、同源 `/api/v1/` 和 `/socket/websocket`；S 仅承接 W 来源的暂存签名 PUT、成品 GET 和对应 OPTIONS。Web 转发 W 的 Bearer/Upgrade，不代填 token、不转 Cookie；S 由 Web 单处提供 CORS，PUT 允许所需 `Content-Type`/`If-None-Match`，不附 PMO 凭据，由 MinIO 验签。不添加重定向、自动重试、改写、缓存或第二套 CORS。只有获准的受控入口和合成数据可用；Host/Origin 检查和 `no-store` 不是访问控制或入口日志安全的证明。

| 实例给 Web 的环境变量 | 对端条件 |
| --- | --- |
| `WEB_ORIGIN` | W，等于后端 `RINTO_FRONTEND_ORIGIN`。 |
| `S3_ORIGIN` | S，等于后端 `RINTO_S3_DOWNLOAD_ENDPOINT`（同时签发浏览器 PUT 和 GET）。 |
| `S3_BUCKET` | 等于 `RINTO_S3_BUCKET`；后端私网 `RINTO_S3_ENDPOINT=http://minio:9000` 与 S 指向同部署和原私桶，区域与 MinIO 相同（`RINTO_S3_REGION` 对 `MINIO_SITE_REGION`），后端用 `custom/path/service`。 |
| `TRUSTED_PROXY_IPS` | 逗号分隔的入口直连 Web 的实际对端 IP，不是客户端 IP、CIDR 或转发头。 |

### 本环境的跨跳入口

- **外部地址与内段协议分开确定**。W、S 始终使用不同的规范小写 HTTPS 域名，默认端口，无路径、尾斜线或查询。本环境的链路是 `浏览器 → HTTPS → Nginx（终止 TLS）→ HTTP → Traefik（192.168.11.219:18080）→ HTTP → web:8080`。因此组装本实例时，Web、S3 两条 Router 都绑定实际接收 HTTP 的入口（本例记作 `SANDBOX_ENTRYPOINT`），均不设置 `tls=true`；只接受 TLS 的 Router 匹配不到这一跳。不要把外部 origin 或签名地址改为内网 HTTP。其他环境须先核 TLS 终止位置和 Traefik 实收协议，再选择入口和 TLS 设置，不能照搬本例。
- **双域分流**：用小写单号作 `<I>`，在实例编排中为 Traefik 配置两组 Router/Service，分别命名为 `<I>-web`、`<I>-s3`，各只匹配 W、S 对应的原始 `Host`，显式绑定各自的 Service，均指向本实例同一 `web:8080`；`traefik.docker.network` 取实际 `SANDBOX_NETWORK`。仅调整本实例路由，不修改共享 Nginx 或 Traefik。
- **跨跳透传**：Nginx 和 Traefik 都须保留原始 `Host`、路径、查询串和签名头。S 从签发到 MinIO 验签始终用外部 S Host，不能换成上游地址、增删路径前缀、解码再编码、重排查询或改动已签的 `Content-Type`、`If-None-Match` 等头。两条路由均不重定向、不自动重试、不缓存、不叠加第二套 CORS。

## 配置、启用与更新

- 在获准的 R-Nacos 沙箱 namespace ID / `DEFAULT_GROUP` 中只取所选部件。该部件用 `<小写单号>-frontend`；后端的 `-backend`、`-minio`、`-db` 由其各自消费者加载。只在确认为首次缺失且可避免覆盖并发修改时，按样例写能确定的值，未知交人工。显式空值、拒读、冲突或结果不明不算缺失；结果不明重读而不重放写入。已有单元以 R-Nacos 人工现值为准，保留空值、额外字段与修改，不拿样例回填，必需值无效则不启动。
- Web 按 Node `util.parseEnv` 字面读取受限的只读文件（如含 `#` 需适当引用，不 `source` 或插值）。`API_TOKEN` 必须匹配同实例 human 对应的后端 `RINTO_TOKEN`，无默认、空值或占位。`RESOURCE_LINK_ALLOWED_HOSTS` 是可选精确资源链接主机名列表、不是 CORS；`SKETCHBOOK_PREVIEW_ORIGIN` 只可用另行批准的独立 HTTPS origin，不复用 W/S。`/config.json` 以 `no-store` 只下发 `apiToken`、`resourceLinkAllowedHosts` 和可选 `sketchbookOrigin`；能访问 W 的人可读 human 令牌，不能使用生产或共享凭据。Web 不接收 DB、S3 或管理/R-Nacos 凭据。令牌、配置正文与签名 URL 不进仓、编排正文、argv、日志或证据。
- **先私网后入口。** 按后端说明核原 DB/PG 卷、MinIO 卷/部署、原桶/区域、两端配置和完整有效生命周期（暂存过期严格晚于当前及仍有效历史绑定窗，成品不过期）。`private` 通过后才可按后端顺序首次建 human 和启唯一 API。核镜像 ID 与同次 `dist` 后启动 Web，例如在最终编排中 `docker compose ... up -d --no-build --no-deps web`；只允许受控验证流量。核真实 W/S TLS、实际路径、浏览器/私网对象对证并通过后端 `routed` 才确认可用。回环 `/healthz` 的 204 只证明本地进程就绪，不证明对端、路由或权限。Web 设置、制品或私网 DNS 无效即退出；代理断连/超时不自动重试，响应开始后故障断流，结果不明的写入先核实实际状态再决定续办。
- **刷新只在明确通知后。** 重取相关单元实际值、核差异及配对，重建受影响容器并从消费端确认，不轮询、不热更新。仅前端非密配置变化时只重建 Web、刷新浏览器，保持其他服务、human、卷和桶不变；双端令牌协调切换并断旧连接。复用/重启不重放首装，不重设口令、重建 human 或更换资源；前端更新不迁库。后端获准前向迁移也不能拿停止 Web 当后端已停写，按后端说明在迁前确认旧写入者、Oban 和自动重启退出，分迁前/迁后版本取证。
- **错配或关键配对失证即停线。** 包括运行中无法证明原库、原桶或完整有效过期规则；按权限阻断入口、写入、API 内 Oban 和相关自动重启/重建，核实际停止及在途结果，并单独查 MinIO 自主过期。只停 Web 或取消刷新不够，权限/观察不足则执行可证的局部阻断并立即交有权人员，不报已停、不继续迁移/刷新。保留原数据、规则、最后可用制品和局部完成状态，不擅改规则、换桶、重放未知写入或自动回退。无关测试材料缺失只标未验，不触发上述停线。

## 快速验证与联调边界

- 在已准备的同版本工具链和测试副本中运行 `corepack pnpm@11.18.0 test`、`corepack pnpm@11.18.0 run lint`、`corepack pnpm@11.18.0 run build`。从仓根运行 `node --test infra/sandbox/entry.check.mjs`：只使用合成配置、临时文件和回环代理替身，不验证现场 TLS、鉴权或验签。仓内检查不等于实际双域可用。
- W 实测页面直刷、`/config.json` 白名单和禁缓存，`/api/v1/actors/me` 命中本实例 human、错令牌 401、WS 101 且拒绝异源。用 W 上的合成 PNG 取聊天暂存授权，确认浏览器预检和 S 签名 PUT 成功（按返回头，不带 PMO 凭据、不跳转、不传 referrer），由后端对证暂存行及私网同键同内容；暂存不是绑定。另取合法已绑定的合成样本，用仅经受控内存交接的短期签名从 S GET，核内容、类型、`Content-Disposition: attachment`、`Cache-Control: private, no-store`；不以同源预览代替。错桶、缺签、错来源须拒绝。
- 真实刷新用隔离 R-Nacos 单元改一项非密白名单字段，确认通知前运行值不变、明确通知后只有 Web 被重建且页面读取新值，额外字段保留不下发。镜像/权限、受控入口、原桶身份、已绑定样本、安全签名交接或通知缺条件时，逐项标未验，不能用健康码或替身补证。

### 分跳核对入口（本环境）

先按上文「配置、启用与更新」核实原库、原桶、卷、有效窗口和生命周期。启用后分开记录以下结果，只留状态码、实例归属、长度和摘要等非敏感证据：

1. **内段 HTTP**：从获准的内网验证点请求 `http://192.168.11.219:18080`，显式带 W 的原始 `Host`（不带内网端口），逐一 GET `/`、`/documents`、`/config.json`，核 200 和响应类型。前两项带 `Accept: text/html` 模拟页面导航；普通 `*/*` 请求 `/documents` 不会回退到 SPA，可能误判为路由 404。配置只在受限进程内核验，不打印响应。换用 S 的原始 `Host`，对本桶合法暂存路径发 OPTIONS，带 `Origin: <W>` 和 `Access-Control-Request-Method: PUT`，核 204 和允许来源。对照 Router、Service 和本实例 Web 确认两域未串路。内段探测不携令牌或签名；预检不证明 MinIO 验签成功。
2. **外部 HTTPS**：分别核 W、S 的 DNS 和证书。从隔离浏览器经 Nginx 访问 W 的上述三个路径，核前两项均为本版 SPA（200），第三项为 200、`no-store` 的配置 JSON，不能是 SPA、跳转或错误页，不输出正文。再按上面的双域验证要求从 W 使用外部 S 签名地址实做上传、下载，并用私网读回核对原桶与合成样本。不能用本机探针、直连 Traefik、预检或同源附件预览代替外部验证。
3. **错配即停**：内段成功而外部 404 时，先核 TLS 终止位置、入口协议、原 Host 和两条 Router 的匹配，不凭单次响应断定根因。若路由错配或原实例、原桶无法确认，按上文「错配或关键配对失证即停线」处理并保全回交，不换域、换桶或放宽信任范围绕过。
