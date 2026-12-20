# PMO 前端开发沙箱

`development/` 提供一个可选部件：用指定 Node 镜像构建本仓静态站点，同一 Node 进程提供 Web 和有限的对象代理。配对 `pmo_backend` 的 `infra/development/`（API 内含 Oban、私有 MinIO、PG17 + pgvector）。不接生产，不依赖发布资源、旧 Compose、Vite 开发/预览服务器、Tidewave 或独立 QA 容器；没有 HMR。

## 环境方装配

按已授权的 Issue、两仓完整 SHA 和镜像摘要，在同一实例生成一份编排。先核已有资源和配置归属；不复用别的任务的安装目录、数据库或桶。Compose Project 用小写 Issue Identifier `I`，专属容器、网络、具名卷标 `rinto.issue=<Issue UUID>`；不用 `container_name`，不发布宿主端口。把实际 SHA、冻结摘要、Data ID 与资源关系记在实例 `RESOURCES.md`，不记密值。

### 入口及编排变量

`D` 是实际 `SANDBOX_DOMAIN`。以下由编排给运行进程，不是浏览器配置或构建参数：

| 变量 | 必需值 |
| --- | --- |
| `WEB_ORIGIN` | W = `https://<I>-web.<D>`，等于后端 `RINTO_FRONTEND_ORIGIN` |
| `S3_ORIGIN` | S = `https://<I>-s3.<D>`，等于后端 `RINTO_S3_DOWNLOAD_ENDPOINT`，PUT 和 GET 签名前选定 |
| `S3_BUCKET` | 本实例私桶名，等于后端 `RINTO_S3_BUCKET`；region 与 MinIO 一致，后端使用 `custom/path/service` |
| `TRUSTED_PROXY_IPS` | 逗号分隔的实际入口直接对端 IP，精确值，不是客户端 IP、CIDR 或转发头 |

- **外部地址与内段协议分开确定**。W、S 始终使用不同的规范小写 HTTPS 域名，默认端口，无路径、尾斜线或查询。本环境的链路是 `浏览器 → HTTPS → Nginx（终止 TLS）→ HTTP → Traefik（192.168.11.219:18080）→ HTTP → web:8080`。因此本实例的 Web、S3 两条 Router 都绑定实际接收 HTTP 的 `SANDBOX_ENTRYPOINT`，均不设置 `tls=true`；只接受 TLS 的 Router 匹配不到这一跳。不要把外部 origin 或签名地址改为内网 HTTP。其他环境须先核 TLS 终止位置和 Traefik 实收协议，再选择入口和 TLS 设置，不能照搬本例。
- **双域分流**：Traefik 两组 Router/Service 分别命名为 `<I>-web`、`<I>-s3`，各只匹配 W、S 对应的原始 `Host`，显式绑定各自的 Service，均指向本实例同一 `web:8080`；`traefik.docker.network` 取实际 `SANDBOX_NETWORK`。仅调整本实例路由，不修改共享 Nginx 或 Traefik。
- **跨跳透传**：Nginx 和 Traefik 都须保留原始 `Host`、路径、查询串和签名头。S 从签发到 MinIO 验签始终用外部 S Host，不能换成上游地址、增删路径前缀、解码再编码、重排查询或改动已签的 `Content-Type`、`If-None-Match` 等头。两条路由均不重定向、不自动重试、不缓存、不叠加第二套 CORS。
- 仅 Web 接既有共享入口网络（external，不加归属标签）。另接实例私网，固定 HTTP 目标 `api:4000` 和 `minio:9000`（亦为 B 的 `RINTO_S3_ENDPOINT=http://minio:9000`）；DB 仅接后端数据库网。启动时各名称必须唯一解析到本实例私网地址（RFC1918 或 IPv6 ULA）；运行进程固定该地址。环境方核容器、网络、实际 IP 和路由，不能只看字符串。共享网络冲突、来源不明或无法隔离时不得启用。上游替换或 IP 变化前先停 Web，复核映射后重启；避免旧地址被复用。
- **接入与边界**：W 须透传 PMO Bearer 与 WebSocket；S 须支持 W 发起的无 Cookie、无 PMO 凭据预检与签名请求，不可依赖登录跳转。只为本单临时沙箱，不以共享入口访问控制、宿主/跨沙箱/生产外呼阻断或两跳日志保护的证明作为接入前置，也不声称已验证这些条件。不改共享设施，不访问生产，不接入真实数据或其他实例凭据。Web 仍验实际对端 IP、Host、来源及路径，不替代访问控制；能访问 W 的访问者可能从 `/config.json` 取得本实例 human 令牌。验证命令、日志、截图和回报不得输出 env、配置正文、令牌或签名查询串。

### 前端单元与秘密

