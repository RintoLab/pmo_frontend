// Sandbox only. TLS and visitor admission belong to the trusted ingress.
import { lookup } from 'node:dns/promises'
import { createReadStream } from 'node:fs'
import { readFile, readdir, realpath } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import { isIP } from 'node:net'
import { extname, join } from 'node:path'
import { pipeline } from 'node:stream'
import { parseEnv } from 'node:util'
import { configFromEnv } from '../../src/runtime-config.mjs'

function requireSetting(ok) {
  if (!ok) throw new Error('Invalid sandbox entry settings')
}

function origin(value) {
  const url = new URL(value)
  requireSetting(url.protocol === 'https:' && url.origin === value && !url.port &&
    url.hostname.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))
  return url.hostname
}

function address(ip) {
  return ip?.startsWith('::ffff:') && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip
}

// Pin one destination per service for this process. Recreate Web after changing
// the upstream containers; never resolve user-controlled Hosts or follow redirects.
async function target(name, port) {
  const answers = await lookup(name, { all: true })
  requireSetting(answers.length === 1)
  const hostname = answers[0].address
  // The operator must also check actual network and container ownership.
  requireSetting(/^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.|f[cd][\da-f]{2}:)/i.test(hostname))
  return { hostname, port, host: `${name}:${port}` }
}

const types = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
}))
const pages = /^\/(?:r|requirements|demo|documents|habits|skills|worksets|draft-books|reviews|facts|planning|calendar|conversations|sessions|notifications|settings)(?:\/|$)/
const uuid = '[\\da-f]{8}-(?:[\\da-f]{4}-){3}[\\da-f]{12}'
const casePage = new RegExp(`^/cases(?:/${uuid})?/?$`, 'i')
const caseMark = new RegExp(`^/api/v1/cases/${uuid}/pending-delete$`, 'i')

// Only regular files from the read-only build, never a filesystem path from HTTP.
async function assets(dist) {
  const root = await realpath(dist)
  const files = new Map()
  async function scan(dir, prefix) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue
      const path = `${prefix}/${entry.name}`
      const file = join(dir, entry.name)
      requireSetting(!entry.isSymbolicLink() && path !== '/config.json' && path !== '/runtime-config.js')
      if (entry.isDirectory()) await scan(file, path)
      const mime = types.get(extname(path))
      if (entry.isFile() && mime && (path === '/index.html' || path.startsWith('/assets/') ||
          path === '/favicon.svg' || path === '/icons.svg')) files.set(path, { file, mime })
    }
  }
  await scan(root, '')
  requireSetting(files.has('/index.html'))
  return files
}

