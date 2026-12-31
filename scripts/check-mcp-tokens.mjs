// pnpm build first. Default is a local, synthetic HTTP fixture.
// Live mode requires a new, empty, disposable loopback database.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { preview } from 'vite'
import { chromium } from 'playwright-core'
import { approved, protocolName, retired } from '../src/pages/settings/mcp-tokens/permissions.ts'
import { sandboxRpc } from './sandbox-mcp.mjs'
import { checkTokenUi } from './check-mcp-token-ui.mjs'
import { checkTokenKeyboard } from './check-mcp-token-keyboard.mjs'
import { checkSessions } from './check-mcp-sessions.mjs'

const { MCP_TEST_BACKEND: backend, SCREENSHOT_DIR: shots } = process.env
const bearer = backend ? process.env.MCP_TEST_WEB_BEARER : 'fixture'
if (backend) {
  assert.match(backend, /^http:\/\/127\.0\.0\.1:\d+$/)
  assert.ok(bearer && process.env.MCP_TEST_ISOLATED === 'yes', 'Confirm disposable generation first')
}
const path = '/api/v1/mcp-tokens'
const actor = kind => ({ id: randomUUID(), name: 'Twin', kind })
const agent = actor('agent'), owner = actor('human')
const directory = {
  actors: [owner, agent], cells: approved, catalog_version: 'v1', mapping_version: 'r8.8',
  completion_enabled: true, tools: [], prompts: [], resources: [], resource_templates: [], permissions: [],
}
for (const { capability_keys } of approved) {
  for (const key of capability_keys) {
    const kind = key.split(':')[0]
    directory[kind + 's'].push({ key, kind, name: protocolName(key), aliases: [], description: '' })
  }
}
const make = (actor, capability_keys, overrides = {}) => ({
  id: randomUUID(), actor: { id: actor.id, name: actor.name }, capability_keys,
  status: 'active', issued_at: new Date().toISOString(), revoked_at: null,
  grant_revision: '1', baseline: randomUUID(), retired_capability_keys: [],
  unknown_capability_keys: [], write_block: null, ...overrides,
})
const show = 'tool:document-show', bind = 'tool:document-bind_label', unbind = 'tool:document-unbind_label'
const initial = () => [
  make(agent, [show, 'tool:requirement_update']),
  make(agent, [bind], { retired_capability_keys: [retired[0]] }),
  make(agent, ['tool:document-reply_annotation']),
  make(owner, [show]), make(agent, [], { retired_capability_keys: retired }),
  make(agent, [bind], { write_block: 'restricted' }),
  make(agent, [bind], { write_block: 'unknown_key', unknown_capability_keys: ['tool:old'] }),
  make(agent, []), make(agent, [show], { status: 'actor_unavailable' }),
]
let rows = initial(), scenario = '', profiles, resolveSlow, catalogGate
const events = [], writes = [], errors = [], secrets = []
const wait = () => new Promise(resolve => { resolveSlow = resolve })
async function web(method, suffix, body, token = bearer, status = 200) {
  const response = await fetch(backend + path + suffix, {
    method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(10000),
  })
  assert.equal(response.status, status, method + ' ' + suffix)
  return status === 204 ? null : response.json()
}

