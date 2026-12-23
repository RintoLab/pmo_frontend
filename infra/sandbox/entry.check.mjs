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

const web = 'https://example-web.test'
const host = 'example-web.test'
const s3 = 'example-s3.test'
const env = { WEB_ORIGIN: web, S3_ORIGIN: `https://${s3}`, S3_BUCKET: 'private', TRUSTED_PROXY_IPS: '127.0.0.1' }
const frontend = `API_TOKEN='fixture#token'
RESOURCE_LINK_ALLOWED_HOSTS=docs.test,Docs.test.
SKETCHBOOK_PREVIEW_ORIGIN=https://preview.test
OTHER=not-for-browsers`
const id = '01234567-89ab-cdef-0123-456789abcdef'
const upload = `/private/attachment-uploads/${id}`
const download = `/private/attachments/${id}.png`
const query = '?X-Amz-Date=sample&X-Amz-Credential=fixture%2Ftest&X-Amz-Expires=300&X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=fixture&X-Amz-SignedHeaders='
const put = upload + query + 'content-type%3Bhost'
const get = download + query + 'host&response-content-type=image%2fpng&response-cache-control=private%2C%20no-store&response-content-disposition=attachment'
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

async function fixture(t, options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'pmo-entry-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'assets'))
  await writeFile(join(root, 'index.html'), '<main>shell</main>')
  await writeFile(join(root, 'assets', 'main.js'), 'void 0')
  await writeFile(join(root, 'assets', 'main.js.map'), 'source')
  const seen = []
  const servers = {}
  async function resolve(name, port) {
    assert.equal(port, name === 'api' ? 4000 : 9000)
    const server = servers[name] = createServer(async (req, res) => {
      const bytes = []
      for await (const chunk of req) bytes.push(chunk)
      seen.push({ name, path: req.url, method: req.method, headers: req.headers, body: Buffer.concat(bytes) })
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Credentials', 'true')
      res.setHeader('Set-Cookie', 'private=true')
      if (name === 'minio') {
        if (req.headers['if-none-match']) return res.writeHead(412).end('provider details')
        if (req.method === 'PUT') return res.writeHead(200).end()
        return res.writeHead(200, { 'content-type': 'image/png', 'content-disposition': 'attachment', 'cache-control': 'private, no-store' }).end(png)
      }
      if (req.url.endsWith('/hang')) return
      if (req.url.endsWith('/disconnect')) return res.destroy()
      if (req.url.endsWith('/redirect')) return res.writeHead(302, { location: 'http://api:4000/internal' }).end()
      if (req.url.endsWith('/debug')) return res.writeHead(500, { 'content-type': 'text/html' }).end('debug stack')
      if (req.url.endsWith('/partial')) {
        res.writeHead(200, { 'content-length': 50 }).write('part')
        return setTimeout(() => res.destroy(), 20)
      }
      const status = req.headers.authorization === 'Bearer fixture' ? 201 : 401
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ status }))
    })
    return { hostname: '127.0.0.1', port: await listen(t, server), host: `${name}:${port}` }
  }
  const server = await createEntry({ ...env, ...options }, frontend, root, resolve, 300)
  const port = await listen(t, server)
  async function send(path, headers = {}, method = 'GET', body) {
    const req = request({ hostname: '127.0.0.1', port, method, path, headers: { host, ...headers }, agent: false })
    req.setTimeout(3000, () => req.destroy(new Error('fixture timeout')))
    req.end(body)
    const [res] = await once(req, 'response')
    const chunks = []
    for await (const chunk of res) chunks.push(chunk)
    return { status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }
  }
  return { root, seen, send, port, servers }
}

