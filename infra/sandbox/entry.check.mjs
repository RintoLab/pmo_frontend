// Local HTTP peers only. No sandbox credentials, running API or MinIO required.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createEntry } from './web.mjs'

const web = 'http://127.0.0.1:18080'
const host = '127.0.0.1:18080'
const s3 = '127.0.0.1:19000'
const env = { WEB_ORIGIN: web, S3_ORIGIN: `http://${s3}`, S3_BUCKET: 'private' }
const frontend = `API_TOKEN='fixture#token'
RESOURCE_LINK_ALLOWED_HOSTS=docs.test,Docs.test.
SKETCHBOOK_PREVIEW_ORIGIN=http://127.0.0.1:18081
OTHER=not-for-browsers`
const id = '01234567-89ab-cdef-0123-456789abcdef'
const upload = `/private/attachment-uploads/${id}`
const download = `/private/attachments/${id}.png`
const query =
  '?X-Amz-Date=sample&X-Amz-Credential=fixture%2Ftest&X-Amz-Expires=300&X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=fixture&X-Amz-SignedHeaders=host'
const put = upload + query
const get =
  download +
  query +
  '&response-content-type=image%2fpng&response-cache-control=private%2C%20no-store&response-content-disposition=attachment'
const cross = { host: s3, origin: web }
const png = Buffer.from([137, 80, 78, 71, 0, 255])

async function listen(t, server) {
  const sockets = new Set()
  server.on('connection', socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    for (const socket of sockets) socket.destroy()
  })
  return server.address().port
}

async function createMockUpstreams(t, seen) {
  const servers = {}
  for (const name of ['api', 'minio']) {
    const server = (servers[name] = createServer(async (req, res) => {
      const bytes = []
      for await (const chunk of req) bytes.push(chunk)
      seen.push({ name, path: req.url, method: req.method, headers: req.headers, body: Buffer.concat(bytes) })
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Credentials', 'true')
      res.setHeader('Set-Cookie', 'private=true')
      if (name === 'minio') {
        if (req.headers['if-none-match']) return res.writeHead(412, { 'content-type': 'application/xml' }).end('<Error>PreconditionFailed</Error>')
        if (req.method === 'PUT') return res.writeHead(200).end()
        return res
          .writeHead(200, {
            'content-type': 'image/png',
            'content-disposition': 'attachment',
            'cache-control': 'private, no-store',
          })
          .end(png)
      }
      if (req.url.endsWith('/hang')) return
      if (req.url.endsWith('/disconnect')) return res.destroy()
      if (req.url.endsWith('/redirect')) return res.writeHead(302, { location: 'http://api:4000/internal' }).end()
      if (req.url.endsWith('/debug')) return res.writeHead(500, { 'content-type': 'text/html; charset=utf-8' }).end('debug stack')
      if (req.url.endsWith('/partial')) {
        res.writeHead(200, { 'content-length': 50 }).write('part')
        return setTimeout(() => res.destroy(), 20)
      }
      const status = req.headers.authorization === 'Bearer fixture' ? 201 : 401
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ status }))
    }))
    servers[`${name}Port`] = await listen(t, server)
  }
  return servers
}