async function fixture(route, suffix) {
  const req = route.request(), method = req.method()
  const send = (json, status = 200) => route.fulfill({ json, status, headers: { 'Cache-Control': 'no-store' } })
  const refuse = (status, error) => send({ error, message: 'The requested resource was not found.', details: {} }, status)
  if (method === 'GET' && writes.length) {
    if (scenario === 'revokeDenied') return refuse(401,'unauthorized')
    if (scenario === 'listFailed' || scenario === 'lateDenial') {
      if (!suffix) return refuse(503,'mcp_token_store_unavailable')
      if (scenario === 'lateDenial') {
        await catalogGate.promise
        return refuse(401,'unauthorized')
      }
    }
    if (scenario === 'fastDenial') {
      if (!suffix) return refuse(403,'forbidden')
      await catalogGate.promise
      return refuse(401,'unauthorized')
    }
  }
  if (suffix === '/catalog') return send(directory)
  if (method === 'GET' && scenario === 'readRefused' && writes.length === 2) return refuse(409,'grant_conflict')
  if (method === 'GET') return send({ tokens: rows, complete: true, catalog_version: directory.catalog_version })
  if (method === 'POST') {
    if (scenario === 'lostIssue') return route.abort()
    const body = req.postDataJSON()
    const credential = make(directory.actors.find(a => a.id === body.actor_id), body.capability_keys)
    rows.unshift(credential)
    const token = randomUUID()
    secrets.push(token)
    return send({ credential, token }, 201)
  }
  const row = rows.find(r => '/' + r.id === suffix)
  assert.ok(row)
  if (method === 'DELETE') {
    if (scenario === 'revokeDenied') return route.abort()
    row.status = 'revoked'
    row.revoked_at = new Date().toISOString()
    return route.fulfill({ status: 204 })
  }
  const change = req.postDataJSON()
  assert.deepEqual(Object.keys(change).sort(), ['actor_id','baseline','capability_keys','catalog_version','grant_revision','intent'])
  assert.equal(change.baseline, row.baseline)
  assert.equal(change.grant_revision, row.grant_revision)
  assert.equal(change.actor_id, row.actor.id)
  assert.equal(change.catalog_version, directory.catalog_version)
  if (row === rows[1]) {
    if (scenario === 'framework') return refuse(404,'not_found')
    if (scenario === 'html') return route.fulfill({ status: 404, contentType: 'text/html', body: 'Not found' })
    if (scenario === 'badJson') return route.fulfill({ status: 409, contentType:'application/json', body:'{' })
    if (scenario === 'malformed') return send({ error: 'grant_conflict' },409)
    if (scenario === 'mismatch') return refuse(404,'grant_conflict')
    if (scenario === 'invalid200') return send({ credential: {} })
    if (scenario === 'lostAuth') return refuse(401,'unauthorized')
    if (scenario === 'service') return refuse(503,'mcp_token_store_unavailable')
    if (['grant_target_unavailable','grant_conflict','grant_blocked','catalog_changed','completion_disabled'].includes(scenario))
      return refuse(409, scenario)
    if (scenario === 'invalid_completion') return refuse(422, scenario)
  }
  if (scenario === 'slow') await profiles
  row.capability_keys = change.capability_keys
  row.baseline = randomUUID()
  row.grant_revision = String(BigInt(row.grant_revision) + 1n)
  if (row === rows[1] && scenario === 'lost') return route.abort()
  if (row === rows[1] && scenario === 'drift') return send({ credential: { ...row, baseline: 'wrong' } })
  return send({ credential: row })
}

