// Sandbox Web entrypoint.
import { createReadStream } from 'node:fs'
import { lstat, readFile, realpath, stat } from 'node:fs/promises'
import { createServer, request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { isIP } from 'node:net'
import { extname, join, resolve as resolvePath, sep } from 'node:path'
import { pipeline } from 'node:stream'
import { parseEnv } from 'node:util'
import { configFromEnv } from '../../src/runtime-config.mjs'

function requireSetting(ok) {
  if (!ok) throw new Error('Invalid sandbox entry settings')
}

function parseOrigin(value) {
  requireSetting(typeof value === 'string' && value.length > 0)
  let url
  try {
    url = new URL(value)
  } catch {
    requireSetting(false)
  }
  requireSetting((url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value)
  return url
}

function parseUpstream(value) {
  requireSetting(typeof value === 'string' && value.length > 0)
  let url
  try {
    url = new URL(value)
  } catch {
    requireSetting(false)
  }
  requireSetting(
    (url.protocol === 'http:' || url.protocol === 'https:') &&
      !url.username &&
      !url.password &&
      (url.pathname === '/' || url.pathname === '') &&
      !url.search &&
      !url.hash,
  )
  const hostname = url.hostname.startsWith('[') ? url.hostname.slice(1, -1) : url.hostname
  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80
  return { protocol: url.protocol, hostname, port, host: url.host }
}

function address(ip) {
  return ip?.startsWith('::ffff:') && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip
}

const mimeTypes = new Map(
  Object.entries({
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.xml': 'application/xml; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.avif': 'image/avif',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.wasm': 'application/wasm',
    '.pdf': 'application/pdf',
  }),
)

function insideRoot(real, root) {
  return real === root || real.startsWith(root + sep)
}

async function prepareDist(dist) {
  const root = await realpath(dist)
  const indexReal = await realpath(join(root, 'index.html')).catch(() => null)
  const indexStat = indexReal && insideRoot(indexReal, root) ? await stat(indexReal).catch(() => null) : null
  requireSetting(Boolean(indexStat?.isFile()))
  return root
}

async function resolveDistTarget(decoded, root) {
  let current = root
  for (const part of decoded.split('/').filter(Boolean)) {
    const next = join(current, part)
    let entryInfo
    try {
      entryInfo = await lstat(next)
    } catch (err) {
      if (err?.code === 'ENOENT' || err?.code === 'ENOTDIR') return { kind: 'missing' }
      return { kind: 'blocked' }
    }
    if (entryInfo.isSymbolicLink()) {
      const real = await realpath(next).catch(() => null)
      if (!real || !insideRoot(real, root)) return { kind: 'blocked' }
      current = real
    } else {
      current = next
    }
  }
  const info = await stat(current).catch(() => null)
  if (info?.isFile()) return { kind: 'file', real: current, isDirIndex: false }
  if (info?.isDirectory()) {
    const indexNext = join(current, 'index.html')
    const indexReal = await realpath(indexNext).catch(() => null)
    if (!indexReal) {
      const existsOnDisk = await lstat(indexNext).then(() => true, () => false)
      return existsOnDisk ? { kind: 'blocked' } : { kind: 'missing' }
    }
    if (!insideRoot(indexReal, root)) return { kind: 'blocked' }
    const indexInfo = await stat(indexReal).catch(() => null)
    return indexInfo?.isFile() ? { kind: 'file', real: indexReal, isDirIndex: true } : { kind: 'blocked' }
  }
  return { kind: 'blocked' }
}

function pathOf(url) {
  if (typeof url !== 'string') return null
  const raw = url.split('?', 1)[0]
  if (!raw.startsWith('/') || raw.includes('//') || url.includes('#')) return null
  try {
    const parts = raw.split('/')
    const decodedParts = ['']
    for (let i = 1; i < parts.length; i++) {
      const decoded = decodeURIComponent(parts[i])
      if (/[/\\%?#\p{Cc}]/u.test(decoded) || decoded.startsWith('.')) return null
      decodedParts.push(decoded)
    }
    return decodedParts.join('/')
  } catch {
    return null
  }
}

function finish(res, status) {
  if (res.headersSent) return res.destroy()
  res.writeHead(status).end()
}

async function staticFile(req, res, path, root) {
  if (!['GET', 'HEAD'].includes(req.method)) return finish(res, 405)
  if (path === '/api' || path.startsWith('/api/') || path === '/socket' || path.startsWith('/socket/')) {
    return finish(res, 404)
  }
  const candidate = resolvePath(root, '.' + path)
  if (!insideRoot(candidate, root)) return finish(res, 400)

  let targetFile = null
  let ext = '.html'
  if (path !== '/') {
    const resolved = await resolveDistTarget(path, root)
    if (resolved.kind === 'blocked') return finish(res, 404)
    if (resolved.kind === 'file') {
      targetFile = resolved.real
      ext = resolved.isDirIndex ? '.html' : extname(candidate) || extname(targetFile)
    }
  }

  if (!targetFile) {
    // Match production Nginx: missing files under /assets(/...) or /runtime-config.js return 404;
    // all other routes fall back to /index.html for SPA navigation.
    if (path === '/assets' || path.startsWith('/assets/') || path === '/runtime-config.js') {
      return finish(res, 404)
    }
    const indexReal = await realpath(join(root, 'index.html')).catch(() => null)
    if (!indexReal || !insideRoot(indexReal, root)) return finish(res, 404)
    const indexInfo = await stat(indexReal).catch(() => null)
    if (!indexInfo?.isFile()) return finish(res, 404)
    targetFile = indexReal
    ext = '.html'
  }

  const mime = mimeTypes.get(ext.toLowerCase()) ?? 'application/octet-stream'
  res.setHeader('Content-Type', mime)
  if (req.method === 'HEAD') return res.end()
  pipeline(createReadStream(targetFile), res, () => {})
}

function hasPresignedSignature(url) {
  const idx = url.indexOf('?')
  if (idx === -1) return false
  const query = new URLSearchParams(url.slice(idx + 1))
  return Boolean(query.get('X-Amz-Signature') || query.get('AWSAccessKeyId'))
}

function objectRoute(req, res, path, settings) {
  const { headers } = req
  if (headers.origin !== undefined && headers.origin !== settings.web) return finish(res, 403)
  const prefix = `/${settings.bucket}/`
  if (!path.startsWith(prefix) || path.length <= prefix.length) return finish(res, 404)

  if (req.method === 'OPTIONS') {
    if (headers.origin !== settings.web) return finish(res, 403)
    const reqMethod = headers['access-control-request-method']?.toUpperCase()
    if (!['GET', 'HEAD', 'PUT', 'POST'].includes(reqMethod)) return finish(res, 403)
    const requested =
      headers['access-control-request-headers']
        ?.toLowerCase()
        .split(',')
        .map(h => h.trim())
        .filter(Boolean) ?? []
    if (requested.includes('authorization')) return finish(res, 403)
    res.setHeader('Access-Control-Allow-Origin', settings.web)
    res.setHeader('Access-Control-Allow-Methods', reqMethod)
    if (requested.length) res.setHeader('Access-Control-Allow-Headers', requested.join(', '))
    res.setHeader('Vary', 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers')
    return finish(res, 204)
  }

  if (!['GET', 'HEAD', 'PUT', 'POST'].includes(req.method)) return finish(res, 405)
  if (headers.authorization) return finish(res, 403)
  if (req.method !== 'POST' && !hasPresignedSignature(req.url)) return finish(res, 403)

  if (headers.origin === settings.web) {
    res.setHeader('Access-Control-Allow-Origin', settings.web)
    res.setHeader('Vary', 'Origin')
  }
  proxy(req, res, settings.storage, true, path)
}

function select(headers, names, allowAmzPrefix = false) {
  const hop = headers.connection?.toLowerCase().split(',').map(h => h.trim()) ?? []
  const out = {}
  for (const h of names) {
    if (!hop.includes(h) && headers[h] !== undefined) out[h] = headers[h]
  }
  if (allowAmzPrefix) {
    for (const [k, v] of Object.entries(headers)) {
      if (k.startsWith('x-amz-') && !hop.includes(k) && v !== undefined) out[k] = v
    }
  }
  return out
}

const apiRequestHeaders = [
  'accept',
  'accept-language',
  'authorization',
  'content-type',
  'content-length',
  'if-match',
  'if-none-match',
  'if-modified-since',
  'origin',
  'idempotency-key',
  'range',
  'last-event-id',
]

const storageRequestHeaders = [
  'accept',
  'content-type',
  'content-length',
  'content-md5',
  'cache-control',
  'content-disposition',
  'if-match',
  'if-none-match',
  'if-modified-since',
  'if-unmodified-since',
  'range',
]

const responseHeaders = [
  'content-type',
  'content-length',
  'content-encoding',
  'content-disposition',
  'content-range',
  'accept-ranges',
  'etag',
  'retry-after',
  'last-modified',
]

function requestUpstream(upstream, options) {
  const transport = upstream.protocol === 'https:' ? httpsRequest : httpRequest
  return transport({
    hostname: upstream.hostname,
    port: upstream.port,
    agent: false,
    ...options,
  })
}

function upstreamTarget(rawUrl, decodedPath, storage) {
  if (storage) return rawUrl
  const queryIndex = rawUrl.indexOf('?')
  const rawQuery = queryIndex === -1 ? '' : rawUrl.slice(queryIndex)
  return decodedPath.split('/').map(encodeURIComponent).join('/') + rawQuery
}

function proxy(req, res, upstream, storage, decodedPath = '/') {
  const headers = storage
    ? select(req.headers, storageRequestHeaders, true)
    : select(req.headers, apiRequestHeaders)
  headers.host = storage ? req.headers.host : upstream.host
  const out = requestUpstream(upstream, {
    method: req.method,
    path: upstreamTarget(req.url, decodedPath, storage),
    headers,
  })
  const fail = code => {
    out.destroy()
    if (!res.writableEnded) finish(res, code)
  }
  out.on('error', () => fail(502))
  const deadline = setTimeout(() => fail(504), upstream.timeout)
  out.once('socket', socket => socket.once('connect', () => clearTimeout(deadline)))
  out.once('close', () => clearTimeout(deadline))
  out.setTimeout(upstream.timeout, () => fail(504))
  res.on('close', () => out.destroy())
  out.on('response', reply => {
    const code = reply.statusCode
    if (code >= 300 && code < 400 && code !== 304) return fail(502)
    if (storage && reply.headers['cache-control']) {
      res.setHeader('Cache-Control', reply.headers['cache-control'])
    }
    res.writeHead(code, select(reply.headers, responseHeaders))
    pipeline(reply, res, () => {})
  })
  out.on('upgrade', (_, socket) => {
    socket.destroy()
    fail(502)
  })
  req.pipe(out)
}

function reject(socket, code) {
  if (socket.destroyed || socket.writableEnded) return
  socket.end(`HTTP/1.1 ${code} Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
}

function socketRoute(req, client, head, settings) {
  client.on('error', () => client.destroy())
  const { headers } = req
  const host = headers.host?.toLowerCase()
  if (!admitted(req, settings) || host !== settings.webHost || (headers.origin !== undefined && headers.origin !== settings.web)) {
    return reject(client, 403)
  }
  const path = pathOf(req.url)
  if (
    req.method !== 'GET' ||
    path !== '/socket/websocket' ||
    headers.upgrade?.toLowerCase() !== 'websocket' ||
    headers['sec-websocket-version'] !== '13' ||
    !/^[a-zA-Z0-9+/]{22}==$/.test(headers['sec-websocket-key']) ||
    headers['transfer-encoding'] ||
    headers['content-length']
  ) {
    return reject(client, 400)
  }
  const out = requestUpstream(settings.api, {
    path: upstreamTarget(req.url, path, false),
    headers: {
      host: settings.api.host,
      connection: 'Upgrade',
      upgrade: 'websocket',
      origin: headers.origin ?? settings.web,
      'sec-websocket-key': headers['sec-websocket-key'],
      'sec-websocket-version': '13',
    },
  })
  let peer
  const close = () => {
    out.destroy()
    peer?.destroy()
    client.destroy()
  }
  client.on('close', close)
  out.on('error', () => (peer ? close() : reject(client, 502)))
  const deadline = setTimeout(() => {
    reject(client, 504)
    out.destroy()
  }, 15_000)
  out.once('close', () => clearTimeout(deadline))
  out.on('response', reply => {
    clearTimeout(deadline)
    reject(client, reply.statusCode >= 400 ? reply.statusCode : 502)
    reply.destroy()
  })
  out.on('upgrade', (reply, socket, first) => {
    clearTimeout(deadline)
    peer = socket
    const accept = reply.headers['sec-websocket-accept']
    if (
      reply.statusCode !== 101 ||
      reply.headers.upgrade?.toLowerCase() !== 'websocket' ||
      !/^[a-zA-Z0-9+/]{27}=$/.test(accept)
    ) {
      return close()
    }
    socket.on('error', close).on('close', close).setTimeout(120_000, close)
    client.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    )
    if (first.length) client.write(first)
    if (head.length) socket.write(head)
    client.pipe(socket).pipe(client)
  })
  out.end()
}

function admitted(req, settings) {
  if (settings.peers && !settings.peers.has(address(req.socket.remoteAddress))) return false
  return [
    'host',
    'origin',
    'authorization',
    'content-type',
    'if-none-match',
    'sec-websocket-key',
    'idempotency-key',
  ].every(h => (req.headersDistinct[h]?.length ?? 0) <= 1)
}

function mergeEnv(fileEnv, runtimeEnv) {
  const merged = { ...fileEnv }
  for (const [key, value] of Object.entries(runtimeEnv)) {
    if (value !== undefined && (value !== '' || !(key in fileEnv))) {
      merged[key] = value
    }
  }
  return merged
}

export async function createEntry(env = process.env, frontend, dist = 'dist', resolve, timeout = 60_000) {
  requireSetting(env && typeof env === 'object')
  const merged = typeof frontend === 'string' ? mergeEnv(parseEnv(frontend), env) : env

  const webUrl = parseOrigin(merged.WEB_ORIGIN)
  const web = webUrl.origin
  const webHost = webUrl.host

  const s3Raw = merged.S3_ORIGIN?.trim() || ''
  const s3Url = s3Raw ? parseOrigin(s3Raw) : null
  const storageHost = s3Url ? s3Url.host : null
  if (storageHost) requireSetting(storageHost !== webHost)

  const bucket = merged.S3_BUCKET?.trim() || ''
  if (storageHost || bucket) {
    requireSetting(
      /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) && !bucket.includes('..') && !isIP(bucket),
    )
  }

  const rawPeers = merged.TRUSTED_PROXY_IPS?.trim() || ''
  let peers = null
  if (rawPeers) {
    const list = rawPeers.split(',').map(ip => address(ip.trim())).filter(Boolean)
    requireSetting(list.length > 0 && list.every(ip => isIP(ip) !== 0))
    peers = new Set(list)
  }

  const config = configFromEnv(merged)
  if (config.sketchbookOrigin) {
    const sketchUrl = parseOrigin(config.sketchbookOrigin)
    requireSetting(sketchUrl.origin !== web && (!s3Url || sketchUrl.origin !== s3Url.origin))
  }
  const json = JSON.stringify(config)
  const root = await prepareDist(dist)

  const apiBase = parseUpstream(merged.API_UPSTREAM || 'http://api:4000')
  const storageBase = parseUpstream(merged.S3_UPSTREAM || 'http://minio:9000')
  const api = {
    ...apiBase,
    ...(resolve ? await resolve(apiBase.hostname, apiBase.port) : null),
    timeout,
  }
  const storage =
    storageHost || resolve
      ? {
          ...storageBase,
          ...(resolve ? await resolve(storageBase.hostname, storageBase.port) : null),
          timeout,
        }
      : null
  requireSetting(Boolean(api.hostname) && (!storageHost || Boolean(storage?.hostname)))

  const settings = { web, webHost, storageHost, peers, bucket, api, storage }
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'same-origin')
    req.on('error', () => res.destroy())
    const path = pathOf(req.url)
    if (path === '/healthz' && ['GET', 'HEAD'].includes(req.method)) return finish(res, 204)
    if (!admitted(req, settings)) return finish(res, 403)
    const host = req.headers.host?.toLowerCase()
    const source = req.headers.origin
    if (!path) return finish(res, 400)
    if (storageHost && host === storageHost) return objectRoute(req, res, path, settings)
    if (host !== webHost || (source !== undefined && source !== web)) return finish(res, 403)
    if (path === '/config.json' || path.startsWith('/api/v1/')) {
      const site = req.headers['sec-fetch-site']
      if (site && site !== 'same-origin' && site !== 'none') return finish(res, 403)
      if (path === '/config.json') {
        if (!['GET', 'HEAD'].includes(req.method)) return finish(res, 405)
        res.setHeader('Content-Type', 'application/json')
        return req.method === 'HEAD' ? res.end() : res.end(json)
      }
      if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return finish(res, 405)
      return proxy(req, res, settings.api, false, path)
    }
    staticFile(req, res, path, root).catch(() => finish(res, 500))
  })
  server.on('upgrade', (req, socket, head) => socketRoute(req, socket, head, settings))
  return server
}

if (import.meta.main) {
  try {
    let frontend
    try {
      frontend = await readFile('/run/pmo/frontend.env', 'utf8')
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err
    }
    const server = await createEntry(process.env, frontend, 'dist')
    server.on('error', () => {
      console.error('Sandbox Web listener unavailable')
      process.exitCode = 1
    })
    server.listen(8080, '0.0.0.0')
  } catch (err) {
    console.error('Sandbox Web startup failed:', err instanceof Error ? err.message : String(err))
    process.exitCode = 1
  }
}
