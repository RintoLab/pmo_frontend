# 09 · 部署

流水线定义在 `.gitea/workflows/build.yml`，配套脚本在 `deploy/` 与 `scripts/`。

```
push main / tag / 手动
   ↓
deployment_check   建飞书卡片 → 读 R-Nacos 已发布记录 → 判断要不要发
   ↓ should_deploy
build              R-Nacos 拉 env → pnpm test → pnpm build → 打包
   ↓
上传               deploy 用户传包并 stage；root 用户装/配 Nginx
   ↓
切换 + 健康检查     deploy 切 current 符号链接 → 本机 Nginx 十次探活 → 失败自动回滚
   ↓
记录               成功后才把版本+commit 写回 R-Nacos，并更新同一张飞书卡片
```

并发组 `pmo-frontend-production-deployment`，`cancel-in-progress: false`——
**发布不会被后来的 run 打断**。

## 版本一致性

本地版本读仓库根的 `VERSION`，并**强制校验它与 `package.json` 的 `version` 相同**，
不一致工作流直接失败。所以 bump 版本必须同时改两个文件。

版本号格式：`^[0-9A-Za-z][0-9A-Za-z._+-]*$`，不允许空白。

## 发布判定

已发布记录存在 R-Nacos 的 `HOME/PMO_FE/.deployment`（`properties` 类型），
内容是上次成功发布的 `VERSION` 与 `COMMIT`。**只有切换 + 健康检查都成功才写入**，
失败不会提前留下成功状态。读不到（404）当作「从未发布」。

| 触发 | 版本相同 | commit 相同 | 行为 |
|---|---|---|---|
| `main` | 是 | 任意 | 跳过 |
| `main` | 否 | 任意 | 发布 |
| tag | 是 | 是 | 跳过（避免同一 commit 二次发布） |
| tag | 是 | 否 | 强制发布 |
| tag | 否 | 任意 | 强制发布 |
| 手动 | 任意 | 任意 | 无条件发布 |

## R-Nacos 生产配置

| 项 | 值 |
|---|---|
| Namespace | `HOME`（Namespace ID 也是 `HOME`） |
| Group | `PMO_FE` |
| Data ID | `.env` |
| 类型 | `properties` 或 `text` |

```dotenv
API_BASE_URL=/api/v1
API_TOKEN=your-temporary-token
SOCKET_URL=/socket
# 目标服务器上的内部 Nginx 将 /api、/socket 转发到此地址
BACKEND_UPSTREAM=https://pmo-api.kenton.wang
```

构建时把整份配置落成 `.env.production.local`（权限 `0600`），
再由 `prebuild` 生成 `public/runtime-config.js`。

`BACKEND_UPSTREAM` 会被校验必须是**不带 path 的 HTTP(S) origin**
（`^https?://[A-Za-z0-9._:/-]+$`），然后传给后续部署步骤；
未配置时默认 `http://127.0.0.1:4000`，**不需要再建同名 Actions Variable**。

工作流优先用 `NACOSNAMESPACE` 作为 `tenant`；只有未配置时才按显示名称
动态查询实际 Namespace ID。Namespace 显示名、Group、Data ID 在工作流里写死。

## Actions 配置

### R-Nacos

| 类型 | 名称 | 说明 |
|---|---|---|
| Variable | `NACOSURL` | 服务根地址，或以 `/nacos` 结尾的地址 |
| Variable | `NACOSUSER` | OpenAPI 登录用户名 |
| Variable | `NACOSNAMESPACE` | 实际 Namespace ID，当前填 `HOME` |
| Secret | `NACOSPASS` | OpenAPI 登录密码 |

### 目标主机

| 类型 | 名称 | 必填 | 默认 / 说明 |
|---|---|---|---|
| Variable | `DEPLOYHOST` | 是 | Debian 目标主机名或 IPv4 |
| Variable | `DEPLOYPORT` | 否 | SSH 端口，默认 `22` |
| Variable | `DEPLOYROOT` | 否 | 发布目录，默认 `/apps/pmo_frontend` |
| Secret | `DEPLOY_PRIVATE_KEY` | 是 | `deploy` 与 `root` 共用的 SSH 私钥 |
| Secret | `DEPLOYKNOWNHOSTS` | 否 | 不配则用 `ssh-keyscan` 自动获取 |

