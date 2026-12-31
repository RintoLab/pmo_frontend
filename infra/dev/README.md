# PMO 前端开发

在宿主机的 Worktree 根目录运行 Vite，直接编辑 React 源码并使用热更新。无需构建 `dist`，也不需要启动 Sandbox Web 容器。

Node 版本见 [mise.toml](../../mise.toml)，应用配置见 [`.env.example`](../../.env.example)。使用 pnpm（参考版本 `11.18.0`）。

## 常用操作

| 操作 | 命令 |
| --- | --- |
| 按锁文件安装依赖 | `pnpm install --frozen-lockfile` |
| 启动开发服务 | `pnpm dev` |
| 指定回环地址和端口，端口占用时退出 | `pnpm dev --host 127.0.0.1 --port <端口> --strictPort` |
| 运行测试 | `pnpm test`，可追加测试文件路径 |
| 静态检查 | `pnpm lint` |
| 类型检查并构建静态制品 | `pnpm build` |

## 联调

安装依赖、构建和普通单测不需要后端。业务联调时，[Vite](../../vite.config.ts) 将 `/api` 和 `/socket` 转发给同一个 Phoenix 实例。附件不经过 Vite 代理，浏览器需要能访问后端签发的对象存储地址。

直接运行 `pnpm dev` 默认监听所有 IPv4 网卡。开发服务会向浏览器提供开发令牌，Host 校验和 CORS 不能阻止通过 IP 直连。只需本机或同机代理访问时，用上面的回环地址命令。

通过受信反向代理访问时，在启动进程中设置 Vite 的 `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS`，只添加当前前端的主机名（不含协议和端口）。代理需支持 WebSocket。

从实际入口核对页面渲染、热更新和业务 WebSocket。用 `/api/v1/actors/me` 与直连后端的结果对照；涉及附件时再验证签名上传和下载。