test('startup fails closed on bad settings, ambiguous targets and untrusted artifacts', async t => {
  const { root } = await fixture(t)
  const dummy = async () => ({ hostname: '127.0.0.1', port: 1 })
  for (const change of [{ WEB_ORIGIN: 'http://example.test' }, { S3_ORIGIN: web }, { S3_ORIGIN: web + '/prefix' },
    { TRUSTED_PROXY_IPS: '' }, { TRUSTED_PROXY_IPS: '127.0.0.0/8' }, { S3_BUCKET: undefined }, { S3_BUCKET: '../other' }]) {
    await assert.rejects(createEntry({ ...env, ...change }, frontend, root, dummy))
  }
  for (const file of ['', 'API_TOKEN=changeme', 'API_TOKEN="space in token"', frontend + '\nRESOURCE_LINK_ALLOWED_HOSTS=*',
    frontend + `\nSKETCHBOOK_PREVIEW_ORIGIN=${web}`]) await assert.rejects(createEntry(env, file, root, dummy))
  await assert.rejects(createEntry(env, frontend, root, () => { throw new Error('ambiguous DNS') }))
  await symlink(join(root, 'index.html'), join(root, 'assets', 'linked.js'))
  await assert.rejects(createEntry(env, frontend, root, dummy))
  await rm(join(root, 'assets', 'linked.js'))
  await writeFile(join(root, 'config.json'), '{}')
  await assert.rejects(createEntry(env, frontend, root, dummy))
})

test('configuration is memory-only, same-origin and not cacheable', async t => {
  const { send, seen } = await fixture(t)
  const result = await send('/config.json', { 'if-none-match': '*' })
  assert.equal(result.status, 200)
  assert.equal(result.headers['cache-control'], 'no-store')
  assert.equal(result.headers['content-type'], 'application/json')
  assert.equal(result.headers['access-control-allow-origin'], undefined)
  assert.deepEqual(JSON.parse(result.body), { apiToken: 'fixture#token', resourceLinkAllowedHosts: ['docs.test'], sketchbookOrigin: 'https://preview.test' })
  for (const headers of [{ host: 'other.test' }, { host: host + ':443' }, { origin: 'null' }, { origin: 'https://else.test' },
    { 'sec-fetch-site': 'same-site' }, { host: s3, origin: web }]) {
    const denied = await send('/config.json', headers)
    assert.ok(denied.status >= 400)
    assert.equal(denied.body.length, 0)
    assert.equal(denied.headers['cache-control'], 'no-store')
  }
  assert.equal((await send('/healthz')).status, 204)
  assert.equal(seen.length, 0)
  const direct = await fixture(t, { TRUSTED_PROXY_IPS: '192.0.2.1' })
  assert.equal((await direct.send('/config.json', { 'x-forwarded-for': '192.0.2.1' })).status, 403)
})

test('real assets and SPA navigations only; reject reserved or ambiguous targets', async t => {
  const { send, seen } = await fixture(t)
  const html = { accept: 'text/html' }
  for (const path of ['/', '/documents', '/r/document/example?at=2', '/draft-books/book', '/cases', `/cases/${id}?view=history`]) {
    assert.equal((await send(path, html)).body.toString(), '<main>shell</main>')
  }
  assert.equal((await send(`/cases/${id}`, { ...html, 'sec-fetch-mode': 'cors' })).status, 404)
  assert.equal((await send('/cases/not-a-case', html)).status, 404)
  assert.match((await send('/assets/main.js')).headers['content-type'], /javascript/)
  assert.equal((await send('/assets/main.js', {}, 'HEAD')).body.length, 0)
  for (const path of ['/assets/main.js.map', '/assets/missing.js', '/runtime-config.js', '/.env', '/src/main.tsx',
    '/tidewave/mcp', '/mcp', '/api', '/api/v10/x', '/socket/websocket', '//api/v1/x', '/api/v1/%2E%2e/mcp',
    '/api/v1/a%2fb', '/api/v1/%255c', '/api/v1/a\\b', '/api/v1/%zz', '/api/v1/../mcp', 'http://other.test/api/v1/x']) {
    assert.ok((await send(path, html)).status >= 400, path)
  }
  assert.equal(seen.length, 0)
})

