# 05 · 文档工作台

路由 `/documents/:docId`，实现在 `src/pages/documents/DocumentPage.tsx`（~3.1k 行，
全站最重的页面）与 `src/components/docs/`、`src/components/chat/`。

本篇描述**当前实现**，不是愿景。

## 布局

`/documents/:id` 是 full-bleed 页面：占满 AppShell 剩余视口，**页面本身不滚**，
正文列与侧栏各自独立滚动。这样避免侧栏底部按钮掉出可视区。

```
┌────────────────────────────────────────────────────────────┐
│ PageHeader  标题 · 项目 · 状态       [阅读|历史] [批注] [⚙] [⋯] │
├──────────────────────────────────┬─────────────────────────┤
│ 提案栏（有 live 提案时 sticky）      │                         │
│ ┌──────────────────────────────┐ │   批注侧栏               │
│ │ article.doc-reader            │ │   AnnotationSidebar     │
│ │  ▏block（左侧提案标记）        │ │   xl: 22rem 固定宽       │
│ │    <mark> 批注高亮             │ │   窄屏：转为下方         │
│ └──────────────────────────────┘ │   min(26rem, 46vh) 横条  │
│ 定稿引导条（draft 时）             │                         │
└──────────────────────────────────┴─────────────────────────┘
                                        ↘ 右下角 FloatingConversationWindow
```

`xl` 断点以下批注侧栏落到正文下方；话题窗口在任何断点都是右下角浮层。

## 顶栏

| 控件 | 条件 | 行为 |
|---|---|---|
| 阅读 / 历史 切换 | 始终 | `Mode = 'read' \| 'history'`，role=tablist |
| 批注开关 | `read` 且有正文 | 切掉高亮同时清空当前聚焦批注 |
| 让 AI 通读 | `read` + `!demo` + 未归档 | 打开文档多选弹层，`POST /reviews` 发起整体评审；在飞时按钮转 pending，连点不重复发 |
| 阅读设置 ⚙ | 始终 | 见下方「阅读设置」 |
| 文档动作 ⋯ | `formal` + 未归档 + 拆解状态已就绪 | 发起 / 重试拆解、落库 |

## 阅读模式

### Block 渲染

正文来自 `documentBlocks(detail)`（按 `position` 排序）。每个 block：

- 外层 `div[data-block-id]`，便于 `scrollIntoView` 定位。
- `<TextHighlight>` 负责把批注锚点渲染成 `<mark data-ann-mark>`，
  重算 key 包含 block 内容与全部 mark 的 className，内容变了就重建高亮。
- `<BlockView>` 渲染 markdown 片段：`InlineMarkdown` + shiki 代码高亮 + `MermaidBlock`。

### 批注高亮的交互

- **点击 mark**：聚焦该批注并把侧栏卡片滚进视野。
- **重叠批注**：同一段文字被多条批注覆盖时，反复点击**循环切换**；
  当只有一条且已聚焦时，再点取消聚焦。
- **拖拽 mark**：**按住 Shift 才进入拖拽模式**（`doc-reader--annotation-drag`）。
  非拖拽模式下 `dragstart` 会被 `preventDefault` 掉，避免误拖选中文字。
  拖到右下角话题窗口即以该批注为引用开新话题。
- 拖拽 payload 见 `src/lib/annotationDrag.ts`，带 `preview` 文本便于放下时显示。

### 划选建批注

划选文字弹 `SelectionActionMenu`：四个意图按钮，**支持数字键 1–4**
（`1` 赞同 / `2` 评论 / `3` 反对 / `4` 删除建议），选中已有批注时多出第 5 项「删除批注」。
菜单靠一个隐藏 input 持焦来接键盘，Esc 关闭。

