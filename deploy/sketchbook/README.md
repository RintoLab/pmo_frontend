# 草稿本里的画本

草稿本目录位于 `/draft-books/:id`；引用使用 `rinto://draft_book/…`。草稿本文档仍沿用原有保存/修订机制。打开草稿本文档阅读页，有具名设计稿时会看到「画本」及各方案按钮。每版是一个**闭合的顶层 HTML 围栏**，标题写在围栏首行，例如：

````markdown
```html title="A · 清单"
<style>button { padding: 1em }</style>
<button onclick="this.textContent='已完成'">核对文案</button>
```
````

点方案即运行；切换、关闭、编辑或离开后，实例及其交互状态不保留。画本不写回原型中的操作。编辑预览、历史、普通文档仍用原有静态 Markdown 渲染器。

## 两个来源的配置

- **主站**：在前端 runtime env 设置 `SKETCHBOOK_PREVIEW_ORIGIN` 为受控的独立预览来源（精确 `scheme://host[:port]`，无路径或结尾 `/`）。缺失、不合法或可能共享 Cookie 域时，禁用按钮并提示；不会在主站运行代码。
- **预览站**：仅需 Node 24.2+，无第三方包。`PMO_ORIGIN=https://<主站域名> PORT=4174 node deploy/sketchbook/server.mjs`。仅监听 `127.0.0.1`，仅响应 `GET /`。正式环境需由管理员在**独立站点**终止 HTTPS，将该站点反代到此监听器。不要在 PMO 路径、同 hostname 的不同端口或可能收到 PMO Domain Cookie 的子域部署；不要把 PMO 配置、认证代理、API、WebSocket、其他应用或访问者上传内容挂在此站。前端还会保守地拒绝末两段域名相同的主机。
- 主站只向配置的确切 origin 的 iframe 发一个 `{type, html}` 消息，`html` 仅含选中块；不发文档、Cookie、token、URL 参数或 referrer。外框是受控引导页，有独立的 `frame-ancestors` 白名单并核对发送窗口和来源。设计稿只进入**内层 `sandbox="allow-scripts"`** 的不透明来源 iframe，禁同源、表单提交、弹窗和顶层导航。
- 只支持内联 JS/CSS 和 `data:` 图片，无远程脚本、CDN、API 或相对资源。预览站发 CSP 响应头，内层在稿件前再加更严格的 CSP。不改主站 CSP；如现有部署策略不允许嵌入该受控来源，保持禁用并交管理员评估。浏览器 sandbox/CSP 是权限与资源加载限制，不是操作系统级禁出网、CPU 限额或保密执行环境。域名、反代、托管与上线不在本次变更内。

## 本地复验（仅限独立测试库）

1. 按后端 `deploy/dev/README.md` 启动一次性 Compose 后端，确认是本任务的 `127.0.0.1:<port>`，不要指向生产或共享数据。设置 `API_PROXY_TARGET=http://127.0.0.1:<port>`、`API_TOKEN=<该测试实例的 actor token>`，仅在本机测试进程中导出。
2. 在前端根目录运行 `pnpm install --frozen-lockfile && pnpm build`；如需安装测试浏览器，运行 `pnpm exec playwright-core install chromium` 或设置 `CHROME_PATH` 指向本地 Chromium。
3. 运行 `node scripts/check-sketchbook.mjs`。脚本在测试库创建草稿本和普通文档，将 RINTO-108 原附件 `scripts/fixtures/workset-preview-demo.md` 原样存入，浏览器从真实 API 读取。脚本启动构建后的 PMO (`127.0.0.1`，`WEB_PORT` 默认 48173) 和独立运行器 (`localhost` 动态端口)，验证 A 计数、B 移列、A 重置、关闭、隔离、普通文档和未配置行为，结束时关闭两站。测试数据留在一次性数据库中，复验后按后端指南清理该实例。
4. 手工试用：在两个终端分别运行 `PMO_ORIGIN=http://127.0.0.1:5173 node deploy/sketchbook/server.mjs` 和 `SKETCHBOOK_PREVIEW_ORIGIN=http://localhost:4174 pnpm dev --host 127.0.0.1 --port 5173 --strictPort`（仅主站进程需要上一步的后端配置）。访问 `http://127.0.0.1:5173/worksets`，创建草稿本和文档，粘贴样稿并保存。点 A 勾选「核对文案」应从 0 变 1；点 B 并点击同名卡片应移入「已完成」；切回 A 应为 0。
