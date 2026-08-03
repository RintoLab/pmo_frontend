export const config = {
  apiBaseUrl: (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/$/, ''),
  apiToken: import.meta.env.VITE_API_TOKEN ?? '',
  /** Phoenix socket endpoint（仅 websocket）。开发时由 Vite 代理到后端。 */
  socketUrl: import.meta.env.VITE_SOCKET_URL ?? '/socket',
} as const