`DEPLOYHOST` / `DEPLOYPORT` / `DEPLOYROOT` 都做字符白名单校验，
`DEPLOYROOT` 还必须是绝对路径。

### 飞书通知

| 类型 | 名称 |
|---|---|
| Secret | `LARK_APP_ID` |
| Secret | `LARK_APP_SECRET` |
| Secret | `LARK_CHAT_ID` |

## 两个用户的职责边界

**`deploy` 与 `root` 各自接收并执行自己拥有的脚本**，避免 root 执行 deploy 可修改的文件。
两个用户用同一份 SSH 私钥直接登录，**不依赖 `sudo`**。

| 用户 | 负责 |
|---|---|
| `deploy` | 上传、解包、stage 版本目录、切换 `current` 符号链接、健康检查、清理旧版本 |
| `root` | `apt-get` 装 Nginx（未装时）、写 `/etc/nginx/conf.d/pmo_frontend.conf`、停用 Debian 默认站点、校验并 reload |

`/apps` 及项目目录保持归 `deploy` 所有。

## 原子切换与回滚

```
$DEPLOY_ROOT/
  releases/<release_id>/    ← 解包到这里（stage 阶段）
  current -> releases/...   ← 原子切换（mv -Tf 临时符号链接）
```

`release_id = ${GITHUB_SHA:0:12}-${RUN_NUMBER}-${RUN_ATTEMPT}`。

切换后 `verify_deployment` 通过**目标机本机 Nginx** 探活，最多 10 次、每次间隔 2 秒：

| 检查 | 通过条件 |
|---|---|
| `GET /` | 响应含 `<div id="root"></div>` |
| `GET /runtime-config.js` | 响应含 `__RINTO_CONFIG__` |
| `GET /api/v1` | HTTP 状态在 `1xx–4xx`（**4xx 也算通过**，说明代理通了） |
| `GET /socket/websocket?vsn=2.0.0` | 同上 |

十次全失败 → `trap rollback_activation ERR` 把 `current` 切回上一个版本
（此前没有 current 就删掉），Actions 失败。

服务器默认保留最近 **5** 个版本。

## 内部 Nginx

模板 `deploy/nginx/pmo_frontend.conf.template`，由 `install-nginx.sh` 替换
`__BACKEND_UPSTREAM__` 后安装。

```nginx
listen 80 default_server;          # 不配公网域名与 TLS

location /assets/            { try_files $uri =404; }
location /api/               { proxy_pass __BACKEND_UPSTREAM__; }
location /socket             { proxy_pass __BACKEND_UPSTREAM__; }   # WebSocket Upgrade
location = /runtime-config.js{ try_files $uri =404; }
location /                   { try_files $uri $uri/ /index.html; }  # React Router fallback
```

- 统一作为 `default_server` 监听内部 HTTP。**域名、SSL 终止由前置反向代理负责**，
  前置代理需要传 `Host`、`X-Forwarded-Proto` 与 WebSocket Upgrade 头。
- 内部 Nginx 会携带正确的 upstream Host 与 TLS SNI（后端是 https 域名时必需）。
- `runtime-config.js` 单独一条 location 且不走 fallback——
  **配置文件缺失时必须 404，不能被 index.html 顶替**，否则前端会拿到一份 HTML 当 JS 执行。

## 飞书卡片

用**企业自建应用机器人**（不是自定义机器人 Webhook），因为需要**更新同一张卡片**：

1. 判定发布条件之前先创建卡片；
2. 无需发布 → 标记「已跳过」；
3. 实际发布 → 任务结束后标记发布成功 / 失败 / 已取消。

卡片展示版本、Ref、Commit、判断说明和 Gitea 运行链接。
**所有通知步骤都是 `continue-on-error`**，飞书接口异常不改变部署结果。

应用机器人需要加入目标群，并开通发送消息与更新卡片权限。

> 自定义机器人 Webhook 只能发一次性卡片、无法更新原消息，
> 所以 `LARK_WEBHOOK_URL` / `LARK_SIGNING_SECRET` 这两个旧 Secret
> **不会被当前工作流读取**，可以保留也可以删。