function pathOf(url) {
  const raw = url.split('?', 1)[0]
  if (!raw.startsWith('/') || raw.includes('//') || url.includes('#')) return null
  try {
    for (const part of raw.split('/')) {
      const decoded = decodeURIComponent(part)
      if (/[/\\%?#\p{Cc}]/u.test(decoded) || decoded.startsWith('.')) return null
    }
    return raw
  } catch {
    return null
  }
}

function finish(res, status) {
  if (res.headersSent) return res.destroy()
  res.writeHead(status).end()
}

function staticFile(req, res, path, files) {
  if (!['GET', 'HEAD'].includes(req.method)) return finish(res, 405)
  const navigation = req.headers.accept?.includes('text/html') &&
    (!req.headers['sec-fetch-mode'] || req.headers['sec-fetch-mode'] === 'navigate')
  const file = files.get(path) ?? (path === '/' || (navigation && (pages.test(path) || casePage.test(path))) ? files.get('/index.html') : null)
  if (!file) return finish(res, 404)
  res.setHeader('Content-Type', file.mime)
  if (req.method === 'HEAD') return res.end()
  pipeline(createReadStream(file.file), res, () => {})
}

const key = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}(?:\.[a-z0-9_+-]+)?$/i
const signatureFields = ['X-Amz-Algorithm', 'X-Amz-Credential', 'X-Amz-Date', 'X-Amz-Expires', 'X-Amz-SignedHeaders', 'X-Amz-Signature']
const overrides = ['response-cache-control', 'response-content-disposition', 'response-content-type']

// Inspect a copy, not the request target sent upstream. Only MinIO verifies SigV4.
function signed(req, method) {
  const query = new URLSearchParams(req.url.slice(req.url.indexOf('?') + 1))
  const fields = method === 'GET' ? [...signatureFields, ...overrides] : signatureFields
  if (query.size !== fields.length || !fields.every(name => query.get(name))) return false
  const names = query.get('X-Amz-SignedHeaders')
  if (method === 'GET') return names === 'host' && query.get('response-cache-control') === 'private, no-store' &&
    query.get('response-content-disposition') === 'attachment'
  if (!req.headers['content-type']) return false
  return req.headers['if-none-match'] === undefined ? names === 'content-type;host' :
    req.headers['if-none-match'] === '*' && names === 'content-type;host;if-none-match'
}

function objectRoute(req, res, path, settings) {
  const { headers } = req
  if (headers.origin !== settings.web) return finish(res, 403)
  const [, bucket, prefix, id, extra] = path.split('/')
  const method = prefix === 'attachment-uploads' ? 'PUT' : prefix === 'attachments' ? 'GET' : null
  if (bucket !== settings.bucket || !method || !key.test(id) || extra !== undefined) return finish(res, 404)
  if (req.method === 'OPTIONS') {
    const allowed = method === 'PUT' ? ['content-type', 'if-none-match'] : []
    const requested = headers['access-control-request-headers']?.toLowerCase().split(',').map(h => h.trim()) ?? []
    if (headers['access-control-request-method'] !== method || requested.some(h => !allowed.includes(h))) return finish(res, 403)
    res.setHeader('Access-Control-Allow-Origin', settings.web)
    res.setHeader('Access-Control-Allow-Methods', method)
    if (requested.length) res.setHeader('Access-Control-Allow-Headers', requested.join(', '))
    res.setHeader('Vary', 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers')
    return finish(res, 204)
  }
  if (req.method !== method) return finish(res, 405)
  res.setHeader('Access-Control-Allow-Origin', settings.web)
  res.setHeader('Vary', 'Origin')
  if (headers.authorization || Object.keys(headers).some(h => h.startsWith('x-amz-')) || !signed(req, method)) return finish(res, 403)
  proxy(req, res, settings.storage, true)
}

function select(headers, names) {
  const hop = headers.connection?.toLowerCase().split(',').map(h => h.trim()) ?? []
  return Object.fromEntries(names.filter(h => !hop.includes(h) && headers[h] !== undefined).map(h => [h, headers[h]]))
}

const responseHeaders = ['content-type', 'content-length', 'content-disposition', 'content-range', 'etag', 'retry-after', 'last-modified']

function proxy(req, res, upstream, storage, allowIdempotencyKey = false) {
  const names = storage ? ['content-type', 'content-length', 'if-none-match'] :
    ['accept', 'authorization', 'content-type', 'content-length', 'if-match', 'if-none-match', 'origin']
  if (allowIdempotencyKey) names.push('idempotency-key')
  const headers = select(req.headers, names)
  headers.host = storage ? req.headers.host : upstream.host
  const out = request({ ...upstream, agent: false, method: req.method, path: req.url, headers })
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
    // Don't forward development error pages, redirects, or storage diagnostics.
    if ((code >= 300 && code < 400 && code !== 304) || reply.headers['content-encoding']) return fail(502)
    if (code >= 400 && (storage || !/^application\/json(?:;|$)/i.test(reply.headers['content-type'] ?? ''))) return fail(code)
    if (storage && req.method === 'GET') {
      // Don't hide a missing signed response override by synthesizing it here.
      if (reply.headers['cache-control'] !== 'private, no-store' || reply.headers['content-disposition'] !== 'attachment') return fail(502)
      res.setHeader('Cache-Control', reply.headers['cache-control'])
    }
    res.writeHead(code, select(reply.headers, responseHeaders))
    pipeline(reply, res, () => {})
  })
  out.on('upgrade', (_, socket) => { socket.destroy(); fail(502) })
  req.pipe(out)
}