test('bearer, method, query, body, status and failures across the API boundary', async t => {
  const { send, seen } = await fixture(t)
  const headers = { origin: web, authorization: 'Bearer fixture', 'content-type': 'application/json', cookie: 'ingress=secret', 'x-forwarded-host': 'other.test' }
  const path = '/api/v1/chat/attachments/uploads?x=%2F&x=2'
  assert.equal((await send(path, {}, 'POST')).status, 403)
  assert.equal((await send(path, { origin: 'https://other.test' }, 'POST')).status, 403)
  const result = await send(path, headers, 'POST', '{"test":true}')
  assert.equal(result.status, 201)
  assert.equal(result.headers['set-cookie'], undefined)
  assert.equal(result.headers['access-control-allow-origin'], undefined)
  assert.equal(seen[0].name, 'api')
  assert.equal(seen[0].method, 'POST')
  assert.equal(seen[0].path, path)
  assert.equal(seen[0].headers.authorization, headers.authorization)
  assert.equal(seen[0].headers.cookie, undefined)
  assert.equal(seen[0].headers['x-forwarded-host'], undefined)
  assert.equal(seen[0].body.toString(), '{"test":true}')
  const denied = await send('/api/v1/actors/me')
  assert.equal(denied.status, 401)
  assert.deepEqual(JSON.parse(denied.body), { status: 401 })
  assert.equal(seen[1].headers.authorization, undefined)
  for (const [suffix, code] of [['debug', 500], ['redirect', 502], ['disconnect', 502], ['hang', 504]]) {
    const failure = await send('/api/v1/' + suffix, headers, 'POST', '{}')
    assert.equal(failure.status, code)
    assert.equal(failure.headers.location, undefined)
    assert.equal(failure.body.length, 0)
  }
  await assert.rejects(send('/api/v1/partial'))
  assert.equal(seen.length, 7, 'no automatic replay')
})

test('only Case mark writes forward a single end-to-end idempotency key', async t => {
  const { send, seen } = await fixture(t)
  const path = `/api/v1/cases/${id}/pending-delete`
  const headers = { origin: web, authorization: 'Bearer fixture', 'idempotency-key': id }
  for (const method of ['PUT', 'DELETE']) {
    assert.equal((await send(path, headers, method)).status, 201)
    assert.equal(seen.at(-1).headers['idempotency-key'], id)
  }
  assert.equal((await send(path, { ...headers, 'idempotency-key': [id, id] }, 'PUT')).status, 403)
  assert.equal((await send(path, { ...headers, origin: 'https://else.test' }, 'DELETE')).status, 403)
  assert.equal(seen.length, 2)
  for (const [target, method, extra] of [[path, 'GET', {}], [`/api/v1/cases/${id}`, 'DELETE', {}],
    [path, 'PUT', { connection: 'idempotency-key' }]]) {
    assert.equal((await send(target, { ...headers, ...extra }, method)).status, 201)
    assert.equal(seen.at(-1).headers['idempotency-key'], undefined)
  }
})

test('local unsigned preflight is constrained by origin, key, method and headers', async t => {
  const { send, seen } = await fixture(t)
  const preflight = { ...cross, 'access-control-request-method': 'PUT', 'access-control-request-headers': 'Content-Type, If-None-Match' }
  const result = await send(upload, preflight, 'OPTIONS')
  assert.equal(result.status, 204)
  assert.equal(result.headers['access-control-allow-origin'], web)
  assert.equal(result.headers['access-control-allow-methods'], 'PUT')
  assert.equal(result.headers['access-control-allow-headers'], 'content-type, if-none-match')
  assert.match(result.headers.vary, /Access-Control-Request-Headers/)
  assert.equal((await send(download, { ...cross, 'access-control-request-method': 'GET' }, 'OPTIONS')).status, 204)
  for (const change of [{ origin: 'null' }, { origin: 'https://untrusted.test' }, { 'access-control-request-method': 'DELETE' },
    { 'access-control-request-headers': 'authorization' }]) {
    assert.equal((await send(upload, { ...preflight, ...change }, 'OPTIONS')).status, 403)
  }
  assert.equal(seen.length, 0)
})

