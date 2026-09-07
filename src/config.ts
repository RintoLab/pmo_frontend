const runtimeConfig = globalThis.__RINTO_CONFIG__

export const config = {
  apiBaseUrl: (runtimeConfig?.apiBaseUrl ?? '/api/v1').replace(/\/$/, ''),
  /** Phoenix socket endpoint（仅 websocket）。开发时由 Vite 代理到后端。 */
  socketUrl: runtimeConfig?.socketUrl ?? '/socket',
  /** HTTP(S) 资源链接只允许部署配置中明确列出的域名。 */
  resourceLinkAllowedHosts: runtimeConfig?.resourceLinkAllowedHosts ?? [],
} as const
