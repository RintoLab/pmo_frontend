// Run via run-draftbook-business-paired.sh with DRAFT_BOOK_QA_NGINX=yes.
// The pinned Nginx image and shipped config proxy to the disposable Phoenix server.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const backend = /^http:\/\/127\.0\.0\.1:(\d+)$/.exec(process.env.DRAFT_BOOK_QA_ORIGIN ?? '')
assert.equal(process.env.DRAFT_BOOK_QA_ISOLATED, 'yes')
assert.ok(backend, 'Use the isolated loopback Phoenix endpoint')
const root = new URL('../', import.meta.url)
const dockerfile = await readFile(new URL('Dockerfile', root), 'utf8')
const image = dockerfile.match(/^FROM (nginx:\S+@sha256:[a-f0-9]+)$/m)?.[1]
assert.ok(image, 'Test against the same pinned Nginx image as the Web build')
const template = await readFile(new URL('deploy/nginx/pmo_frontend.conf.template', root), 'utf8')
const upstream = await readFile(new URL('deploy/nginx/compose-upstream.conf', root), 'utf8')
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', timeout: 20_000 })
const id = randomUUID()
const name = `pmo-draftbook-search-${id}`
const dir = await mkdtemp(join(tmpdir(), 'pmo-draftbook-search-'))
let container
try {
  const reserve = createServer()
  await new Promise((resolve, reject) => reserve.listen(0, '127.0.0.1', resolve).once('error', reject))
  const { port } = reserve.address()
  await new Promise(resolve => reserve.close(resolve))
  const config = join(dir, 'default.conf')
  const upstreamConfig = join(dir, 'upstream.conf')
  // The disposable API is listening on the host loopback, not Compose DNS.
  // Only substitute listener/address and the normal Dockerfile placeholders.
  assert.ok(upstream.includes('server api:4000 resolve;'))
  await writeFile(upstreamConfig, upstream.replace('server api:4000 resolve;', `server 127.0.0.1:${backend[1]};`), { mode: 0o644 })
  await writeFile(config, template.replace('listen 80 default_server;', `listen 127.0.0.1:${port} default_server;`)
    .replace('    listen [::]:80 default_server;\n', '')
    .replace('__DEPLOY_ROOT__/current', '/usr/share/nginx/html')
    .replaceAll('__BACKEND_UPSTREAM__', 'http://pmo_api'), { mode: 0o644 })
  container = docker('run', '--pull=never', '-d', '--name', name, '--network', 'host',
    '-v', `${config}:/etc/nginx/conf.d/default.conf:ro`, '-v', `${upstreamConfig}:/etc/nginx/conf.d/upstream.conf:ro`, image).trim()
  const version = spawnSync('docker', ['exec', container, 'nginx', '-v'], { encoding: 'utf8', timeout: 5000 })
  assert.equal(version.status, 0)
  console.log(`${(version.stdout + version.stderr).trim()} (${image})`)
  const origin = `http://127.0.0.1:${port}`
  const control = `control=${id}`
  let ready = false
  for (let attempt = 0; attempt < 35 && !ready; attempt++) {
    try { ready = (await fetch(`${origin}/index.html?${control}`, { signal: AbortSignal.timeout(300) })).ok }
    catch { /* Wait only for this disposable container. */ }
    if (!ready) await wait(100)
  }
  assert.ok(ready, 'Nginx must serve its control request')

  async function rest(path, status, payload) {
    const response = await fetch(`${origin}${path}`, {
      ...(payload ? { method: 'POST', body: JSON.stringify(payload) } : {}),
      headers: { Authorization: 'Bearer test-actor-token', 'Content-Type': 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(10_000),
    })
    assert.equal(response.status, status, `Unexpected proxy/API status for ${path.split('?')[0]}`)
    if (status === 414) { await response.arrayBuffer(); return }
    return response.json()
  }
  function target(q, limit, cursor) {
    const params = new URLSearchParams({ q, sources: 'draft_book_item', limit: String(limit) })
    if (cursor) params.set('cursor', cursor)
    return `/api/v1/business-search?${params}`
  }
  const lineBytes = path => Buffer.byteLength(`GET ${path} HTTP/1.1\r\n`)
  const reviewed = '甲'.repeat(1365) + 'a'
  const allEncoded = '甲'.repeat(1364) + '💡'
  const book = (await rest('/api/v1/worksets', 201, { title: 'Isolated Nginx search budget' })).data
  for (const [label, term, expectedLine] of [['CJK + ASCII', reviewed, 12360], ['CJK + emoji', allEncoded, 12362]]) {
    assert.equal(Buffer.byteLength(term), 4096)
    const ids = []
    for (const marker of ['first', 'second']) {
      const { data } = await rest(`/api/v1/worksets/${book.id}/documents`, 201, { title: `${label} ${marker}`, markdown: term })
      ids.push(data.id)
    }
    const defaultPage = target(term, 20)
    assert.equal(lineBytes(defaultPage), expectedLine)
    const full = (await rest(defaultPage, 200)).data
    assert.equal(full.total, 2)
    assert.deepEqual(new Set(full.items.map(item => item.document_id)), new Set(ids))
    const first = (await rest(target(term, 1), 200)).data
    assert.equal(first.total, 2)
    assert.equal(first.items.length, 1)
    assert.ok(typeof first.next_cursor === 'string' && first.next_cursor.length > 0, 'Use the actual API continuation cursor')
    const next = target(term, 1, first.next_cursor)
    assert.ok(lineBytes(next) > 12_360 && lineBytes(next) <= 16_384)
    const second = (await rest(next, 200)).data
    assert.equal(second.total, 2)
    assert.equal(second.items.length, 1)
    assert.equal(second.next_cursor, null)
    assert.notEqual(first.items[0].document_id, second.items[0].document_id)
    assert.deepEqual(new Set([first.items[0].document_id, second.items[0].document_id]), new Set(ids))
    console.log(`${label}: 4096 UTF-8 bytes, default ${expectedLine} B and real cursor ${lineBytes(next)} B; upstream 200.`)
  }
  const budget = target(allEncoded, 50, 'A'.repeat(2048))
  assert.equal(lineBytes(budget), 14418)
  assert.equal((await rest(budget, 400)).error, 'bad_request', 'Full budget must reach API cursor validation')
  assert.equal((await rest(target(allEncoded + 'a', 50), 422)).error, 'validation_error', 'Keep the domain limit')
  const tooLong = target('甲'.repeat(2000), 50)
  assert.ok(lineBytes(tooLong) > 16_384)
  await rest(tooLong, 414)
  const captured = spawnSync('docker', ['logs', container], { encoding: 'utf8', timeout: 5000 })
  assert.equal(captured.status, 0, 'Read the disposable Nginx logs')
  const logs = captured.stdout + captured.stderr
  assert.ok(logs.includes(control), 'Non-API combined access logging is still enabled')
  assert.ok(logs.includes('"[request line too long]" 414'), 'Keep the 414 status, not the unfinished request line')
  assert.doesNotMatch(logs, /business-search|%e7%94%b2|甲甲|test-actor-token/i, 'Neither accepted API requests nor rejected long query prefixes appear in access logs')
  console.log('Shipped Nginx template: legal search/cursor budget reached Phoenix, 16 KiB cap retained, query prefixes absent from access logs.')
} finally {
  try { if (container) docker('rm', '-f', container) }
  finally { await rm(dir, { recursive: true, force: true }) }
}