样例 [development/frontend.env.example](development/frontend.env.example) 用于沙箱专属 R-Nacos Namespace ID、`DEFAULT_GROUP`、`<I>-frontend`。仅在确认首次缺失且获准后初始化，保留人工值、额外项和显式空值。完整副本按 Node `util.parseEnv` 格式只读挂至 `/run/pmo/frontend.env`，限运行身份读取，不能插值或 `source`，含 `#` 等特殊字符用适当引号；核实际解析值，不回显。运行时仅把 `src/runtime-config.mjs` 的 `configFromEnv` 结果保存在内存：

- `API_TOKEN` → `apiToken`，**受信浏览器可读且具有 human 权限**。按当前沙箱配置约定经受限入口配置与该实例 `RINTO_TOKEN` 一致的非空值；环境方可在授权下生成本实例专用值。无默认或后端回退。不向 Web 注入后端、S3、数据库或管理凭据。
- `RESOURCE_LINK_ALLOWED_HOSTS` → `resourceLinkAllowedHosts`，可选，逗号分隔精确 hostname，默认 `[]`；与入口和 CORS 白名单无关。
- `SKETCHBOOK_PREVIEW_ORIGIN` → 可选 `sketchbookOrigin`，默认省略，仅可使用另行批准的独立 HTTPS 来源，不能复用 W/S。本部件不开预览服务。

## 准备和运行

1. linux/amd64，直接解析 `gitea.kenton.wang/rinto/sandbox-node-24-10:latest`，核实际平台、变更、Node 24.10.0、Corepack、pnpm 11.18.0、非 root UID/GID 与挂载写权，冻结实际 index/平台 digest。不在宿主补装。独立 F Worktree 挂至 `/app`，下列命令均从此根执行。只信任已核对的本 Worktree 的 `mise.toml`。排除开发者主目录、本地 `.env`/`.env.*`、`public/config.json`、`public/runtime-config.js` 等残留，不能以开发者凭据构建。
2. 临时准备容器和运行容器使用同一摘要、路径和本实例的 `node_modules`、`dist` 挂载。准备容器不接共享入口、不装配任何业务配置或令牌；只在准备期允许必要的依赖下载。核工具链、锁未变、构建退出成功、`dist/index.html` 及实际引用资源，记录对应 SHA 与产物标识；失败不启用旧或残缺产物。

   ```sh
   corepack pnpm@11.18.0 install --frozen-lockfile
   corepack pnpm@11.18.0 run build
   ```

3. 按后端说明先核内部原库、两卷、实际原桶、B/F 配置配对及生命周期，完成首次初始化和 API 鉴权。尚未建立的 S 外部路由不是 API 启动前置。启用 Web 和双域路由后实际检查 DNS/TLS，并用签名 PUT/GET 及私网读回确认 S 到原桶的映射；不以配置字符串代替联验证据。运行容器挂只读代码、产物和单元副本，给上述四个编排变量；常驻命令 `node infra/development/web.mjs`，监听 `0.0.0.0:8080`。配置、上游解析或产物检查失败即退出；原因按前述非敏感项分查。容器内可用以下探针，建议间隔 5 秒、最多 12 次；204 仅证明进程及本地准备，不证明外部准入、API 或存储可用。

   ```sh
   node -e "fetch('http://127.0.0.1:8080/healthz',{signal:AbortSignal.timeout(2000)}).then(r=>process.exit(r.status===204?0:1),()=>process.exit(1))"
   ```

## 契约与验证

**仓内检查**（上述工具链，依赖已准备，无业务配置）：

```sh
corepack pnpm@11.18.0 test
corepack pnpm@11.18.0 run lint
corepack pnpm@11.18.0 run build
node --test infra/development/entry.check.mjs
```

最后一项只使用临时静态目录、合成配置和回环 HTTP/Upgrade 替身，不验证真实 TLS、鉴权或验签。

### 分跳核对入口（本环境）

先按下文「复用、刷新与故障」核实原库、原桶、卷、有效窗口和生命周期。启用后分开记录以下结果，只留状态码、实例归属、长度和摘要等非敏感证据：

1. **内段 HTTP**：从获准的内网验证点请求 `http://192.168.11.219:18080`，显式带 W 的原始 `Host`（不带内网端口），逐一 GET `/`、`/documents`、`/config.json`，核 200 和响应类型。前两项带 `Accept: text/html` 模拟页面导航；普通 `*/*` 请求 `/documents` 不会回退到 SPA，可能误判为路由 404。配置只在受限进程内核验，不打印响应。换用 S 的原始 `Host`，对本桶合法暂存路径发 OPTIONS，带 `Origin: <W>` 和 `Access-Control-Request-Method: PUT`，核 204 和允许来源。对照 Router、Service 和本实例 Web 确认两域未串路。内段探测不携令牌或签名；预检不证明 MinIO 验签成功。
2. **外部 HTTPS**：分别核 W、S 的 DNS 和证书。从隔离浏览器经 Nginx 访问 W 的上述三个路径，核前两项均为本版 SPA（200），第三项为 200、`no-store` 的配置 JSON，不能是 SPA、跳转或错误页，不输出正文。再按下列第 3–5 项从 W 使用外部 S 签名地址实做上传、下载，并用私网读回核对原桶与合成样本。不能用本机探针、直连 Traefik、预检或同源附件预览代替外部验证。
3. **错配即停**：内段成功而外部 404 时，先核 TLS 终止位置、入口协议、原 Host 和两条 Router 的匹配，不凭单次响应断定根因。若路由错配或原实例、原桶无法确认，停止相关入口与写入，按下文保全回交，不换域、换桶或放宽信任范围绕过。

