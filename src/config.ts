export const config = {
  apiBaseUrl: (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/$/, ''),
  apiToken: import.meta.env.VITE_API_TOKEN ?? '',
} as const
