## RINTO-191 · 技能库与单条来源核查

- 设计依据：RINTO-177 最后交接评论附的 `skill-library-list-v1.png`、`skill-menu-v4.png`、`skill-implementation-handoff.md`。前端基线 `c4d5be1`（含 RINTO-170 共用工作台菜单），后端契约核对 `pmo_backend@caaf441`（RINTO-187、`KNOWLEDGE_LIBRARY.md`）。
- `/skills` 保留三个库入口，不新增筛选。记录默认展示技能内容；`/skills/:id?source=:habit_id` 只读对照该技能已关联的一条来源；同一个菜单用于桌面和窄屏。选择和返回无写请求；只有原确认按钮触发 `skill.confirm`。
- 来源顺序和标记使用 Skill 详情的 `review_needed`，不按序号大小、归档状态或前端正文差异重新计算。History 中仅使用精确匹配覆盖序号的已确认正文。当前正文按 Habit 的 `current_revision_id` 定位；Skill 的 `latest_content_seq` 可能是待审或被拒绝提案的序号，并非正式指针，仍只在原覆盖资料区作为「最新版本」展示。
- Skill 来源项不含标题、正式指针、正文或归档信息。使用已有 Habit 管理详情读取这些信息，不另扫全库。来源条目、习惯列表及习惯面包屑统一使用正文首行摘要，无摘要时显示习惯 ID。列表保留行内 Markdown 样式（链接只显示文字），面包屑使用纯文本并最多显示前 80 个字符。习惯列表契约不返回修订主题，不为命名额外读取全库或逐条拉取详情。只在成功响应的两个正式正文均可定位时标注增删。历史正文不可定位时显示明确缺失（保留已知版本与可用正文）；请求失败另提供重试。仅归档为中性状态；不主张历史归档状态，不加入事实直连或核查写回。

### 复验

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm lint
pnpm test
CHROME_PATH=/path/to/chromium node scripts/check-workbench-topbar.mjs
CHROME_PATH=/path/to/chromium node scripts/check-knowledge-confirmation.mjs
CHROME_PATH=/path/to/chromium WORKBENCH_SCREENSHOTS=/existing/output-dir node scripts/check-skill-source-review.mjs
```

最后一项用独立的回环端口运行生产构建；固定 API 样本包含 v2/v3/v4 及待审 v5、仅归档、缺历史、503 重试和空状态，验证 1280×900 与 390×844 的布局、键盘抽屉和只读网络行为。样本仅用于测试，不进入运行时代码。