test('S3 traffic preserves signed bytes and host; CORS has one owner even on 412', async t => {
  const { send, seen } = await fixture(t)
  const type = { ...cross, 'content-type': 'image/png', cookie: 'drop=me' }
  const result = await send(put, type, 'PUT', png)
  assert.equal(result.status, 200)
  const conflict = await send(put + '%3Bif-none-match', { ...type, 'if-none-match': '*' }, 'PUT', png)
  assert.equal(conflict.status, 412)
  assert.equal(conflict.body.length, 0)
  const read = await send(get, cross)
  assert.equal(read.status, 200)
  assert.deepEqual(read.body, png)
  assert.equal(read.headers['content-disposition'], 'attachment')
  assert.equal(read.headers['cache-control'], 'private, no-store')
  for (const reply of [result, conflict, read]) {
    assert.equal(reply.headers['access-control-allow-origin'], web)
    assert.equal(reply.headers['access-control-allow-credentials'], undefined)
    assert.equal(reply.headers.vary, 'Origin')
  }
  assert.equal(seen[0].name, 'minio')
  assert.equal(seen[0].path, put)
  assert.equal(seen[0].headers.host, s3)
  assert.equal(seen[0].headers.cookie, undefined)
  assert.equal(seen[0].headers.authorization, undefined)
  assert.deepEqual(seen[0].body, png)
  assert.equal(seen[1].headers['if-none-match'], '*')
  assert.equal(seen[2].path, get)
  assert.equal(seen.length, 3)
})

test('no arbitrary storage operations, fallback, unsigned calls or PMO credentials', async t => {
  const { send, seen } = await fixture(t)
  for (const [path, headers = cross, method = 'GET'] of [[download], [get, { host: s3 }], [get, { ...cross, authorization: 'Bearer fixture' }],
    [get, { ...cross, 'x-amz-copy-source': '/other' }], [get + '&acl'], [get + '&X-Amz-Date=again'], [get, cross, 'DELETE'],
    [get.replace('private/', 'other/')], [get.replace('attachments/', 'attachments/dir/')], [get, cross, 'PUT'], [put],
    ['/private/'], ['/minio/health/ready'], ['/api/v1/actors/me'], ['/documents'], [put, cross, 'PUT']]) {
    assert.ok((await send(path, headers, method)).status >= 400)
  }
  assert.equal(seen.length, 0)
})

async function handshake(port, path, origin, destination = host) {
  const socket = connect(port, '127.0.0.1')
  socket.setTimeout(2000, () => socket.destroy(new Error('upgrade timeout')))
  socket.write(`GET ${path} HTTP/1.1\r\nHost: ${destination}\r\nOrigin: ${origin}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nCookie: secret\r\n\r\nclient-first`)
  let text = ''
  for await (const chunk of socket) text += chunk
  return text
}

test('WSS upstream upgrade preserves both heads and rejects bad routes, origins and tokens', async t => {
  const { port, servers } = await fixture(t)
  const paths = []
  servers.api.on('upgrade', (req, socket, head) => {
    paths.push(req.url)
    assert.equal(req.headers.origin, web)
    assert.equal(req.headers.cookie, undefined)
    if (req.url.includes('wrong')) return socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n')
    socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=\r\n\r\nserver-first')
    if (head.length) socket.end(head)
    else socket.once('data', chunk => socket.end(chunk))
  })
  const path = '/socket/websocket?vsn=2.0.0&token=fixture%2Btest'
  const ok = await handshake(port, path, web)
  assert.match(ok, /^HTTP\/1.1 101/)
  assert.match(ok, /server-firstclient-first$/)
  assert.match(await handshake(port, '/socket/websocket?token=wrong', web), /^HTTP\/1.1 403/)
  assert.match(await handshake(port, path, 'https://other.test'), /^HTTP\/1.1 403/)
  assert.match(await handshake(port, path, web, s3), /^HTTP\/1.1 403/)
  assert.match(await handshake(port, '/socket/longpoll', web), /^HTTP\/1.1 400/)
  assert.deepEqual(paths, [path, '/socket/websocket?token=wrong'])
})