const server = await preview({ configFile: false, preview: {
  host: '127.0.0.1', port: 0, proxy: backend ? { '/api': { target: backend, changeOrigin: true } } : {},
} })
const origin = 'http://127.0.0.1:' + server.httpServer.address().port
if (shots) mkdirSync(shots, { recursive: true })
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const context = await browser.newContext({ locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1280, height: 900 }, hasTouch: true })
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  page.on('pageerror', e => errors.push(e.name))
  const logs = []
  page.on('console', msg => logs.push(msg.text()))
  await page.addInitScript(() => {
    if (location.protocol !== 'http:') return
    if (!localStorage.getItem('pmo-locale')) localStorage.setItem('pmo-locale', 'zh-CN')
    Object.defineProperty(navigator,'clipboard',{ value: { writeText: () => Promise.reject(new Error('denied')) } })
  })
  await page.routeWebSocket('**/socket/**', () => {})
  const intercept = async route => {
    const req = route.request(), url = new URL(req.url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/config.json') return route.fulfill({ json: { apiToken: bearer, resourceLinkAllowedHosts: [] } })
    if (!backend && url.pathname === '/api/v1/actors') {
      await profiles
      return route.fulfill({ json: { data: directory.actors.map(a => ({ ...a, description: 'Profile ' + a.kind, avatar_url: '/avatar.svg' })) } })
    }
    if (!backend && url.pathname === '/avatar.svg') return route.fulfill({
      contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"><circle cx="15" cy="15" r="14"/></svg>',
    })
    if (!url.pathname.startsWith(path)) {
      if (!backend && url.pathname.startsWith('/api/')) return route.fulfill({ json: { data: [] } })
      return route.continue()
    }
    assert.ok(req.headers().authorization === 'Bearer ' + bearer)
    const suffix = url.pathname.slice(path.length)
    events.push(req.method() + suffix)
    if (req.method() !== 'GET') writes.push({ method: req.method(), id: suffix.slice(1), body: req.postDataJSON() })
    if (!backend) return fixture(route,suffix)
    if (req.method() === 'PATCH' && writes.length === 2) {
      if (scenario === 'revokeSecond') await web('DELETE',suffix,null,bearer,204)
      if (scenario === 'lost') {
        const committed = await route.fetch({ maxRedirects: 0, maxRetries: 0 })
        assert.equal(committed.status(),200)
        return route.abort()
      }
    }
    return route.continue()
  }
  await page.route('**/*',intercept)
  const dialog = page.getByRole('dialog')
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const click = name => button(name,dialog).click()
  const toggle = name => dialog.getByRole('switch',{ name, exact: true })
  const row = id => page.getByRole('listitem').filter({ has: page.getByText(id, { exact: true }) }).first()
  const edit = id => row(id).getByRole('button',{ name: /^编辑/ }).click()
  const close = async () => {
    await click('关闭')
    await dialog.waitFor({ state: 'hidden' })
  }
  const batch = async () => {
    await button('补全所有 Agent 权限').click()
    await dialog.waitFor()
  }
  const shot = async (name, scope = dialog) => {
    if (shots) {
      await scope.waitFor()
      await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}))))
      await page.screenshot({ path: join(shots, name + '.png'), animations: 'disabled', mask: [page.locator('textarea')] })
    }
  }
  const open = async () => {
    writes.length = events.length = 0
    await page.goto(origin + '/settings/mcp-tokens')
    await row(rows[0].id).waitFor()
  }
  const absent = async () => {
    const snapshot = JSON.stringify([await context.storageState({ indexedDB: true }), logs,
      await page.evaluate(() => [location.href, Object.entries(sessionStorage), document.body.innerText])])
    assert.ok(secrets.every(s => !snapshot.includes(s)), 'Credential escaped its reveal')
  }

  if (backend) {
    const catalog = await web('GET','/catalog')
    assert.equal((await web('GET','')).tokens.length, 0)
    assert.ok(catalog.completion_enabled && catalog.mapping_version === 'r8.8')
    const active = catalog.actors.find(a => a.kind === 'agent')
    assert.ok(active, 'Seed an eligible synthetic agent')
    // Exact legacy subsets are fixture inputs, not options on the new UI.
    const tokens = new Map()
    const issue = async capability_keys => {
      const issued = await web('POST','',{ actor_id: active.id, capability_keys, catalog_version: catalog.catalog_version },bearer,201)
      tokens.set(issued.credential.id,issued.token)
      secrets.push(issued.token)
      return issued
    }
    const read = async id => (await web('GET','')).tokens.find(t => t.id === id)
    for (const key of [show, bind, 'tool:document-reply_annotation']) await issue([key])
    rows = (await web('GET','')).tokens
    const target = rows.find(x => x.capability_keys.includes(show))
    assert.equal((await web('PATCH','/' + target.id,{ capability_keys: [] },bearer,409)).error,'grant_blocked')
    assert.deepEqual((await web('GET','')).tokens,rows)
    await web('GET','',null,tokens.get(target.id),401)
    scenario = 'revokeSecond'
    await open()
    await batch()
    const refusal = page.waitForResponse(r => r.request().method() === 'PATCH' && r.url().endsWith('/' + rows[1].id))
    await click('确认补全')
    const refused = await refusal
    assert.equal(refused.status(),409)
    assert.equal((await refused.json()).error,'grant_target_unavailable')
    await dialog.getByText(/未保存/).waitFor()
    await button('关闭',dialog).waitFor()
    assert.deepEqual(writes.map(w => w.id), rows.map(r => r.id))
    assert.equal(await dialog.getByText('已核实',{ exact: true }).count(),2)
    const rpc = (method,params) => sandboxRpc(backend + '/mcp',tokens.get(target.id),method,params)
    const discoveredNames = (await rpc('tools/list')).result.tools.map(t => t.name)
    assert.ok(discoveredNames.includes('document-list'))
    assert.ok(!discoveredNames.includes('reference-resolve') && !discoveredNames.includes('link-convert'))
    assert.ok(!(await rpc('tools/call',{ name: 'document-list',arguments: {} })).result.isError)
    assert.ok((await rpc('tools/call',{ name: 'document-list_labels',arguments: {} })).error)
    assert.ok((await rpc('tools/call',{ name: 'reference-resolve',arguments: { input: 'rinto://draft_book/01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c15' } })).error)
    assert.ok((await rpc('tools/call',{ name: 'link-convert',arguments: { input: 'rinto://draft_book/01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c15' } })).error)
    await close()
    await absent()
    console.log('PASS isolated conditional PATCH, target revocation, exact MCP discovery and dispatch')
    scenario = 'lost'
    const partials = []
    for (const key of [show,bind,show]) partials.push((await issue([key])).credential)
    rows = (await web('GET','')).tokens
    const queue = rows.filter(r => partials.some(p => p.id === r.id))
    await open()
    await batch()
    await click('确认补全')
    await dialog.getByText('结果未确认',{exact:true}).waitFor()
    await dialog.getByText('未执行',{exact:true}).waitFor()
    assert.deepEqual(writes.map(w => w.id),queue.slice(0,2).map(t => t.id))
    assert.equal((await read(queue[1].id)).grant_revision,'2')
    assert.deepEqual(await read(queue[2].id),queue[2])
    await close()
    console.log('PASS response lost after real commit; no replay or subsequent write')
    scenario = ''
    if (process.env.MCP_TEST_NODE_A) {
      const save = async action => {
        await click(action)
        await dialog.getByText('已核实',{exact:true}).waitFor()
        await close()
      }
      await checkSessions({
        backend,bearer,issue,read,sibling:queue[2],
        async complete(id) {
          await open()
          await edit(id)
          await click('再次保存并补全本枚')
          await save('确认补全')
          assert.equal(writes.length,1)
          assert.equal(writes[0].body.capability_keys.length,9)
        },
        async clear(id) {
          await edit(id)
          await toggle('文档 · 读').click()
          await click('保存')
          await save('确认保存')
          assert.deepEqual(writes.at(-1).body.capability_keys,[])
        },
        async revoke(id) {
          await row(id).getByRole('button',{name:/^撤销/}).click()
          await click('撤销')
          await dialog.waitFor({ state:'hidden' })
          assert.equal((await read(id)).status,'revoked')
        },
      })
    } else console.log('SKIP paired session checks: missing MCP_TEST_NODE_A')

    // Two actual tabs both pass preflight at R=1. Hold completion at the transport
    // boundary while the other tab saves a different scope, then release it.
    const { credential } = await issue([show])
    const id = credential.id
    await open()
    await edit(id)
    await click('再次保存并补全本枚')
    const other = await context.newPage()
    other.setDefaultTimeout(6000)
    other.on('pageerror', e => errors.push(e.name))
    await other.routeWebSocket('**/socket/**', () => {})
    await other.route('**/*',intercept)
    await other.goto(origin + '/settings/mcp-tokens')
    const entry = other.getByRole('listitem').filter({has: other.getByText(id,{exact:true})})
    await entry.getByRole('button',{name:/^编辑/}).click()
    const review = other.getByRole('dialog')
    await review.getByRole('switch',{name:'标签 · 读',exact:true}).click()
    await button('保存',review).click()
    const url = origin + path + '/' + id
    const held = Promise.withResolvers()
    await page.route(url,route => { held.resolve(route) },{ times:1 })
    const pending = page.waitForRequest(r => r.url() === url && r.method() === 'PATCH')
    await click('确认补全')
    await pending
    const blocked = await held.promise
    try {
      await button('确认保存',review).click()
      await review.getByText('已核实',{exact:true}).waitFor()
    } finally {
      await blocked.fallback()
    }
    await dialog.getByText(/未保存/).waitFor()
    const rejected = await blocked.request().response()
    assert.equal(rejected.status(),409)
    assert.equal((await rejected.json()).error,'grant_conflict')
    assert.deepEqual(writes.map(w => [w.id,w.body.grant_revision,w.body.intent]),[[id,'1','replace'],[id,'1','complete']])
    const winner = await read(id)
    assert.equal(winner.grant_revision,'2')
    assert.deepEqual(winner.capability_keys.toSorted(),[show,'tool:label-list'])
    await close()
    await other.close()
    console.log('PASS two tabs: stale completion cannot overwrite a verified ordinary edit')
    await absent()
  } else {
    profiles = wait()
    await open()
    await button('签发 Token').tap()
    const choice = dialog.getByRole('group',{ name: 'Multica Agent' }).getByRole('radio')
    await choice.waitFor()
    assert.equal(await choice.isChecked(),false)
    await choice.hover()
    const bounds = await choice.boundingBox()
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
    await page.mouse.down()
    resolveSlow()
    await dialog.getByText('Profile agent').waitFor()
    await page.mouse.up()
    assert.equal(await choice.isChecked(),true, 'Late avatar/profile moved the pressed target')
    await dialog.locator('img[src="/avatar.svg"]').first().waitFor()
    await click('签发 Token')
    await click('取消')
    assert.ok(await button('签发 Token',dialog).evaluate(el => document.activeElement === el))
    assert.ok(await choice.isChecked())
    await click('签发 Token')
    assert.equal(writes.length,0)
    await click('确认签发')
    await dialog.locator('textarea').waitFor()
    assert.deepEqual(writes[0].body,{ actor_id: agent.id, capability_keys: [], catalog_version: 'v1' })
    await click('复制 Token')
    await dialog.getByText(/无法自动复制/).waitFor()
    await close()
    await absent()
    await row(rows[0].id).getByRole('button',{ name: /^撤销/ }).click()
    assert.ok(await button('取消',dialog).evaluate(el => document.activeElement === el))
    await click('取消')
    assert.equal(writes.length,1)
    await row(rows[0].id).getByRole('button',{ name: /^撤销/ }).click()
    await click('撤销')
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(writes[1].method,'DELETE')
    rows = initial()
    // A retained creation capability on a second credential shares one warning
    // with a newly added one; a content-only credential differs from a detail-only one.
    rows[1].capability_keys.push('tool:requirement_create','tool:requirement_update')
    rows.push(make(agent,['tool:document-get_content']))
    await open()
    await batch()
    assert.equal(await dialog.getByText(/首个子需求/).count(),1)
    const risk = dialog.locator('#grant-risks')
    assert.ok((await risk.innerText()).includes('新增创建 ' + rows[0].id))
    assert.ok((await risk.innerText()).includes('保留创建 ' + rows[1].id))
    const docNew = id => dialog.locator('section').filter({ hasText: id }).locator('p').filter({ hasText: /新增：/ }).first().innerText()
    assert.match(await docNew(rows[0].id), /各作者工作稿/)
    assert.doesNotMatch(await docNew(rows[0].id), /详情与版本索引/)
    assert.match(await docNew(rows.at(-1).id), /详情与版本索引/)
    assert.doesNotMatch(await docNew(rows.at(-1).id), /各作者工作稿/)
    await click('取消')
    assert.equal(writes.length,0)
    rows = initial()
    await checkTokenKeyboard({ page, dialog, open, shot, row, writes, reset: () => {
      rows = initial()
      scenario = 'lost'
      return rows
    } })
    rows = initial()
    scenario = ''
    await checkTokenUi({ page, dialog, open, shot, rows, row, writes })
    await row(rows[0].id).getByText('查看权限',{ exact:true }).click()
    await row(rows[0].id).getByRole('button',{ name:/查看差异/ }).first().click()
    // Difference navigation refreshes the snapshot before mounting the editor.
    // Wait for its actual focus target even when screenshots are disabled.
    const read = toggle('文档 · 读')
    await read.and(dialog.locator(':focus')).waitFor({ state:'visible' })
    assert.equal(await dialog.getByRole('switch').count(),47)
    await shot('edit')
    await read.press('Space')
    await read.press('Enter')
    assert.ok(await button('保存',dialog).isDisabled())
    await toggle('标签 · 读').click()
    assert.ok(await button('再次保存并补全本枚',dialog).isDisabled())
    await click('保存')
    await click('取消')
    await click('保存')
    await click('确认保存')
    await dialog.getByText('已核实',{ exact: true }).waitFor()
    assert.equal(writes[0].body.intent,'replace')
    assert.deepEqual(writes[0].body.capability_keys.sort(),[show,'tool:requirement_update','tool:label-list'].sort())
    await close()
    await edit(rows[0].id)
    await dialog.getByRole('searchbox').fill('反链')
    await click('再次保存并补全本枚')
    await dialog.getByText(/首个子需求/).waitFor()
    await click('取消')
    assert.equal(await dialog.getByRole('searchbox').inputValue(),'反链')
    await click('再次保存并补全本枚')
    await click('确认补全')
    await dialog.getByText('已核实',{ exact: true }).waitFor()
    assert.equal(writes.length,2)
    assert.equal(writes[1].body.capability_keys.length,12)
    await close()

    // Clearing business grants is not revocation. Neither edit sends historical keys.
    await edit(rows[1].id)
    await toggle('文档 · 标签绑定／解绑').tap()
    await click('保存')
    await click('确认保存')
    await dialog.getByText('已核实',{ exact: true }).waitFor()
    assert.deepEqual(writes.at(-1).body.capability_keys,[])
    assert.deepEqual(rows[1].retired_capability_keys,[retired[0]])
    assert.equal(rows[1].status,'active')
    await close()

    // Leaving the page never schedules the next credential, even if the in-flight write committed.
    rows = initial()
    scenario = 'slow'
    await open()
    await batch()
    profiles = wait()
    const sent = page.waitForRequest(req => req.method() === 'PATCH')
    await click('确认补全')
    await sent
    await page.goto('about:blank')
    resolveSlow()
    await page.goto(origin + '/settings/mcp-tokens')
    await row(rows[0].id).waitFor()
    assert.equal(writes.length,1)
    // The list and catalog race on reconciliation. A current denial always wins;
    // a 503 by itself is an uncertain write, never a loss of authorization.
    for (const fault of ['listFailed','lateDenial','fastDenial','revokeDenied']) {
      rows = initial()
      scenario = fault
      await open()
      if (fault === 'revokeDenied') {
        await row(rows[0].id).getByRole('button',{ name:/^撤销/ }).click()
        await click('撤销')
      } else {
        await batch()
        catalogGate = Promise.withResolvers()
        const failed = page.waitForResponse(r => r.url() === origin + path && r.status() >= 400)
        await click('确认补全')
        const response = await failed
        if (fault === 'lateDenial') {
          await response.finished()
          await page.evaluate(() => new Promise(requestAnimationFrame))
          catalogGate.resolve()
        }
      }
      if (fault === 'listFailed') {
        await dialog.getByText('结果未确认',{exact:true}).waitFor()
        assert.equal(writes.length,1)
        await close()
        continue
      }
      await page.getByText(/需要有效的 PMO 网页凭据/).waitFor()
      assert.equal(await dialog.count(),0)
      assert.equal(await page.getByRole('listitem').filter({hasText:'Twin'}).count(),0)
      const content = await page.locator('body').innerText()
      assert.ok(rows.every(t => !content.includes(t.id)))
      assert.doesNotMatch(content,/Twin|结果未确认|文档 · 读/)
      assert.ok(await button('签发 Token').isDisabled())
      assert.ok(await button('补全所有 Agent 权限').isDisabled())
      scenario = ''
      await button('刷新清单与目录').click()
      await row(rows[0].id).waitFor()
      if (fault === 'fastDenial') {
        // A delayed sibling of an already denied read must not lock the new snapshot.
        const stale = page.waitForResponse(r => r.url().endsWith(path + '/catalog') && r.status() === 401)
        catalogGate.resolve()
        await stale
        await page.evaluate(() => new Promise(requestAnimationFrame))
        assert.ok(await row(rows[0].id).isVisible())
      }
      assert.equal(await dialog.count(),0)
      assert.deepEqual(writes.map(w => w.method),[fault === 'revokeDenied' ? 'DELETE' : 'PATCH'])
    }
    scenario = 'lostIssue'
    await open()
    await button('签发 Token').click()
    await choice.click()
    await toggle('文档 · 标签绑定／解绑').click()
    await click('签发 Token')
    await click('确认签发')
    await dialog.getByText(/未收到有效的签发结果/).waitFor()
    assert.equal(writes.length,1)
    assert.deepEqual(writes[0].body.capability_keys.sort(),[bind,unbind].sort())
    await close()

    for (const scenarioName of ['ok','grant_target_unavailable','grant_conflict','grant_blocked','invalid_completion',
      'catalog_changed','completion_disabled','framework','html','mismatch','malformed','badJson','readRefused','invalid200','service','lost','drift','slow','lostAuth']) {
      rows = initial()
      scenario = scenarioName
      await open()
      await page.getByRole('searchbox').fill(rows[0].id)
      await batch()
      assert.equal(writes.length,0)
      await dialog.getByText(new RegExp(rows[1].id)).waitFor()
      if (scenario === 'ok') {
        await shot('preview')
        await click('取消')
        assert.equal(writes.length,0)
        await batch()
      }
      const started = scenario === 'slow' ? page.waitForRequest(req => req.method() === 'PATCH') : null
      if (scenario === 'slow') profiles = wait()
      await button('确认补全',dialog).evaluate(el => { el.click(); el.click() })
      if (scenario === 'slow') {
        await started
        await click('停止后续')
        resolveSlow()
      }
      if (scenario === 'lostAuth') {
        await dialog.waitFor({ state: 'hidden' })
        assert.equal(await page.getByText(rows[0].id).count(),0)
        assert.equal(writes.length,2)
        continue
      }
      await button('关闭',dialog).waitFor()
      const local = ['grant_target_unavailable','grant_conflict','grant_blocked','invalid_completion'].includes(scenario)
      const count = scenario === 'slow' ? 1 : local || scenario === 'ok' ? 3 : 2
      assert.deepEqual(writes.map(w => w.id),rows.slice(0,count).map(r => r.id),scenario)
      assert.ok(writes.every(w => w.body.intent === 'complete'))
      assert.equal(writes[0].body.capability_keys.length,11)
      if (count > 1) assert.deepEqual(writes[1].body.capability_keys.sort(), [bind,unbind].sort())
      assert.equal(await dialog.getByText('已核实',{exact:true}).count(), scenario === 'ok' ? 3 : local ? 2 : 1)
      if (count === 2) {
        await dialog.getByText('未执行',{exact:true}).waitFor()
        if (['catalog_changed','completion_disabled'].includes(scenario)) await dialog.getByText(/未保存/).waitFor()
        else await dialog.getByText('结果未确认',{ exact:true }).waitFor()
      }
      if (scenario === 'lost') await shot('uncertain')
      await close()
      if (scenario === 'ok') {
        await batch()
        assert.equal(await button('确认补全',dialog).count(),0)
        await close()
      }
    }
    rows = initial()
    scenario = ''
    await open()
    await button('签发 Token').click()
    await choice.click()
    await click('签发 Token')
    await click('确认签发')
    await dialog.locator('textarea').waitFor()
    await page.reload()
    await row(rows[0].id).waitFor()
    await absent()

    rows = initial()
    await open()
    await batch()
    rows[0].grant_revision = '3'
    await click('确认补全')
    await dialog.getByText(/未提交/).waitFor()
    assert.equal(writes.length,0)
    await close()
    await open()
    await batch()
    await click('取消')
    directory.completion_enabled = false
    await open()
    assert.ok(await button('补全所有 Agent 权限').isDisabled())
    await edit(rows[0].id)
    assert.equal(await button('再次保存并补全本枚',dialog).count(),0)
    await click('取消')
    // Retired tool:reference-resolve renders separately from label history and allows explicit link-convert toggle without dropping history.
    rows = initial()
    const refOnly = make(agent, [], { retired_capability_keys: ['tool:reference-resolve'] })
    const refWithActive = make(agent, [bind], { retired_capability_keys: ['tool:reference-resolve'] })
    rows.push(refOnly, refWithActive)
    await open()
    const refOnlyText = await row(refOnly.id).innerText()
    assert.match(refOnlyText, /无可用业务权限，原引用解析已退役（tool:reference-resolve），不能授予链接转换/)
    assert.doesNotMatch(refOnlyText, /原文档标签查询已移除/)
    const mixedHistoryText = await row(rows[4].id).innerText()
    assert.match(mixedHistoryText, /无可用业务权限，原文档标签查询已移除：单篇绑定 · 文档库候选/)
    assert.match(mixedHistoryText, /原引用解析已退役（tool:reference-resolve），不能授予链接转换/)
    await edit(refWithActive.id)
    const linkToggle = toggle('链接转换 · 特殊操作')
    assert.equal(await linkToggle.getAttribute('aria-checked'), 'false')
    await linkToggle.click()
    await click('保存')
    await click('确认保存')
    await dialog.getByText('已核实',{ exact: true }).waitFor()
    assert.deepEqual(writes.at(-1).body.capability_keys.toSorted(), [bind, 'tool:link-convert'].toSorted())
    assert.deepEqual(refWithActive.retired_capability_keys, ['tool:reference-resolve'])
    await close()
    await edit(refWithActive.id)
    await toggle('链接转换 · 特殊操作').click()
    await click('保存')
    await click('确认保存')
    await dialog.getByText('已核实',{ exact: true }).waitFor()
    assert.deepEqual(writes.at(-1).body.capability_keys, [bind])
    assert.deepEqual(refWithActive.retired_capability_keys, ['tool:reference-resolve'])
    await close()

    // Emergency unpublish of tool:link-convert yields a valid 34-cell subset: credentials holding it
    // stay visible with unknown_key (not editable, revocable), and recover on republication.
    const savedTools = directory.tools
    const savedCells = directory.cells
    const savedVersion = directory.catalog_version
    const heldNew = make(agent, [show], { unknown_capability_keys: ['tool:link-convert'], write_block: 'unknown_key' })
    rows = [rows[0], heldNew]
    directory.tools = savedTools.filter(t => t.key !== 'tool:link-convert')
    directory.cells = savedCells.filter(c => c.resource !== 'reference')
    directory.catalog_version = 'v2-unpublished'
    await open()
    const suspendedText = await row(heldNew.id).innerText()
    assert.match(suspendedText, /含未知历史，不能安全修改/)
    assert.match(suspendedText, /未知历史：tool:link-convert/)
    assert.equal(await row(heldNew.id).locator('[data-edit-token]').count(), 0)
    assert.ok(await row(heldNew.id).getByRole('button',{ name: /^撤销/ }).isEnabled())
    assert.equal(await row(rows[0].id).locator('[data-edit-token]').count(), 1)
    directory.tools = savedTools
    directory.cells = savedCells
    directory.catalog_version = 'v3-republished'
    heldNew.capability_keys = [show, 'tool:link-convert']
    heldNew.unknown_capability_keys = []
    heldNew.write_block = null
    await open()
    assert.equal(await row(heldNew.id).locator('[data-edit-token]').count(), 1)
    directory.catalog_version = savedVersion

    directory.completion_enabled = true
    const mergedTemplates = directory.resource_templates
    for (const [staleVersion, excluded] of [
      ['r8.2', []],
      ['r8.5', ['requirement_history', 'requirement_annotation', 'fact_annotation', 'habit_annotation', 'business_search']],
      ['r8.6', ['case']],
      ['unsupported', []],
    ]) {
      rows = initial()
      directory.mapping_version = staleVersion
      const removed = new Set(savedCells.filter(c => excluded.includes(c.resource)).flatMap(c => c.capability_keys))
      directory.cells = savedCells.filter(c => !excluded.includes(c.resource))
      directory.tools = savedTools.filter(item => !removed.has(item.key))
      directory.resource_templates = mergedTemplates.filter(item => !removed.has(item.key))
      await open()
      assert.ok(await button('签发 Token').isDisabled())
      assert.ok(await button('补全所有 Agent 权限').isDisabled())
      assert.equal(await row(rows[0].id).locator('[data-edit-token]').count(), 0)
      const revoke = row(rows[0].id).getByRole('button', { name: /^撤销/ })
      assert.ok(await revoke.isEnabled())
      if (staleVersion === 'r8.6') {
        await revoke.click()
        await click('撤销')
        await dialog.waitFor({ state: 'hidden' })
        assert.deepEqual(writes.map(w => w.method), ['DELETE'])
      }
      await absent()
    }
    directory.mapping_version = 'r8.8'
    directory.cells = savedCells
    directory.tools = savedTools
    directory.resource_templates = mergedTemplates
  }
  assert.deepEqual(errors,[])
  if (!backend) console.log('PASS issue, revoke, reversible edits, explicit completion, eligibility and serial stop/continue paths')
} finally {
  await browser?.close()
  await server.close()
}