选好意图后进 `SelectionComposer` 写正文。注意：**`kind` 只影响 UI 呈现，
后端不存这个字段**，读回来一律是 `comment`（见 [01](01-domain-model.md#2-批注-annotation)）。

### 批注侧栏 AnnotationSidebar

三种视图 `SidebarView = 'annotations' | 'conversations' | 'detail'`，
但**只有 `annotations` 留在侧栏**，`conversations` / `detail` 都渲染进右下角浮动窗口。

侧栏每张卡片支持：确认 / 取消确认、人类回复、**让 AI 回复**、删除回复、删除批注、
跳到讨论过它的话题。AI 回复是异步的，卡片上用 `aiReplyingIds` 显示 pending、
`aiReplyErrors` 显示失败原因，完成信号来自 `document:{id}` 频道的 `annotation_reply`。

**AI 批注就是普通批注**：同一个 `annotation_actor` 角色、同一条写入路径，
人一样确认、一样删，靠 `actor_id` 区分作者头像。整体验评（让 AI 通读）
落下的批注不做「AI 建议」式次等区块。

**「本次评审的 N 条」临时分组**：整体验评完成时，侧栏顶部出现一个过滤 chip，
只显示这批新增的批注（按评审前后列表差分，页面内存，切文档即清），
让人一批一批看完，而不是混进已有列表找不着。退出分组后一切照旧。
侧栏空态也给一个「让 AI 通读」入口（冷启动最自然的方式）。

**整体验评交互要点**（端点见 [03](03-rest-api.md#整体评审让-ai-通读)）：

- 默认当前篇，可再勾几篇一起评，上限 8 篇在选择器里就挡住
- 完成后按每篇的 `document_review` 事件提示：`count: 0` 是「这篇没找出问题」，不是失败
- 评审完成**不自动滚动、不自动展开**任何一条
- `no_annotation_actor` 引导去设置页（与「让 AI 回复」同一角色）

从话题跳到批注时会记住来路（`returnToTopic` / `entryAnnotationId`），
提供「回到话题」返回按钮。

### 提案呈现

- **提案栏**（正文列顶部 sticky，仅当存在 `live` 提案）：
  「N 处改动」点击滚到第一个改动 block；「N 处争用」点击直接打开该 block 的裁决；
  右侧「审阅」打开完整 `ProposalReviewDialog`。
- **Block 左侧竖标记**：蓝色 = 有改动，红色 + 数字 = 争用中。点击打开该 block 的审阅。

`ProposalReviewDialog` 承担对比提案、裁决竞争版本、带提案引用开裁决话题，
以及**按 block 勾选改动 + 勾选本次要确认的批注 → commit** 创建新修订。
改一篇就用它，照常可用。

**跨文档审核界面（话题的工作集）**：话题详情头部有「审阅并提交」按钮，
打开按文档分组的工作集弹层（`GET /conversations/{id}/proposals`）——
一次讨论改几篇，就一起审、一起提交（`POST /commits`，一个事务写 N 个 revision）：

- 文档顺序 = 讨论发生顺序；`contended` 的行不可勾选，只有「去裁决」
  （本篇打开现有裁决视图，别的篇跳到那篇的工作台）
- 「本次解决的批注」按文档分组勾选，只在那篇的条目里勾
- 失败整批回滚，错误横幅用 `details.document_id` 说出是哪一篇出的错
- 不造「提交批次」实体：成功后每篇各多一个 revision，仅此而已

### 定稿引导

`draft` + 未归档时，正文下方常驻一条引导卡，点「定稿」二次确认后调
`POST /documents/:id/formalize`。

### 拆解与落库

只在 `formal` + 未归档 + 拆解状态已加载时出现在 ⋯ 菜单里。页面顶部会按情况显示告警：

| 情况 | 提示 |
|---|---|
| 已有拆解结果 | 「已拆解过」+ 链到结果文档 |
| 未配置 `decomposition_actor` | 告警 + 链到 `/settings/actors` |
| 落库时文档非 formal | `docs.file.notFormal` |
| 文档已 applied | `docs.file.alreadyApplied` |
| `no_chunks` / `task_before_chunk` | 对应文案 |
| 其他校验错误 | 指出出错的 chunk |

拆解过程输出通过 `document:{id}` 的 `decomposition_output` 逐段追加。
**中途进入页面拿不到之前的输出**（不回放），但状态行可由
`GET /documents/:id/decomposition` 补齐。

## 历史模式

一个简单的修订列表：标题、时间、`change_summary`，第一条打「最新」徽标。

**编号 diff 尚未接入**——`src/lib/docDiff.ts` 与 `DiffView` 已实现并有测试，
但历史视图目前只列修订，不渲染 diff。见 [10-gaps.md](10-gaps.md)。

## 话题：右下角浮动窗口

`FloatingConversationWindow` 是**全站统一**的浮动话题窗（也用于 `ChatWindow`），
不是文档页专属。

- 收起时只留右下角操作条；展开时放大成宽屏浮层并盖一层 `bg-black/25` 遮罩。
- **Esc 收起**（仅在展开态监听）；`open` 关掉时自动取消展开。
- 文档页额外接收批注拖拽 `onDropRefs`：放下即以这些批注为 refs 新建话题。
- 打开窗口时若侧栏正停在 `annotations`，自动切到 `conversations`。

窗口内两态：话题列表（`ConversationList`，带等待应答数徽标）与
话题详情（`ConversationDetail`，含流式消息、pending UI 应答、
模型选择、附件、@资源引用、改名）。

> **与旧 UI 规格的冲突**：`docs/_legacy/ui-document-workspace.md` §6 写明
> 「明确不要做 → 屏幕角落的悬浮卡片列」。当前实现选择了相反方案。
> 以本篇为准。

## 阅读设置

`ReaderSettings` 持久化到 localStorage（`src/lib/docReaderSettings.ts`），
非法内容一律回落默认值：

| 项 | 取值 | 默认 |
|---|---|---|
| 正文字体 / 标题字体 | `docFonts.ts` 注册表 | `theme`（跟随主题） |
| 正文字号 | 12–28 px，step 0.5 | 15 |
| 标题字号基准 | 同上，h1–h6 按倍率缩放 | 15 |
| 代码块主题 | shiki 主题，`auto` = 跟随应用主题配套 | `auto` |
| Mermaid 主题 | 同上 | `auto` |

段落 / 列表 / 表格 / 代码都以 `em` 相对正文字号缩放，所以调一个数就整体缩放。
`boundAppThemeId` 记录覆盖值绑定在哪个应用主题上——**全局换主题时，
之前的代码 / 图表覆盖会自动失效**，这也是 `DocReaderSettingsProvider`
挂在 AppShell 而非文档页的原因。

## Demo 模式

`isDemoAnnotationDoc(docId)` 为真时（`/demo/annotations`），
批注与文档详情走 `src/api/mock/`，不落库，页面顶部挂 info 横幅，
提案 / 拆解 / 落库等真实能力全部隐藏。