function reject(socket, code) {
  if (socket.destroyed || socket.writableEnded) return
  socket.end(`HTTP/1.1 ${code} Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
}

function socketRoute(req, client, head, settings) {
  client.on('error', () => client.destroy())
  const { headers } = req
  if (!admitted(req, settings) || headers.host !== settings.webHost || headers.origin !== settings.web) return reject(client, 403)
  if (req.method !== 'GET' || pathOf(req.url) !== '/socket/websocket' || headers.upgrade?.toLowerCase() !== 'websocket' ||
      headers['sec-websocket-version'] !== '13' || !/^[a-zA-Z0-9+/]{22}==$/.test(headers['sec-websocket-key']) ||
      headers['transfer-encoding'] || headers['content-length']) return reject(client, 400)
  const out = request({ ...settings.api, agent: false, path: req.url, headers: {
    host: settings.api.host, connection: 'Upgrade', upgrade: 'websocket', origin: settings.web,
    'sec-websocket-key': headers['sec-websocket-key'], 'sec-websocket-version': '13',
  } })
  let peer
  const close = () => { out.destroy(); peer?.destroy(); client.destroy() }
  client.on('close', close)
  out.on('error', () => peer ? close() : reject(client, 502))
  const deadline = setTimeout(() => { reject(client, 504); out.destroy() }, 15_000)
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
    if (reply.statusCode !== 101 || reply.headers.upgrade?.toLowerCase() !== 'websocket' || !/^[a-zA-Z0-9+/]{27}=$/.test(accept)) return close()
    socket.on('error', close).on('close', close).setTimeout(120_000, close)
    client.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
    if (first.length) client.write(first)
    if (head.length) socket.write(head)
    client.pipe(socket).pipe(client)
  })
  out.end()
}

function admitted(req, settings) {
  return settings.peers.has(address(req.socket.remoteAddress)) &&
    ['host', 'origin', 'authorization', 'content-type', 'if-none-match', 'sec-websocket-key', 'idempotency-key'].every(h =>
      (req.headersDistinct[h]?.length ?? 0) <= 1)
}

export async function createEntry(env, frontend, dist, resolve = target, timeout = 60_000) {
  const web = env.WEB_ORIGIN
  const webHost = origin(web)
  const storageHost = origin(env.S3_ORIGIN)
  const bucket = env.S3_BUCKET
  const peers = new Set(env.TRUSTED_PROXY_IPS?.split(',').map(ip => address(ip.trim())))
  requireSetting(webHost !== storageHost && peers.size && [...peers].every(isIP))
  requireSetting(typeof bucket === 'string' && /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) && !bucket.includes('..') && !isIP(bucket))
  const config = configFromEnv(parseEnv(frontend))
  requireSetting(config.apiToken && !/^(?:<.*>|\$\{.*\}|change[-_]?me|replace[-_]?me|placeholder)$/i.test(config.apiToken))
  if (config.sketchbookOrigin) requireSetting(![webHost, storageHost].includes(origin(config.sketchbookOrigin)))
  const json = JSON.stringify(config)
  const files = await assets(dist)
  const api = { ...await resolve('api', 4000), timeout }
  const storage = { ...await resolve('minio', 9000), timeout }
  requireSetting(api.hostname && storage.hostname && (api.hostname !== storage.hostname || api.port !== storage.port))
  const settings = { web, webHost, peers, bucket, api, storage }
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    // Keep same-origin writes' Origin intact; don't send referrers across domains.
    res.setHeader('Referrer-Policy', 'same-origin')
    req.on('error', () => res.destroy())
    if (req.url === '/healthz' && req.method === 'GET' && ['127.0.0.1', '::1'].includes(address(req.socket.remoteAddress))) return finish(res, 204)
    if (!admitted(req, settings)) return finish(res, 403)
    const { host, origin: source } = req.headers
    const path = pathOf(req.url)
    if (!path) return finish(res, 400)
    if (host === storageHost) return objectRoute(req, res, path, settings)
    if (host !== webHost || (source !== undefined && source !== web)) return finish(res, 403)
    if (path === '/config.json' || path.startsWith('/api/v1/')) {
      const site = req.headers['sec-fetch-site']
      if (site && site !== 'same-origin' && site !== 'none') return finish(res, 403)
      if (path === '/config.json') {
        if (req.method !== 'GET') return finish(res, 405)
        res.setHeader('Content-Type', 'application/json')
        return res.end(json)
      }
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return finish(res, 405)
      if (req.method !== 'GET' && source !== web) return finish(res, 403)
      // Only mark/unmark accept this header. The API validates the UUID and owns all replay rules.
      const mark = (req.method === 'PUT' || req.method === 'DELETE') && caseMark.test(path)
      return proxy(req, res, settings.api, false, mark)
    }
    staticFile(req, res, path, files)
  })
  server.on('upgrade', (req, socket, head) => socketRoute(req, socket, head, settings))
  return server
}

if (import.meta.main) {
  try {
    const frontend = await readFile('/run/pmo/frontend.env', 'utf8')
    const server = await createEntry(process.env, frontend, 'dist')
    server.on('error', () => { console.error('Sandbox Web listener unavailable'); process.exitCode = 1 })
    server.listen(8080, '0.0.0.0')
  } catch {
    console.error('Sandbox Web startup failed: check origins, peers, bucket, frontend file, dist and private DNS')
    process.exitCode = 1
  }
}
