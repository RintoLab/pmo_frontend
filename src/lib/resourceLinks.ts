import { config } from '@/config'

function normalizeHostname(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/\.$/, '')
}

const allowedHosts = new Set(config.resourceLinkAllowedHosts.map(normalizeHostname))

/** 统一校验资源链接的来源；具体资源类型和路径交给各自的解析器。 */
export function parseInternalResourceLink(value: string): URL | null {
  // 拒绝 //host 和 /\host，避免把外部地址当作站内相对路径。
  const relative = /^\/(?![\\/])/.test(value)
  if (!relative && !/^(?:https?|rinto):\/\//i.test(value)) return null

  try {
    const url = new URL(value, 'https://internal.invalid')
    if (relative && url.origin !== 'https://internal.invalid') return null
    if (url.username || url.password) return null
    if (url.protocol === 'rinto:') return url
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (!relative && !allowedHosts.has(normalizeHostname(url.hostname))) return null
    return url
  } catch {
    return null
  }
}
