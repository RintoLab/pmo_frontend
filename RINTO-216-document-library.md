## 文档库 v5：联调回归

设计：RINTO-214 v5（RINTO-173 已确认）。后端接口：RINTO-215（PR #75，联调基线 `0efd8cf938f33effa9b9c6fe5dab876a36dd2229`）。筛选、总数和分页由后端计算，前端只读取当前页；卡片保留类型、变更、星标和归档入口。标签筛选从全局目录（`GET /labels`）读取所有标签，包括未绑定的值。列表摘要不包含单篇文档的标签，因此不从筛选条件推断卡片的标签。

文档库导入不读取项目列表，也不发送 `project_id` 或 `requirement_id`。`POST /documents` 沿用 owner Bearer，落库结果不再包含 `project_id`（RINTO-226 已移除项目模型）。需求内导入仅携带 `requirement_id`。

在**新建、可销毁的** pgvector PostgreSQL 开发库中运行 `mix ecto.create`、`mix ecto.migrate`、`mix rinto.actors.setup_human`，确认迁移 `20261207175848_create_document_labels` 已应用。在回环地址启动配对的 Phoenix，使用专用测试 `RINTO_TOKEN`，不要把共享库或生产库转发到回环地址。无需接入真实存储或外部服务。

前端仓库根目录运行：

```sh
pnpm build
RINTO216_ISOLATED_DB=yes RINTO216_BACKEND=http://127.0.0.1:4216 \
  RINTO216_SCREENSHOTS=./local-screenshots node scripts/check-document-library-live.mjs
```

脚本读取当前 shell 的 `RINTO_TOKEN`，可用 `CHROME_PATH` 指定 Chromium；不设置 `RINTO216_SCREENSHOTS` 时不保存截图。它通过真实 REST 创建并绑定标签、导入、归档和发布测试文档，每次运行需要空库，运行后销毁实例。浏览器使用构建产物和真实 Phoenix API；失败重试用 Playwright 阻断一次网络路径，恢复后仍走真实 API。