### 隔离浏览器与合成数据验证

按获准范围，在冻结版本实例逐项验证：

1. **W**：首页和 `/documents` 直刷、静态资源 MIME 正确。`GET /config.json` 仅白名单 JSON，`no-store`、无跳转或 304；读取失败时应用不挂载，恢复后刷新。确认 Web 自身仍拒绝不匹配 Host、异源 API/WS、非法路径、缺失资源、开发路由、`/mcp` 及旧 `/runtime-config.js`，保留路径不回 SPA；入口访问控制或跨沙箱隔离不在本单现场验证范围。无 Origin 的正常导航和同源 GET 可用，写操作及 WS 必须带精确 W Origin。
2. **同源代理**：`/api/v1/` 的业务方法保留路径、查询、请求体、Bearer，不代填 token 或转发 Cookie。`GET /api/v1/actors/me` 对应本实例 human，错令牌 401（区分未配置或缺 human）。只有 `/socket/websocket` 接受 Upgrade，保留查询与握手，正确 token 握手 101、错误 token 或来源不建连；检查重连。上游不可达/超时应 502/504，已发头则断流，不转开发错误页、不自动重试，写入结果未知须先查证。
3. **S**：仅 `PUT /<bucket>/attachment-uploads/<res_key>`、`GET /<bucket>/attachments/<res_key>` 和相应 OPTIONS。Web 本地预检要求精确 W 和对应方法，PUT 只允许 `Content-Type`、必要时 `If-None-Match`；204 无需验签，不开通配或 credentials。合法来源实际响应含拒绝只应有一套 Web 生成的 CORS。实际请求保留 S Host、路径、原始查询及签名头，MinIO 最终验签。缺签名、改键/类型、过期、错来源、错桶、反向前缀与管理操作不得成功。无 Origin 的 B 协议测试另用隔离私网测试端点，不能据此放开 S。
4. **浏览器上传**：在 W 用合成 PNG 验 `POST /api/v1/chat/attachments/uploads` 201/no-store，核裸 UUID、URI、期限及 PUT 授权。签发 503 或缺签名类型不得上传；按返回头 fetch 文件体，省略凭据、拒跳转、无 referrer。实见预检及 PUT 2xx，无 PMO Bearer。由 B 对证同键 `attachment_uploads` 的 actor、chat_image、无扩展，并用 `Storage.stage_chat_image/2` 私网读回核长度与摘要。不发聊天，暂存不是绑定；无外部会话时只报浏览器协议验证。通用附件暂存 PUT 带 `If-None-Match: *` 的重放 412 由 B 分项验证，不能套给聊天 PUT。本单撤销绑定 COPY 的目标端防覆盖验收，不执行异内容占位反例；源条件和普通绑定仍由 B 验证。
5. **浏览器下载**：另由 B 对同实例已绑定合成样本调用 `Attachments.download_url(uri)`，300 秒签名仅经受限进程内存交给 W 页 fetch，仍省略凭据、拒跳转、无 referrer。核 S GET 200、字节、类型、`Content-Disposition: attachment`、`Cache-Control: private, no-store`；只观测脱敏结果，不放宽 CORS。`/api/v1/attachments/:id/content` 同源预览不能代替。缺样本或安全传递条件则留未验。

## 复用、刷新与故障

- 任何复用、刷新、重启、换版或恢复前，由环境方与后端在启用前只读核原业务库、PG/MinIO 两卷、真实私桶、内部解析、B/F 桶名及生命周期；外部 S 路由在接入后实核，若错配停止相关入口与写入；暂存最早过期须晚于新旧有效绑定窗，成品不过期。PUT 签名到期不等于可以切桶。目标变化、归属不明或保护不足则不应用变更、不启 API，关闭受影响入口，按授权停止相关写入与后台清理（含已运行 API 内 Oban，另核存储自主过期），保全回交；只关 Web 不够。
- 无变化复用冻结版本。仅刷新 frontend 时取当前单元，重建 Web 容器重新挂载并读取，刷新页面，不重装、不换源码或镜像、不动数据。改令牌需两端同步授权切换，核旧连接失效；变更 W/S 先证原实例和原桶，再核在途签名及跨端一致性，不按单端刷新切桶。
- 换 F 版本先停 Web，对齐获准 SHA，再做准备和启动；复验新产物、代理、human、原卷、未过期对象及冻结配套版本。异常保留原卷、配置、对象及最后成功版本，限定无副作用重试，不自动回退、重放写入、删卷或另开实例。
