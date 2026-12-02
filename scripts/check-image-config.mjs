// node scripts/check-image-config.mjs LOCAL_FRONTEND_IMAGE LOCAL_RELEASE_BACKEND_IMAGE
// Uses only a disposable database, generated credentials and a loopback browser.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const [frontend, backend] = process.argv.slice(2)
assert(frontend && backend, 'Pass local frontend and backend image references')
const directory = await mkdtemp(join(tmpdir(), 'pmo-config-'))
const secret = () => randomBytes(32).toString('hex')
const token = secret(), sentinel = secret(), password = secret()
const project = 'pmo-config-' + randomBytes(8).toString('hex')
const yaml = join(directory, 'compose.json')
const dc = (...args) => execFileSync('docker', ['compose', '-p', project, '--env-file', '/dev/null', '-f', yaml, ...args], { encoding: 'utf8' })
const health = test => ({ test: ['CMD-SHELL', test], interval: '1s', timeout: '4s', retries: 60 })
const listener = createServer()
await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve))
const { port } = listener.address()
await new Promise(resolve => listener.close(resolve))
const origin = 'http://127.0.0.1:' + port
const configFile = join(directory, 'frontend.env')
const writeEnv = host => writeFile(configFile, `RESOURCE_LINK_ALLOWED_HOSTS=${host}\nAPI_TOKEN=${token}\nRINTO_TOKEN=${sentinel}\n`, { mode: 0o600 })

await writeFile(yaml, JSON.stringify({
  networks: { sandbox: { internal: true }, loopback: {} },
  services: {
    db: {
      image: 'pgvector/pgvector@sha256:b513c48566e4777cd3370451400000c78eda6a08131d68f4c31d4a76f27bd8fd',
      networks: ['sandbox'], environment: { POSTGRES_DB: 'smoke', POSTGRES_PASSWORD: password },
      healthcheck: health('pg_isready -h 127.0.0.1 -U postgres'),
    },
    api: {
      image: backend, networks: ['sandbox'], environment: {
        DATABASE_URL: `ecto://postgres:${password}@db/smoke`, SECRET_KEY_BASE: secret(),
        RINTO_TOKEN: token, RINTO_OWNER_NAME: 'Smoke', BROWSER_ORIGINS: origin,
        RINTO_STORAGE_ROOT: '/tmp/smoke-attachments', PORT: '4000', RELEASE_DISTRIBUTION: 'none',
      },
      healthcheck: health('curl -fsS -o /dev/null -H "Authorization: Bearer $$RINTO_TOKEN" http://127.0.0.1:4000/api/v1/actors/me'),
    },
    web: {
      image: frontend, networks: ['sandbox', 'loopback'], ports: [`127.0.0.1:${port}:80`],
      env_file: [configFile], healthcheck: health('wget -q -O /dev/null http://127.0.0.1/config.json'),
    },
  },
}), { mode: 0o600 })

let browser
try {
  await writeEnv('a.example')
  dc('up', '--pull', 'never', '--wait', 'db')
  dc('run', '--pull', 'never', '--rm', '-T', 'api', 'bin/pmo_backend', 'eval',
    'RintoPMO.Release.migrate(); RintoPMO.Release.setup_human(); RintoPMO.Release.seed_prompt_shortcuts()')
  dc('up', '--pull', 'never', '--wait', 'api', 'web')
  assert.equal((await fetch(origin + '/api/v1/actors/me')).status, 401)
  const ids = []
  for (const title of ['Fixture A', 'Fixture B']) {
    const response = await fetch(origin + '/api/v1/documents', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ title, markdown: title }),
    })
    assert.equal(response.status, 201)
    ids.push((await response.json()).data.id)
  }
  const links = ids.map((id, i) => `https://${i ? 'b' : 'a'}.example/documents/${id}`)
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage()
  const images = new Set()
  for (const i of [0, 1]) {
    if (i) {
      await writeEnv('b.example')
      dc('up', '--no-deps', '--force-recreate', '--pull', 'never', '--wait', 'web')
    }
    images.add(execFileSync('docker', ['inspect', '-f', '{{.Image}}', dc('ps', '-q', 'web').trim()], { encoding: 'utf8' }).trim())
    const configResponse = page.waitForResponse(origin + '/config.json')
    if (i) await page.reload()
    else await page.goto(origin + '/conversations')
    const response = await configResponse
    assert.match(response.headers()['cache-control'], /no-store/)
    assert(!(await response.text()).includes(sentinel), 'backend-only sentinel in JSON')
    const config = await response.json()
    assert.deepEqual(config.resourceLinkAllowedHosts, [i ? 'b.example' : 'a.example'])
    assert(config.apiToken === token, 'expected the isolated browser credential')
    const editor = page.locator('[contenteditable="plaintext-only"]').first()
    await editor.fill(links.join(' '))
    await editor.locator('[data-reference-token]').getByText(i ? 'Fixture B' : 'Fixture A').waitFor()
    assert((await editor.innerText()).includes(links[1 - i]), 'other host must remain literal')

    // Authenticated real Phoenix handshake through the same nginx endpoint.
    assert(await page.evaluate(async () => {
      const { apiToken } = await (await fetch('/config.json', { cache: 'no-store' })).json()
      const url = new URL('/socket/websocket', location.href)
      url.protocol = 'ws:'
      url.search = new URLSearchParams({ vsn: '2.0.0', token: apiToken })
      return new Promise(resolve => {
        const socket = new WebSocket(url)
        const timer = setTimeout(() => { socket.close(); resolve(false) }, 5000)
        socket.onopen = () => { clearTimeout(timer); socket.close(); resolve(true) }
        socket.onerror = () => { clearTimeout(timer); resolve(false) }
      })
    }), 'Phoenix socket refused browser')
    dc('exec', '-T', 'web', 'sh', '-ec', 'if grep -rFq "$RINTO_TOKEN" /usr/share/nginx/html; then exit 1; fi')
    assert(!dc('logs', 'web').includes(sentinel), 'sentinel in web logs')
  }
  assert.equal(images.size, 1)
  const unexpected = []
  page.on('request', req => { if (new URL(req.url()).pathname.startsWith('/api/')) unexpected.push(true) })
  await page.route('**/config.json', r => r.fulfill({ status: 503 }))
  await page.reload()
  await page.getByRole('alert').getByText(/config.json/).waitFor()
  assert.equal(unexpected.length, 0)
  console.log('PASS:', [...images][0], 'A/B same-origin reload, literal vs resolved links, authenticated API/WS, no-store, sentinel absent, load failure blocks app')
} finally {
  try { await browser?.close(); dc('down', '-v', '--remove-orphans') }
  finally { await rm(directory, { recursive: true, force: true }) }
}
