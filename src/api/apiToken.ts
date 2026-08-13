/**
 * 构建时注入的后端 API Bearer token。
 *
 * 开发环境从 .env / .env.local 读取，生产构建从 .env.production.local
 * 或构建命令的 VITE_API_TOKEN 环境变量读取。Vite 会将其固化到产物中。
 */
const apiToken: string = import.meta.env.VITE_API_TOKEN ?? ''

export function getApiToken(): string {
  return apiToken
}
