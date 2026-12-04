import type { PrototypeFile, PrototypeSummary } from '@/api/worksetPrototypes'

/** A directory picker includes the selected root; the bundle is relative to that root. */
export function assetPath(file: File, directory: string) {
  const relative = file.webkitRelativePath?.split('/').slice(1).join('/') || file.name
  return directory ? `${directory}/${relative}` : relative
}

export function validPath(path: string) {
  return new TextEncoder().encode(path).length <= 512 && !/[%?#:\\]/.test(path) &&
    !Array.from(path).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) &&
    path.split('/').every(part => part !== '' && part !== '.' && part !== '..')
}

export function bundleError(files: File[], directory: string, saved?: PrototypeSummary) {
  if (!files.length) return 'prototypes.chooseFiles' as const
  if (files.length + (saved?.file_count ?? 0) > 200 || files.some(file => file.size > 2 * 1024 ** 2) ||
    files.reduce((n, f) => n + f.size, saved?.byte_size ?? 0) > 5 * 1024 ** 2) return 'prototypes.limits' as const
  const paths = files.map(file => assetPath(file, directory))
  if (!paths.every(validPath) || new Set(paths).size !== paths.length) return 'prototypes.badPaths' as const
  return null
}

/** Called after checking decoded sizes; chunking avoids spreading a multi-MiB argument list. */
export async function encodeBundle(files: File[], directory: string): Promise<PrototypeFile[]> {
  return Promise.all(files.map(async file => {
    const bytes = new Uint8Array(await file.arrayBuffer())
    let binary = ''
    for (let start = 0; start < bytes.length; start += 8192) binary += String.fromCharCode(...bytes.subarray(start, start + 8192))
    return { path: assetPath(file, directory), content_base64: btoa(binary) }
  }))
}

/** Backend owns site configuration. Never embed PMO itself, even on another port. */
export function isolatedGrant(value: unknown, parent: URL) {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    const loopback = (host: string) => host === '127.0.0.1' || host === 'localhost'
    if (url.username || url.password || url.hostname.replace(/\.$/, '') === parent.hostname.replace(/\.$/, '') ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && loopback(url.hostname) && loopback(parent.hostname)))) return null
    return value
  } catch { return null }
}
