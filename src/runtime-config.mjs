// Shared by the nginx image's njs CLI, Vite and the browser. No ambient env reads.
function ipv4(host) {
  const parts = host.split('.')
  return parts.length === 4 && parts.every(p => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) <= 255)
}

function ipv6(host) {
  // URL.hostname returns IPv6 literals with brackets. Check 8 hextets,
  // accounting for one optional run of omitted zeroes and an IPv4 tail.
  const address = host.slice(1, -1).replace(/[^:]+$/, tail => ipv4(tail) ? '0:0' : tail)
  const halves = address.split('::')
  const groups = halves.flatMap(half => half ? half.split(':') : [])
  return groups.every(g => /^[\da-f]{1,4}$/.test(g)) &&
    ((halves.length === 1 && groups.length === 8) || (halves.length === 2 && groups.length < 8))
}

function normalizeHost(value) {
  if (typeof value === 'string') {
    const host = value.trim().toLowerCase().replace(/\.$/, '')
    if (host.startsWith('[') && host.endsWith(']') && ipv6(host)) return host
    if (host.length <= 253 && host.split('.').every(label =>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) &&
      (!/(?:^|\.)(?:\d+|0x[\da-f]*)$/.test(host) || ipv4(host))) return host
  }
  throw new Error('Invalid RESOURCE_LINK_ALLOWED_HOSTS hostname')
}

export function parseRuntimeConfig(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.resourceLinkAllowedHosts) ||
      Object.keys(data).some(k => k !== 'apiToken' && k !== 'resourceLinkAllowedHosts' && k !== 'sketchbookOrigin')) {
    throw new Error('Invalid browser config')
  }
  const apiToken = data.apiToken ?? ''
  if (typeof apiToken !== 'string' || /[^\x21-\x7e]/.test(apiToken) || data.apiToken === null) {
    throw new Error('Invalid browser API_TOKEN')
  }
  const preview = typeof data.sketchbookOrigin === 'string' && data.sketchbookOrigin
    ? { sketchbookOrigin: data.sketchbookOrigin } : {}
  return { ...preview, resourceLinkAllowedHosts: [...new Set(data.resourceLinkAllowedHosts.map(normalizeHost))], apiToken }
}

export function configFromEnv(env) {
  const hosts = env.RESOURCE_LINK_ALLOWED_HOSTS || ''
  return parseRuntimeConfig({
    resourceLinkAllowedHosts: hosts.trim() ? hosts.split(',').filter(host => host.trim()) : [],
    // Only the existing, explicitly browser-readable FRONTEND credential.
    apiToken: env.API_TOKEN || '',
    sketchbookOrigin: env.SKETCHBOOK_PREVIEW_ORIGIN,
  })
}