async function fixture(t, options = {}, frontendContent = frontend) {
  const root = await mkdtemp(join(tmpdir(), 'pmo-entry-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'assets'))
  await writeFile(join(root, 'index.html'), '<main>shell</main>')
  await writeFile(join(root, 'assets', 'main.js'), 'void 0')
  await writeFile(join(root, 'assets', 'main.js.map'), 'source-map-bytes')
  const seen = []
  const servers = await createMockUpstreams(t, seen)
  const entryEnv = {
    ...env,
    API_UPSTREAM: `http://127.0.0.1:${servers.apiPort}`,
    S3_UPSTREAM: `http://127.0.0.1:${servers.minioPort}`,
    ...options,
  }
  const server = await createEntry(entryEnv, frontendContent, root, undefined, 300)
  const port = await listen(t, server)
  const defaultHost = new URL(entryEnv.WEB_ORIGIN).host
  async function send(path, headers = {}, method = 'GET', body) {
    const req = request({
      hostname: '127.0.0.1',
      port,
      method,
      path,
      headers: { host: defaultHost, ...headers },
      agent: false,
    })
    req.setTimeout(3000, () => req.destroy(new Error('fixture timeout')))
    req.end(body)
    const [res] = await once(req, 'response')
    const chunks = []
    for await (const chunk of res) chunks.push(chunk)
    return { status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }
  }
  return { root, seen, send, port, servers }
}

test('startup supports http/https origins with ports, optional S3/peers, process.env fallback and symlinks', async t => {
  const { root } = await fixture(t)
  await symlink(join(root, 'assets', 'main.js'), join(root, 'assets', 'linked.js'))
  await writeFile(join(root, 'config.json'), '{"stale":true}')
  await writeFile(join(root, 'runtime-config.js'), 'window.__LEGACY__ = true')

  // Valid relaxed configurations: http + port, https, omitted S3_ORIGIN, omitted TRUSTED_PROXY_IPS,
  // placeholder/empty API_TOKEN, and process.env fallback when frontend file is absent.
  for (const [overrideEnv, file] of [
    [{ WEB_ORIGIN: 'http://localhost:8080', S3_ORIGIN: '', S3_BUCKET: '' }, 'API_TOKEN=changeme'],
    [{ WEB_ORIGIN: 'https://example-web.test:8443', S3_ORIGIN: 'https://example-s3.test:9443', S3_BUCKET: 'private' }, ''],
    [{ WEB_ORIGIN: 'http://192.168.1.20:8080', S3_ORIGIN: '', S3_BUCKET: '', API_TOKEN: 'from-process-env' }, undefined],
  ]) {
    const server = await createEntry(overrideEnv, file, root)
    assert.ok(server)
  }

  // Invalid structural configurations still fail fast.
  for (const bad of [
    { WEB_ORIGIN: '' },
    { WEB_ORIGIN: 'ftp://example.test' },
    { WEB_ORIGIN: 'http://localhost:8080/prefix' },
    { S3_ORIGIN: web },
    { S3_ORIGIN: 'http://127.0.0.1:19000/prefix' },
    { S3_BUCKET: '' },
    { S3_BUCKET: '../other' },
    { TRUSTED_PROXY_IPS: '127.0.0.0/8' },
    { API_UPSTREAM: 'not-a-url' },
  ]) {
    await assert.rejects(createEntry({ ...env, ...bad }, frontend, root))
  }
  for (const badFile of [
    'API_TOKEN="space in token"',
    frontend + '\nRESOURCE_LINK_ALLOWED_HOSTS=*',
    frontend + `\nSKETCHBOOK_PREVIEW_ORIGIN=${web}`,
  ]) {
    await assert.rejects(createEntry(env, badFile, root))
  }

  const emptyRoot = await mkdtemp(join(tmpdir(), 'pmo-empty-'))
  t.after(() => rm(emptyRoot, { recursive: true, force: true }))
  await assert.rejects(createEntry(env, frontend, emptyRoot))

  // Startup also rejects index.html if it is a symlink escaping dist.
  const outsideIndexDir = await mkdtemp(join(tmpdir(), 'pmo-outside-index-'))
  t.after(() => rm(outsideIndexDir, { recursive: true, force: true }))
  await writeFile(join(outsideIndexDir, 'outside.html'), 'outside-index')
  await symlink(join(outsideIndexDir, 'outside.html'), join(emptyRoot, 'index.html'))
  await assert.rejects(createEntry(env, frontend, emptyRoot))
})

test('dynamic /config.json overrides disk files with no-store; optional peer filter and open /healthz', async t => {
  const { root, send, seen } = await fixture(t)
  await writeFile(join(root, 'config.json'), '{"apiToken":"stale-disk"}')

  const result = await send('/config.json', { 'if-none-match': '*' })
  assert.equal(result.status, 200)
  assert.equal(result.headers['cache-control'], 'no-store')
  assert.equal(result.headers['content-type'], 'application/json')
  assert.equal(result.headers['access-control-allow-origin'], undefined)
  assert.deepEqual(JSON.parse(result.body), {
    apiToken: 'fixture#token',
    resourceLinkAllowedHosts: ['docs.test'],
    sketchbookOrigin: 'http://127.0.0.1:18081',
  })

  // Percent-encoded /%63onfig.json still resolves to dynamic in-memory /config.json (never disk config.json).
  const encodedConfig = await send('/%63onfig.json')
  assert.equal(encodedConfig.status, 200)
  assert.equal(encodedConfig.headers['cache-control'], 'no-store')
  assert.deepEqual(JSON.parse(encodedConfig.body), JSON.parse(result.body))

  for (const headers of [
    { host: 'other.test' },
    { origin: 'null' },
    { origin: 'https://else.test' },
    { 'sec-fetch-site': 'cross-site' },
    { host: s3, origin: web },
  ]) {
    const denied = await send('/config.json', headers)
    assert.ok(denied.status >= 400)
    assert.equal(denied.headers['cache-control'], 'no-store')
  }

  assert.equal((await send('/healthz', { host: 'web:8080' })).status, 204)
  assert.equal(seen.length, 0)

  // Process env fallback when frontend.env is omitted (null or undefined).
  const envFallback = await fixture(
    t,
    { API_TOKEN: 'env-only-token', RESOURCE_LINK_ALLOWED_HOSTS: 'internal.test' },
    null,
  )
  assert.deepEqual(JSON.parse((await envFallback.send('/config.json')).body), {
    apiToken: 'env-only-token',
    resourceLinkAllowedHosts: ['internal.test'],
  })

  // Explicit non-empty env values take precedence over frontend.env (for both entry and /config.json keys),
  // while empty/unset env keys preserve frontend.env's standalone values.
  const fileWithOrigin = `WEB_ORIGIN=http://127.0.0.1:28080\n${frontend}`
  const standaloneFromFile = await createEntry(
    { WEB_ORIGIN: undefined, API_TOKEN: '' },
    fileWithOrigin,
    root,
  )
  const standalonePort = await listen(t, standaloneFromFile)
  const standaloneReq = request({
    hostname: '127.0.0.1',
    port: standalonePort,
    path: '/config.json',
    headers: { host: '127.0.0.1:28080' },
    agent: false,
  })
  standaloneReq.end()
  const [standaloneRes] = await once(standaloneReq, 'response')
  const standaloneChunks = []
  for await (const c of standaloneRes) standaloneChunks.push(c)
  assert.equal(standaloneRes.statusCode, 200)
  assert.equal(JSON.parse(Buffer.concat(standaloneChunks)).apiToken, 'fixture#token')

  const envPrecedence = await fixture(
    t,
    { API_TOKEN: 'override-from-env', RESOURCE_LINK_ALLOWED_HOSTS: '', SKETCHBOOK_PREVIEW_ORIGIN: undefined },
    fileWithOrigin,
  )
  assert.deepEqual(JSON.parse((await envPrecedence.send('/config.json')).body), {
    apiToken: 'override-from-env',
    resourceLinkAllowedHosts: ['docs.test'],
    sketchbookOrigin: 'http://127.0.0.1:18081',
  })

  // Optional TRUSTED_PROXY_IPS still enforces direct peer filtering when configured, while /healthz stays open.
  const restricted = await fixture(t, { TRUSTED_PROXY_IPS: '192.0.2.1' })
  assert.equal((await restricted.send('/config.json', { 'x-forwarded-for': '192.0.2.1' })).status, 403)
  assert.equal((await restricted.send('/healthz')).status, 204)
})

test('static files (including .map and internal symlinks), escaping symlink rejection, SPA fallback, and path traversal protection', async t => {
  const { root, send, seen } = await fixture(t)
  await symlink(join(root, 'assets', 'main.js'), join(root, 'assets', 'linked.js'))

  // Prepare out-of-root sentinel file and directory to verify escaping symlinks never leak or fall back to index.html.
  const outsideDir = await mkdtemp(join(tmpdir(), 'pmo-outside-'))
  t.after(() => rm(outsideDir, { recursive: true, force: true }))
  const sentinelFile = join(outsideDir, 'sentinel.txt')
  await writeFile(sentinelFile, 'OUTSIDE-FILE-SENTINEL')
  await writeFile(join(outsideDir, 'secret.txt'), 'OUTSIDE-DIR-SECRET')
  await symlink(sentinelFile, join(root, 'assets', 'escape.txt'))
  await symlink(sentinelFile, join(root, 'escape-top.txt'))
  await symlink(outsideDir, join(root, 'etcdir'))

  // SPA fallback works without requiring Accept: text/html or navigate mode, and supports arbitrary SPA routes.
  for (const path of ['/', '/documents', '/r/document/example?at=2', '/cases', `/cases/${id}?view=history`, '/new-spa-route/item']) {
    const reply = await send(path)
    assert.equal(reply.status, 200, path)
    assert.equal(reply.body.toString(), '<main>shell</main>')
  }

  // Real static assets including source maps, in-root symlinks, and HEAD requests.
  const js = await send('/assets/main.js')
  assert.equal(js.status, 200)
  assert.match(js.headers['content-type'], /javascript/)
  assert.equal((await send('/assets/main.js', {}, 'HEAD')).body.length, 0)

  const map = await send('/assets/main.js.map')
  assert.equal(map.status, 200)
  assert.equal(map.body.toString(), 'source-map-bytes')

  const linked = await send('/assets/linked.js')
  assert.equal(linked.status, 200)
  assert.equal(linked.body.toString(), 'void 0')

  // Out-of-root file and directory symlinks must return 404 with no leaked bytes and no SPA index.html fallback.
  for (const escapedPath of ['/assets/escape.txt', '/escape-top.txt', '/etcdir/secret.txt', '/etcdir/missing.txt']) {
    const denied = await send(escapedPath)
    assert.equal(denied.status, 404, escapedPath)
    assert.equal(denied.body.toString(), '', escapedPath)
    assert.ok(!denied.body.toString().includes('OUTSIDE'), escapedPath)
  }

  // Bare /assets, percent-encoded reserved prefixes, missing assets, unproxied /api or /socket paths,
  // and traversal/malformed paths fail cleanly instead of falling back to SPA index.html.
  const bareAssets = await send('/assets')
  assert.equal(bareAssets.status, 404)
  assert.equal(bareAssets.body.toString(), '')

  const encodedMissingAsset = await send('/%61ssets/missing.js')
  assert.equal(encodedMissingAsset.status, 404)
  assert.equal(encodedMissingAsset.body.toString(), '')

  for (const path of [
    '/assets/',
    '/assets/missing.js',
    '/%72untime-config.js',
    '/runtime-config.js',
    '/.env',
    '/api',
    '/api/v10/x',
    '/socket/websocket',
    '//api/v1/x',
    '/api/v1/%2E%2e/mcp',
    '/api/v1/a%2fb',
    '/api/v1/%255c',
    '/api/v1/a\\b',
    '/api/v1/%zz',
    '/api/v1/../mcp',
    'http://other.test/api/v1/x',
  ]) {
    assert.ok((await send(path)).status >= 400, path)
  }
  assert.equal(seen.length, 0)
})

test('API proxy forwards writes without Origin, forwards Idempotency-Key generally, and preserves 4xx/5xx error bodies', async t => {
  const { send, seen } = await fixture(t)
  const path = '/api/v1/chat/attachments/uploads?x=%2F&x=2'

  // CLI / non-browser write without Origin header succeeds; mismatched cross-site Origin is still rejected.
  assert.equal((await send(path, { origin: 'https://other.test' }, 'POST', '{}')).status, 403)
  const cliWrite = await send(
    path,
    {
      authorization: 'Bearer fixture',
      'content-type': 'application/json',
      'idempotency-key': id,
      cookie: 'ingress=secret',
      'x-forwarded-host': 'other.test',
    },
    'POST',
    '{"test":true}',
  )
  assert.equal(cliWrite.status, 201)
  assert.equal(cliWrite.headers['set-cookie'], undefined)
  assert.equal(cliWrite.headers['access-control-allow-origin'], undefined)
  assert.equal(seen[0].name, 'api')
  assert.equal(seen[0].method, 'POST')
  assert.equal(seen[0].path, path)
  assert.equal(seen[0].headers.authorization, 'Bearer fixture')
  assert.equal(seen[0].headers['idempotency-key'], id)
  assert.equal(seen[0].headers.cookie, undefined)
  assert.equal(seen[0].headers['x-forwarded-host'], undefined)
  assert.equal(seen[0].body.toString(), '{"test":true}')

  // Connection hop-by-hop header stripping and duplicate Idempotency-Key rejection still hold.
  assert.equal(
    (await send(path, { authorization: 'Bearer fixture', 'idempotency-key': [id, id] }, 'POST')).status,
    403,
  )
  await send(path, { authorization: 'Bearer fixture', 'idempotency-key': id, connection: 'idempotency-key' }, 'POST')
  assert.equal(seen[1].headers['idempotency-key'], undefined)

  // 4xx JSON and 5xx non-JSON error bodies are preserved for debugging (including percent-encoded /%61pi/v1/*).
  const denied = await send('/api/v1/actors/me')
  assert.equal(denied.status, 401)
  assert.deepEqual(JSON.parse(denied.body), { status: 401 })

  const encodedApi = await send('/%61pi/v1/actors/me?probe=1', { authorization: 'Bearer fixture' })
  assert.equal(encodedApi.status, 201)
  assert.deepEqual(JSON.parse(encodedApi.body), { status: 201 })
  assert.equal(seen.at(-1).name, 'api')
  assert.equal(seen.at(-1).path, '/api/v1/actors/me?probe=1')

  const serverErr = await send('/api/v1/debug', { authorization: 'Bearer fixture' }, 'POST', '{}')
  assert.equal(serverErr.status, 500)
  assert.equal(serverErr.body.toString(), 'debug stack')

  // Unexpected redirects, upstream disconnects, and timeouts map to 502 / 504.
  for (const [suffix, code] of [
    ['redirect', 502],
    ['disconnect', 502],
    ['hang', 504],
  ]) {
    const failure = await send('/api/v1/' + suffix, { authorization: 'Bearer fixture' }, 'POST', '{}')
    assert.equal(failure.status, code)
    assert.equal(failure.headers.location, undefined)
  }
  await assert.rejects(send('/api/v1/partial'))
})

test('createEntry preserves 4th-argument custom resolve compatibility', async t => {
  const { root, servers } = await fixture(t)
  const server = await createEntry(
    { WEB_ORIGIN: 'https://case-web.test', S3_ORIGIN: 'https://case-store.test', S3_BUCKET: 'private', TRUSTED_PROXY_IPS: '127.0.0.1' },
    'API_TOKEN=isolated-fixture',
    root,
    async name => ({ hostname: '127.0.0.1', port: name === 'api' ? servers.apiPort : servers.minioPort, host: name }),
  )
  const port = await listen(t, server)
  const req = request({
    hostname: '127.0.0.1',
    port,
    method: 'GET',
    path: '/api/v1/actors/me',
    headers: { host: 'case-web.test', authorization: 'Bearer fixture' },
    agent: false,
  })
  req.end()
  const [res] = await once(req, 'response')
  assert.equal(res.statusCode, 201)
})

test('S3 preflight, presigned forwarding and upstream 4xx error body passthrough', async t => {
  const { send, seen } = await fixture(t)
  const preflight = {
    ...cross,
    'access-control-request-method': 'PUT',
    'access-control-request-headers': 'Content-Type, If-None-Match, X-Amz-Checksum-Sha256',
  }
  const optionsReply = await send(upload, preflight, 'OPTIONS')
  assert.equal(optionsReply.status, 204)
  assert.equal(optionsReply.headers['access-control-allow-origin'], web)
  assert.equal(optionsReply.headers['access-control-allow-methods'], 'PUT')
  assert.equal(optionsReply.headers['access-control-allow-headers'], 'content-type, if-none-match, x-amz-checksum-sha256')
  for (const change of [
    { origin: 'null' },
    { origin: 'https://untrusted.test' },
    { 'access-control-request-method': 'DELETE' },
    { 'access-control-request-headers': 'authorization' },
  ]) {
    assert.equal((await send(upload, { ...preflight, ...change }, 'OPTIONS')).status, 403)
  }
  assert.equal(seen.length, 0)

  // Presigned PUT (including extra SDK query/header params) and 412 error body passthrough.
  const putWithExtra = put + '&x-id=PutObject'
  const result = await send(putWithExtra, { ...cross, 'content-type': 'image/png', cookie: 'drop=me' }, 'PUT', png)
  assert.equal(result.status, 200)

  const conflict = await send(putWithExtra, { ...cross, 'content-type': 'image/png', 'if-none-match': '*' }, 'PUT', png)
  assert.equal(conflict.status, 412)
  assert.equal(conflict.body.toString(), '<Error>PreconditionFailed</Error>')

  // Presigned GET works both with cross-origin fetch (Origin header) and browser link download (no Origin header).
  const read = await send(get, cross)
  assert.equal(read.status, 200)
  assert.deepEqual(read.body, png)
  assert.equal(read.headers['content-disposition'], 'attachment')
  assert.equal(read.headers['cache-control'], 'private, no-store')

  const directDownload = await send(get, { host: s3 })
  assert.equal(directDownload.status, 200)
  assert.deepEqual(directDownload.body, png)

  for (const reply of [result, conflict, read]) {
    assert.equal(reply.headers['access-control-allow-origin'], web)
    assert.equal(reply.headers['access-control-allow-credentials'], undefined)
    assert.equal(reply.headers.vary, 'Origin')
  }
  assert.equal(seen[0].name, 'minio')
  assert.equal(seen[0].path, putWithExtra)
  assert.equal(seen[0].headers.host, s3)
  assert.equal(seen[0].headers.cookie, undefined)
  assert.deepEqual(seen[0].body, png)

  // Rejects unsigned object calls, leaked PMO Authorization headers, wrong buckets, and admin paths.
  const beforeInvalid = seen.length
  for (const [path, headers = cross, method = 'GET'] of [
    [download],
    [get, { ...cross, authorization: 'Bearer fixture' }],
    [get, cross, 'DELETE'],
    [get.replace('private/', 'other/')],
    ['/private/'],
    ['/minio/health/ready'],
    ['/api/v1/actors/me', cross],
  ]) {
    assert.ok((await send(path, headers, method)).status >= 400, path)
  }
  assert.equal(seen.length, beforeInvalid)
})

async function handshake(port, path, origin = web, destination = host) {
  const socket = connect(port, '127.0.0.1')
  socket.setTimeout(2000, () => socket.destroy(new Error('upgrade timeout')))
  const originLine = origin === null ? '' : `Origin: ${origin}\r\n`
  socket.write(
    `GET ${path} HTTP/1.1\r\nHost: ${destination}\r\n${originLine}Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nCookie: secret\r\n\r\nclient-first`,
  )
  let text = ''
  for await (const chunk of socket) text += chunk
  return text
}

test('WebSocket upgrade forwards handshake and initial frames, rejecting bad routes or origins', async t => {
  const { port, servers } = await fixture(t)
  const paths = []
  servers.api.on('upgrade', (req, socket, head) => {
    paths.push(req.url)
    assert.equal(req.headers.origin, web)
    assert.equal(req.headers.cookie, undefined)
    if (req.url.includes('wrong')) return socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n')
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=\r\n\r\nserver-first',
    )
    if (head.length) socket.end(head)
    else socket.once('data', chunk => socket.end(chunk))
  })
  const path = '/socket/websocket?vsn=2.0.0&token=fixture%2Btest'
  const ok = await handshake(port, path, web)
  assert.match(ok, /^HTTP\/1.1 101/)
  assert.match(ok, /server-firstclient-first$/)
  assert.match(await handshake(port, '/%73ocket/websocket?vsn=2.0.0&token=fixture%2Btest', web), /^HTTP\/1.1 101/)
  assert.match(await handshake(port, path, null), /^HTTP\/1.1 101/)
  assert.match(await handshake(port, '/socket/websocket?token=wrong', web), /^HTTP\/1.1 403/)
  assert.match(await handshake(port, path, 'https://other.test'), /^HTTP\/1.1 403/)
  assert.match(await handshake(port, path, web, s3), /^HTTP\/1.1 403/)
  assert.match(await handshake(port, '/socket/longpoll', web), /^HTTP\/1.1 400/)
  assert.deepEqual(paths, [path, path, path, '/socket/websocket?token=wrong'])
})
