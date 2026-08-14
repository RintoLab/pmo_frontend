/** 从生成的运行时配置读取临时使用的后端 API Bearer token。 */
export function getApiToken(): string {
  return globalThis.__RINTO_CONFIG__?.apiToken ?? ''
}
