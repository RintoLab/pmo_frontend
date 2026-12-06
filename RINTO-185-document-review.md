## 设计与接口基线

- 产品：RINTO-183 的验收条件和最终附件 `block-diff.html`（`01a249f7-a412-76ec-afc4-88f1d470aa65`）；二级导航沿用已落地的工作台上下文菜单。
- 前端起点：`main@f65e9bea57351cad21ccd47a2063bfafa3633b28`。服务端：RINTO-184 PR #63 合并提交 `caaf4415d1810927e48a8be767ccac49801e0b78`，以该版本 `RINTO-184-document-editing.md`、`openapi.yaml` 为接口契约。
- `/documents/:id` 默认显示已发布内容；仅有候选的块显示 actor 头像。一次选中该 actor 在该块的改动，以同一个已发布基版为对照；切换、取消和 Escape 不触及发布选择。内容结构改写无法安全合成单段 Markdown 时，在块内分别呈现带标记的改前和改后内容。
- `/documents/:id/review` 仅使用当前已发布基版的净差异，逐条勾选；发版请求只含显式勾选的 UUID。旧勾选／采纳／驳回 API 已退役。刷新到不同基版或不同提案 UUID 时清除旧选择。正文编辑按文档状态调用 `PUT /content`；遇到过期基版／稿本不自动重放。
- 全文、局部和提案批注共用批注栏与追评；正文目标记录 revision，提案目标记录原 UUID 及所选侧／UTF-8 字节区间。历史批注不映射到当前正文。浏览快照不自动固定；复制提案引用前调用 pin。不可唯一定位为 Markdown 源范围的浏览器选区不会被猜测成另一个位置，可改为批注整块。
- 需求文档继续使用同一阅读器，库视图仍排除需求归属记录；修订历史继续支持与父版比较。发版未绑定采纳或任务同步。

## 验证

前端：`pnpm exec tsc --noEmit`、`pnpm exec oxlint src --format unix`、`pnpm test`、`pnpm build`、`node scripts/check-document-reader.mjs`、`node scripts/check-workbench-topbar.mjs`。

联调：只对新建且可销毁的 RINTO-184 开发数据库运行。以 `pgvector/pgvector:pg17` 启动 PostgreSQL，准备后端 dev 环境（数据库配置、仅供本次测试的 `RINTO_TOKEN`、本地占位存储配置；不上传附件），执行 `mix ecto.create`、`mix ecto.migrate`、`mix rinto.actors.setup_human`。导出 `RINTO185_ISOLATED_DB=yes`，将 `RINTO185_FIXTURE` 设为权限受限的临时文件绝对路径。后端根目录运行 `mix run <frontend>/scripts/fixtures/document-review-live-seed.exs` 创建两个测试 actor 及其最小 MCP 授权。

启动该隔离 Phoenix 实例（测试脚本只接受 `RINTO185_BACKEND=http://127.0.0.1:4185` 这样的回环地址）。前端根目录运行 `node scripts/check-document-review-live.mjs`（Playwright Chromium；`CHROME_PATH` 可指定二进制）。可用 `RINTO185_SCREENSHOTS` 保存截图。可选 `RINTO185_RESET_CACHE` 为验证期间重启**本次隔离实例**内 `RintoPMO.Documents.ChangeCache` 的本地可执行脚本；提供时用实际已失效 UUID 验证，不提供时以未命中的 UUID 验证界面提示。勿对运行中的共享或生产实例执行。验证结束后清理数据库、后端进程和凭据文件。

实际联调断言包括：两个真实 MCP actor 在同一 draft 基版竞争只成功一次；过期 Web 编辑保留输入且不重放；formal 存稿不直接发布；两 actor 同块差异互斥、预览不勾选；混合勾选标题与另一 actor 的块、未选工作稿跨版，失去原块的待处理改动在编辑器保留改前／改后，且仅提交明确标记的 `resolve_pending_ids`；MCP 和 Web 批注共用线程，缓存重启后固定快照仍可读、未固定 UUID 提示刷新；过期发布选择清空；父版对比、键盘、390px 和减少动态效果。验证不操作生产环境。
