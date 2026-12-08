## RINTO-188 · Fact / Habit 查看与审阅

- 设计：RINTO-166 `knowledge-four-views-v2.html`、`RINTO-166-decisions-v2.md`；其余沿用 `RINTO-166-detail-handoff.md`。前端基线为 RINTO-170 合入后的 `f65e9be`，API 对照 RINTO-187 `RINTO-187-web-knowledge.md` / `pmo_backend@0a298ae`。
- 入口：Fact `/facts?fact=<id>`，Habit `/habits/<id>`。有候选时默认精确定位 `review=<revision_id>`；`view=current` / `view=history` 切换正式内容和历史，返回列表保留筛选。两类「修订历史」均显示全部版本，按提交时间从新到旧并标注状态；进入候选才显示审批操作。已有 Fact `evidence=<revision_id>` 为只读书签，缺失目标不跳至另一修订。
- `revision.view` / `revision.compare`：读取指定快照，按 `base_revision_id` 精确读取前版。桌面候选左、前版右，可拖动分隔线或用方向键调整；窄屏默认候选，首次待审只有单栏。Habit 比较 `body`、`subject`、`applies_to`、`evidence`；`reference` 仅在「记录资料」。
- `revision.confirm` / `revision.reject`：写入页面中精确的记录及修订，确认同时传实时读取的正式指针（可为 `null`）。冲突或结果不明时重读原目标，不自动提交到新候选；归档不开放新决策。旧的序号确认和 RINTO-155 接口没有被替换，但这四页不调用它们。
- 「请求探索」（v2 取代 v1 的 `revision.request_exploration` 语义）：目标仅为 Fact/Habit 资源 ID，用户选择 Actor 并显式提交；默认指导读取最新提案和已确认内容。请求保持用户输入原文，模糊失败重试沿用同参幂等键，成功不改内容或审阅状态。不追踪投递、执行、回传或改写。

## 复验

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm lint
pnpm test
CHROME_PATH=/path/to/chromium node scripts/check-workbench-topbar.mjs
CHROME_PATH=/path/to/chromium WORKBENCH_SCREENSHOTS=/existing/output-dir node scripts/check-knowledge-confirmation.mjs
```

Chromium 回归用生产构建和随机回环端口运行隔离 API fixture，无真实通知。脚本断言 Fact/Habit 精确决定、历史直达、冲突、归档、Actor 筛选、取消/重试和资源级请求体，保存 1280×900 / 390×844 的页面截图。

此前的手工联调连接一次性真实后端沙箱，所用的知识 MCP 工具现已退役，联调脚本随之移除。上述浏览器回归只验证前端行为，不替代实服务联调，也不验证外部通知投递。
