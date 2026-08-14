# Rinto PMO Frontend

知识库前端（Vite + React + TypeScript）。项目管理是知识库上的一种工作流。

对应设计文档：`~/Kenton/pmo_doc`，任务清单 P9。

## 当前范围

后端已就绪的 API：

- 项目 CRUD / 归档
- 项目仓库配置
- 参与者（actors）
- 仓库凭据（repo credentials）
- **文档顶层资源**：列表（全部 / `project_id` / `project_id=none`）、创建、详情、软归档、修订列表

前端已实现：

- **T9.1** 脚手架：REST 客户端、Token 配置、错误码到人话映射
- **项目列表 / 详情**：新建、编辑、归档；仓库增删改；项目内文档摘要入口
- **设置**：参与者（人 / AI persona）、仓库凭据
- **首页橱窗**：混合导航页，各展示少量文档与项目；完整列表进 `/documents`、`/projects`
- **T9.2 文档浏览（顶层）**：与项目并列的导航；全部 / 按项目 / 未归属；导入 Markdown（可不选项目）；归档；阅读页路由 `/documents/:id`
- **T9.3 / T9.4** 阅读器、批注与话题 UI 已接入真实 API；历史视图展示修订列表（编号 diff 待后端）
- **提案 / 争用 / 提交**：正文段落标记待提交改动与争用；可对比提案、裁决竞争版本、带提案引用开裁决话题，并按 block 选择改动与本次解决的批注后创建新修订

文档树父节点、改归属、反向链接、取消归档等能力等对应 API 就绪后再补。

## 开发

```bash
pnpm install
pnpm dev
```

环境变量（`.env`）：

| 变量 | 说明 | 默认 |
|---|---|---|
| `API_BASE_URL` | API 基址 | `/api/v1` |
| `API_TOKEN` | 临时使用的部署级共享 Token | 空 |
| `API_PROXY_TARGET` | 开发代理目标 | `http://localhost:4000` |
| `SOCKET_URL` | Phoenix Socket 地址 | `/socket` |

开发时 Vite 把 `/api` 代理到 Phoenix。请确保后端在 `4000` 端口运行，或改代理目标。

`predev` / `prebuild` 会把允许提供给浏览器的配置生成为 `public/runtime-config.js`。应用代码不再通过 `import.meta.env` 读取配置；`API_TOKEN` 目前仍会随前端产物公开，账号登录完成后可直接从运行时配置中移除。

### R-Nacos 生产配置

Gitea Actions 构建时会登录 R-Nacos，把整份 env 配置保存为 `.env.production.local`，再生成前端运行时配置。R-Nacos 中默认使用：

- Namespace：`prod.internal`
- Namespace ID：`d32aaeb9-4eec-4cd7-a67f-50e5023bba2f`
- Group：`PMO_FE`
- Data ID：`.env`
- 类型：`properties` 或 `text`
- 配置内容：

```dotenv
API_BASE_URL=/api/v1
API_TOKEN=your-temporary-token
SOCKET_URL=/socket
```

仓库需要配置以下 Actions 值：

| 类型 | 名称 | 说明 |
|---|---|---|
| Variable | `NACOSURL` | R-Nacos 地址，可填写服务根地址或以 `/nacos` 结尾的地址 |
| Variable | `NACOSUSER` | OpenAPI 登录用户名 |
| Secret | `NACOSPASSWORD` | OpenAPI 登录密码 |

Namespace、Group 和 Data ID 已在构建工作流中明文固定；R-Nacos 地址与用户名使用 Actions Variables，密码使用 Secret。

## 脚本

- `pnpm dev` — 开发服务器
- `pnpm build` — 类型检查 + 生产构建
- `pnpm lint` — oxlint
- `pnpm test` — vitest
- `pnpm preview` — 预览构建产物
