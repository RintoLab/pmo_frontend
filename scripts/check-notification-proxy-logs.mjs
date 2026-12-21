// Local Docker regression: the real Nginx template proxies to an isolated HTTP fixture, not Phoenix.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'

const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', timeout: 25_000 })
const root = new URL('../', import.meta.url)
const dockerfile = await readFile(new URL('infra/release/Dockerfile', root), 'utf8')
const image = dockerfile.match(/^FROM (nginx:\S+)$/m)?.[1]
assert(image, 'Use the same pinned Nginx image as the frontend Dockerfile')
const template = await readFile(new URL('infra/release/nginx/pmo_frontend.conf.template', root), 'utf8')
const dir = await mkdtemp(join(tmpdir(), 'pmo-notification-proxy-'))
const run = randomUUID()
const name = `pmo-notification-proxy-${run}`
const prefix = `/api/v1/notifications/pull?probe=${run}-`
const seen = []
const backend = createServer(async (req, res) => {
  if (!req.url?.startsWith(prefix) || req.method !== 'POST') return res.writeHead(404).end()
  let body = ''
  for await (const part of req) body += part
  seen.push(req.url)
  try { JSON.parse(body) } catch { return res.writeHead(400).end() }
  if (req.headers.authorization !== `Bearer fixture-${run}`) return res.writeHead(401).end()
  return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"messages":[]}')
})
const port = async server => {
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject))
  return server.address().port
}
try {
  const upstreamPort = await port(backend)
  const reservation = createServer()
  const proxyPort = await port(reservation)
  await new Promise(resolve => reservation.close(resolve))
  const config = template
    .replace('listen 80 default_server;', `listen 127.0.0.1:${proxyPort} default_server;`)
    .replace('    listen [::]:80 default_server;\n', '')
    .replaceAll('__BACKEND_UPSTREAM__', `http://127.0.0.1:${upstreamPort}`)
    .replace('__DEPLOY_ROOT__/current', '/usr/share/nginx/html')
  const path = join(dir, 'default.conf')
  await writeFile(path, config, { mode: 0o644 })
  docker('run', '--pull=never', '-d', '--name', name, '--network', 'host', '-v', `${path}:/etc/nginx/conf.d/default.conf:ro`, image)
  const origin = `http://127.0.0.1:${proxyPort}`
  const control = `control-${run}`
  let ready = false
  for (let i = 0; i < 30 && !ready; i++) {
    try { ready = (await fetch(`${origin}/index.html?${control}`, { signal: AbortSignal.timeout(300) })).ok }
    catch { /* local Nginx is still starting */ }
    if (!ready) await setTimeout(100)
  }
  assert(ready, 'Isolated Nginx did not start')
  for (const [key, status, body, auth] of [
    ['success', 200, '{"channel_name":"fixture","mode":"read"}', true],
    ['unauthorized', 401, '{"channel_name":"fixture","mode":"read"}', false],
    ['invalid-json', 400, '{', true],
  ]) {
    const url = `${origin}${prefix}${key}`
    const headers = { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer fixture-${run}` } : {}) }
    const response = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(3000) })
    assert.equal(response.status, status)
    await response.arrayBuffer()
  }
  assert.deepEqual(seen, ['success', 'unauthorized', 'invalid-json'].map(key => prefix + key))
  const captured = spawnSync('docker', ['logs', name], { encoding: 'utf8', timeout: 5000 })
  assert.equal(captured.status, 0, 'Could not read Nginx container logs')
  const logs = captured.stdout + captured.stderr
  assert(logs.includes(control), 'Non-API control request must appear in the default access log')
  assert(!logs.includes(prefix), 'An API query marker appeared in Nginx logs')
  assert(!logs.includes(`fixture-${run}`), 'Authorization appeared in Nginx logs')
  console.log('Nginx: 200/401/400 proxied; API query and authorization markers absent, non-API access logging intact.')
} finally {
  try { docker('rm', '-f', name) } catch { /* no container if startup failed */ }
  backend.close()
  await rm(dir, { recursive: true, force: true })
}
