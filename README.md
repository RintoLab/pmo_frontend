# Rinto PMO Frontend

以文档为中心的项目管理系统前端（Vite + React + TypeScript）。

对应设计文档：`~/Kenton/pmo_doc`，任务清单 P9。

## 当前范围

后端已就绪的 API：

- 项目 CRUD / 归档
- 项目仓库配置
- 参与者（actors）
- 仓库凭据（repo credentials）

前端已实现：

- **T9.1** 脚手架：REST 客户端、Token 配置、错误码到人话映射
- **项目列表 / 详情**：新建、编辑、归档；仓库增删改
- **设置**：参与者（人 / AI persona）、仓库凭据

文档树、批注、会话、看板等页面等对应 API 就绪后再补。

## 开发

```bash
npm install --cache ./.npm-cache
npm run dev
```

环境变量（`.env`）：

| 变量 | 说明 | 默认 |
|---|---|---|
| `VITE_API_BASE_URL` | API 基址 | `/api/v1` |
| `VITE_API_TOKEN` | 部署级共享 Token | 空 |
| `VITE_API_PROXY_TARGET` | 开发代理目标 | `http://localhost:4000` |

开发时 Vite 把 `/api` 代理到 Phoenix。请确保后端在 `4000` 端口运行，或改代理目标。

## 脚本

- `npm run dev` — 开发服务器
- `npm run build` — 类型检查 + 生产构建
- `npm run lint` — oxlint
- `npm run preview` — 预览构建产物
