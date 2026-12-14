// Run after pnpm build. An optional loopback backend must be an empty disposable
// sandbox with an enabled owner and Multica agent, and the existing web Bearer.
// Run without MCP_TEST_BACKEND to cover injected failure paths.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { sandboxRpc } from './sandbox-mcp.mjs'

const backend = process.env.MCP_TEST_BACKEND
const webBearer = process.env.MCP_TEST_WEB_BEARER || 'fixture-web-bearer'
if (backend && (!/^http:\/\/127\.0\.0\.1:\d+$/.test(backend) || !process.env.MCP_TEST_WEB_BEARER)) {
  throw new Error('Live check requires an isolated loopback sandbox and sandbox web Bearer')
}
const screenshotDir = process.env.SCREENSHOT_DIR
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true })
const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 0, proxy: backend ? { '/api': { target: backend, changeOrigin: true } } : {} },
})
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const path = '/api/v1/mcp-tokens'
const directory = {
  actors: [
    { id: 'fixture-human', name: '联调本人', kind: 'human' },
    { id: 'fixture-agent', name: '联调 Agent', kind: 'agent' },
  ],
  tools: [
    { key: 'tool:actor_list', kind: 'tool', name: 'actor_list', description: 'List actors', aliases: [] },
    { key: 'tool:workset_list', kind: 'tool', name: 'workset_list', description: 'List worksets', aliases: ['review_list'] },
  ],
  prompts: [], resources: [], resource_templates: [],
}
const bulkDirectory = {
  ...directory,
  resources: [
    { key: 'resource:summary', kind: 'resource', name: 'summary', description: 'Actor summary', aliases: [] },
  ],
  resource_templates: [
    { key: 'resource_template:record', kind: 'resource_template', name: 'record', description: '', aliases: ['actor_record'] },
  ],
}
const scopedDirectory = {
  ...directory,
  tools: [
    { key: 'tool:fact-list', name: 'fact-list', description: '列出已确认的事实。' },
    { key: 'tool:sample_scope-list', name: 'sample_scope-list', description: '列出演示条目。', aliases: ['demo_list'] },
    { key: 'tool:fact-list_candidates-preview', name: 'fact-list_candidates-preview', description: '查看待审核的候选事实。' },
    { key: 'tool:sample_scope-show', name: 'sample_scope-show', description: '查看演示条目详情。' },
    ...['legacy_tool', '-leading', 'trailing-'].map(name => ({ key: `tool:${name}`, name })),
  ].map(tool => ({ kind: 'tool', description: '', aliases: [], ...tool })),
  resources: [{ kind: 'resource', key: 'resource:actor-summary', name: 'actor-summary', description: '', aliases: [] }],
  resource_templates: [{ kind: 'resource_template', key: 'resource:actor-record', name: 'actor-record', description: '', aliases: [] }],
}
const invoke = (token, method, params) => sandboxRpc(`${backend}/mcp/all`, token, method, params)

async function verifyGrants(token, allowed, denied, tools) {
  const list = await invoke(token, 'tools/list')
  assert.equal(list.status, 200)
  assert.deepEqual(list.result?.tools.map(({ name }) => name).sort(), tools)
  const accepted = await invoke(token, 'tools/call', { name: allowed, arguments: {} })
  assert.ok(accepted.status === 200 && accepted.result?.content && !accepted.result.isError, `${allowed} should succeed`)
  const deniedCall = await invoke(token, 'tools/call', { name: denied, arguments: {} })
  assert.ok(deniedCall.error && !deniedCall.result, `${denied} must be denied`)
}

let writes = 0, deletes = 0, fixtureRows = [], failIssue = true, failRevoke = true, managementError
const patches = []
let failEdit = true
const portrait = id => `/fixture-avatar/${id}.svg`
const profiles = directory.actors.map(actor => ({
  ...actor, description: actor.name + ' 简介', avatar_url: portrait(actor.id),
}))
let fixtureProfiles = profiles
let profileRequests = 0
let profileDelay, failProfiles = false, brokenImage = false
let fixtureCatalog = bulkDirectory
let expectedIssue
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  const consoleMessages = []
  const pageErrors = []
  page.on('console', (msg) => consoleMessages.push(msg.text()))
  page.on('pageerror', (err) => pageErrors.push(err.message))
  const secrets = []
  const expectAbsent = async () => {
    assert.equal(await page.getByLabel('Token 明文', { exact: true }).count(), 0)
    const snapshot = JSON.stringify([await context.storageState({ indexedDB: true }), await page.evaluate(() => [location.href, Object.entries(sessionStorage), document.body.innerText]), consoleMessages, pageErrors])
    assert.ok(secrets.every((secret) => !snapshot.includes(secret)), 'Plaintext persisted outside the reveal')
  }
  const screenshot = async (name, mask = []) => {
    if (screenshotDir) await page.screenshot({ path: join(screenshotDir, `${name}.png`), animations: 'disabled', mask, maskColor: '#475569' })
  }
  const routeRequest = async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname.startsWith('/@')) return route.abort()
    if (url.pathname === '/config.json') {
      return route.fulfill({ json: { apiToken: webBearer, resourceLinkAllowedHosts: [] }, headers: { 'Cache-Control': 'no-store' } })
    }
    if (!backend && url.pathname.startsWith('/fixture-avatar/')) {
      if (brokenImage && url.pathname === portrait('archived')) return route.fulfill({ status: 404 })
      const color = url.pathname === portrait('fixture-agent') ? 'teal' : 'indigo'
      return route.fulfill({ contentType: 'image/svg+xml',
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="16" fill="${color}"/></svg>` })
    }
    if (!url.pathname.startsWith('/api/')) return route.continue()
    if (!backend && url.pathname === '/api/v1/actors') {
      profileRequests++
      await profileDelay
      if (failProfiles) return route.fulfill({ status: 503, json: { error: 'unavailable' } })
      return route.fulfill({ json: { data: fixtureProfiles } })
    }
    if (!url.pathname.startsWith(path)) return backend ? route.continue() : route.fulfill({ json: { data: [] } })
    assert.ok(req.headers().authorization === `Bearer ${webBearer}`, 'Expected the existing web Bearer')
    const method = req.method()
    if (method === 'POST') {
      writes++
      assert.deepEqual(req.postDataJSON(), expectedIssue)
    }
    if (method === 'DELETE') deletes++
    if (backend) return route.continue()
    const send = (json, status = 200) => route.fulfill({ json, status, headers: { 'Cache-Control': 'no-store' } })
    if (managementError) return send({ error: managementError === 401 ? 'unauthorized' : 'not_found' }, managementError)
    if (url.pathname === `${path}/catalog`) return send(fixtureCatalog)
    if (method === 'GET') return send({ tokens: fixtureRows })
    if (method === 'POST') {
      if (failIssue) {
        failIssue = false
        return route.abort('failed')
      }
      const { actor_id, capability_keys } = req.postDataJSON()
      const { id, name } = directory.actors.find((actor) => actor.id === actor_id)
      const newRow = { actor: { id, name }, capability_keys, id: `fixture-public-id-${writes}`,
        status: 'active', issued_at: '2026-12-03T10:00:00Z', revoked_at: null }
      fixtureRows.unshift(newRow)
      return send({ credential: newRow, token: randomUUID() }, 201)
    }
    if (method === 'PATCH') {
      const body = req.postDataJSON()
      patches.push({ pathname: url.pathname, body })
      const row = fixtureRows.find(item => url.pathname === `${path}/${item.id}`)
      if (row?.status !== 'active') return send({ error: 'not_found' }, 404)
      if (failEdit) {
        failEdit = false
        return send({ error: 'invalid_capability_keys' }, 422)
      }
      row.capability_keys = body.capability_keys
      return send({ credential: row })
    }
    assert.equal(method, 'DELETE')
    if (failRevoke) {
      failRevoke = false
      return send({ error: 'mcp_token_store_unavailable' }, 503)
    }
    fixtureRows = fixtureRows.map((item) => url.pathname === `${path}/${item.id}`
      ? { ...item, status: 'revoked', revoked_at: '2026-12-03T10:01:00Z' }
      : item)
    return route.fulfill({ status: 204 })
  }
  await page.route('**/*', routeRequest)

  await page.goto(`${origin}/settings/profile`)
  await page.getByRole('link', { name: 'MCP Token', exact: true }).click()
  await page.getByText('尚无凭据', { exact: true }).waitFor()
  const issue = page.getByRole('button', { name: '签发 Token', exact: true })
  const dialog = page.getByRole('dialog')
  const search = dialog.getByRole('searchbox')
  const row = id => page.getByRole('listitem').filter({ has: page.getByText(id, { exact: true }) })
  const avatar = parent => parent.locator('span.rounded-full[aria-hidden=true]')
  const expectPortrait = async (parent, id) => {
    const slot = avatar(parent)
    await slot.waitFor()
    assert.deepEqual(await slot.evaluate(el => [el.offsetWidth, el.offsetHeight]), [28, 28])
    if (backend) return // External images are intentionally blocked in the sandbox.
    const img = slot.locator('img')
    await img.evaluate(el => el.decode())
    assert.ok(await img.evaluate(el => el.naturalWidth > 0 && el.alt === '' && el.referrerPolicy === 'no-referrer'))
    assert.equal(await img.getAttribute('src'), portrait(id))
  }
  const openForm = async (kind, withGrant = true) => {
    await issue.click()
    const choices = dialog.getByRole('group', { name: '归属 Actor', exact: true })
    const self = choices.getByRole('group', { name: '本人', exact: true }).getByRole('radio').first()
    assert.ok(await self.evaluate((node) => node === document.activeElement), 'Initial focus should be on self')
    assert.ok(await dialog.getByRole('button', { name: '签发 Token' }).isDisabled())
    assert.match(await self.locator('..').textContent(), /^我（.+）/)
    const option = kind === 'human' ? self : choices.getByRole('group', { name: 'Multica Agent' }).getByRole('radio').first()
    if (!backend) {
      await choices.getByText('联调 Agent 简介', { exact: true }).waitFor()
      assert.equal(await choices.getByRole('radio').count(), 2)
    }
    const actorId = await option.inputValue()
    await expectPortrait(option.locator('..'), actorId)
    await option.check()
    assert.equal(await dialog.locator('input[type=checkbox]:checked').count(), 0)
    const name = kind === 'human' ? 'actor_list' : 'workset_list'
    const query = kind === 'human' ? name : 'review_list'
    await search.fill(query)
    const grant = dialog.getByRole('checkbox', { name, exact: true })
    await grant.waitFor()
    assert.equal(await dialog.getByRole('checkbox', { name: 'review_list', exact: true }).count(), 0)
    const resources = dialog.locator('section').filter({ has: page.getByRole('heading', { name: /^资源(模板)? \d+$/ }) })
    assert.equal(await resources.getByText('服务端未注册此类能力。', { exact: true }).count(),
      backend || fixtureCatalog === directory ? 2 : 0)
    if (withGrant) await grant.check()
    await search.fill('does not exist')
    await dialog.getByText(`已选择 ${withGrant ? 1 : 0} 项`, { exact: true }).waitFor()
    await search.fill(query)
    assert.equal(await grant.isChecked(), withGrant)
    expectedIssue = { actor_id: actorId, capability_keys: withGrant ? [`tool:${name}`] : [] }
    return actorId
  }
  if (!backend) {
    // Delay only profiles: a duplicate name must remain selectable by ID before images load.
    const agent = { ...directory.actors[1], name: '测试成员' }
    const duplicate = { ...agent, id: 'twin' }
    const archived = { ...profiles[1], id: 'archived', avatar_url: portrait('archived') }
    const twinsCatalog = { ...directory, actors: [directory.actors[0], agent, duplicate] }
    fixtureRows = [archived, ...twinsCatalog.actors].map(({ id, name }) => ({
      actor: { id, name }, id: 'token-' + id, status: id === 'archived' ? 'actor_unavailable' : 'active',
      capability_keys: [], issued_at: '2026-12-03T10:00:00Z', revoked_at: null,
    }))
    brokenImage = true
    const refresh = page.getByRole('button', { name: '刷新清单与目录' })
    const reloadProfiles = async () => {
      const request = page.waitForRequest('**/api/v1/actors')
      await refresh.click()
      await request
    }
    const twin = row('token-twin')
    const choice = dialog.locator('input[value=twin]')
    const previous = dialog.locator('input[value=fixture-agent]')
    const longDescription = '负责项目需求与验收标准核对、变更记录整理，以及页面交互和多种屏宽下的回归测试。'
    // The first radio retains focus while browsing with a pointer. Click the original
    // screen coordinates, not the locator (which would follow a displaced option).
    const agents = Array.from({ length: 12 }, (_, i) => ({
      id: `agent-${i + 1}`, kind: 'agent', name: `测试成员 ${i + 1}`,
    }))
    for (const [width, height, targetId] of [[320, 800, 'agent-8'], [390, 844, 'agent-8'], [1440, 1000, 'agent-8'], [320, 800, 'twin']]) {
      await page.setViewportSize({ width, height })
      fixtureCatalog = targetId === 'twin' ? twinsCatalog : { ...directory, actors: [directory.actors[0], ...agents] }
      fixtureProfiles = fixtureCatalog.actors.map(actor => ({
        ...actor, avatar_url: portrait(actor.id), description: actor.kind === 'agent' ? longDescription : null,
      }))
      const delayed = Promise.withResolvers()
      profileDelay = delayed.promise
      await page.reload()
      await issue.click()
      await dialog.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
      const target = dialog.locator(`input[value="${targetId}"]`)
      const label = target.locator('..')
      const self = dialog.getByRole('radio').first()
      const checked = dialog.locator('input[type=radio]:checked')
      if (targetId !== 'twin') {
        await target.evaluate(el => { el.closest('[role=group]').parentElement.scrollTop = 338 })
      }
      const before = await target.boundingBox()
      const portraitBefore = await avatar(label).boundingBox()
      const x = before.x + before.width / 2
      const y = before.y + before.height / 2
      await page.mouse.move(x, y)
      assert.ok(await target.evaluate((el, [x, y]) => document.elementFromPoint(x, y) === el, [x, y]))
      assert.equal(await checked.count(), 0)
      assert.ok(await self.evaluate(el => document.activeElement === el))
      const shot = `browse-${width}-${targetId}`
      await screenshot(shot + '-before')
      delayed.resolve()
      profileDelay = undefined
      await expectPortrait(label, targetId)
      await screenshot(shot + '-after')
      assert.equal(await checked.count(), 0)
      assert.ok(await self.evaluate(el => document.activeElement === el))
      const after = await target.boundingBox()
      const portraitAfter = await avatar(label).boundingBox()
      await page.mouse.click(x, y)
      assert.equal(await checked.inputValue(), targetId, `Original click picked a different actor at ${width}px`)
      assert.deepEqual(after, before)
      assert.deepEqual(portraitAfter, portraitBefore)
      await screenshot(shot + '-clicked')
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
    }

    // A tap has no hover. A synthetic click is hit-tested again at touchEnd, even
    // when both pointer events were delivered to the originally pressed radio.
    const mobile = await browser.newContext({ locale: 'zh-CN', isMobile: true, hasTouch: true })
    const touchPage = await mobile.newPage()
    touchPage.setDefaultTimeout(8000)
    touchPage.on('pageerror', err => pageErrors.push(err.message))
    await touchPage.route('**/*', routeRequest)
    const cdp = await mobile.newCDPSession(touchPage)
    const touch = (type, touchPoints = []) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
    const touchDialog = touchPage.getByRole('dialog')
    const touchShot = async name => {
      if (screenshotDir) await touchPage.screenshot({ path: join(screenshotDir, name + '.png'), animations: 'disabled' })
    }
    for (const [width, height, targetId] of [[320, 800, 'twin'], [320, 800, 'agent-8'], [390, 844, 'agent-8']]) {
      await touchPage.setViewportSize({ width, height })
      fixtureCatalog = targetId === 'twin' ? twinsCatalog : { ...directory, actors: [directory.actors[0], ...agents] }
      fixtureProfiles = fixtureCatalog.actors.map(actor => ({
        ...actor, avatar_url: portrait(actor.id), description: actor.kind === 'agent' ? longDescription : null,
      }))
      const delayed = Promise.withResolvers()
      profileDelay = delayed.promise
      await touchPage.goto(`${origin}/settings/mcp-tokens`)
      await touchPage.getByRole('button', { name: '签发 Token', exact: true }).tap()
      await touchDialog.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
      const target = touchDialog.locator(`input[value="${targetId}"]`)
      const label = target.locator('..')
      if (targetId !== 'twin') await target.evaluate(el => { el.closest('[role=group]').parentElement.scrollTop = 338 })
      const bounds = await target.boundingBox()
      const portraitBefore = await avatar(label).boundingBox()
      const point = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
      const shot = `touch-${width}-${targetId}`
      const checked = touchDialog.locator('input[type=radio]:checked')
      await touch('touchStart', [point])
      await touchShot(shot + '-before')
      delayed.resolve()
      profileDelay = undefined
      await expectPortrait(label, targetId)
      await touchShot(shot + '-after')
      assert.equal(await checked.count(), 0)
      const after = await target.boundingBox()
      const portraitAfter = await avatar(label).boundingBox()
      await touch('touchEnd')
      await checked.waitFor()
      await touchShot(shot + '-released')
      assert.deepEqual(await checked.evaluateAll(inputs => inputs.map(input => input.value)), [targetId])
      assert.deepEqual(after, bounds)
      assert.deepEqual(portraitAfter, portraitBefore)
    }
    await mobile.close()
    assert.equal(writes, 0)

    fixtureCatalog = twinsCatalog
    for (const [width, description] of [[320, '简介'], [320, longDescription], [390, longDescription], [1440, longDescription]]) {
      await page.setViewportSize({ width, height: width === 1440 ? 1000 : 800 })
      fixtureProfiles = [archived, { ...duplicate, description, avatar_url: portrait('twin') }, { ...profiles[1], description },
        { ...profiles[0], avatar_url: null, description: null }]
      const delayed = Promise.withResolvers()
      profileDelay = delayed.promise
      await page.reload()
      await avatar(twin).locator('.lucide-bot').waitFor()
      const requests = profileRequests
      const before = await avatar(twin).boundingBox()
      await issue.click()
      await dialog.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
      // Keyboard navigation takes precedence over a pointer parked on another row.
      await previous.hover()
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('ArrowDown')
      assert.equal(await dialog.getByRole('radio').count(), 3)
      assert.equal(await dialog.locator('input[value=archived]').count(), 0)
      assert.ok(await choice.isChecked() && await choice.evaluate(el => document.activeElement === el))
      const label = choice.locator('..')
      await avatar(label).locator('.lucide-bot').waitFor()
      const radioBefore = await choice.boundingBox()
      const choiceBefore = await avatar(label).boundingBox()
      if (description === longDescription) await screenshot(`delayed-${width}-before`)
      delayed.resolve()
      profileDelay = undefined
      await expectPortrait(label, 'twin')
      await expectPortrait(previous.locator('..'), 'fixture-agent')
      if (description === longDescription) await screenshot(`delayed-${width}-after`)
      assert.deepEqual(await choice.boundingBox(), radioBefore, `radio moved at ${width}px`)
      assert.deepEqual(await avatar(label).boundingBox(), choiceBefore, `avatar moved at ${width}px`)
      assert.ok(await choice.evaluate(el => {
        const bounds = el.closest('[role=group]').parentElement.getBoundingClientRect()
        const box = el.getBoundingClientRect()
        return el.checked && document.activeElement === el && box.top >= bounds.top && box.bottom <= bounds.bottom
      }))
      for (const [option, id] of [[choice, 'twin'], [previous, 'fixture-agent']]) {
        const item = option.locator('..')
        for (const text of [`测试成员 (${id})`, description]) {
          const field = item.getByText(text, { exact: true })
          await field.scrollIntoViewIfNeeded()
          assert.ok(await field.evaluate(el => {
            const bounds = el.closest('[role=group]').parentElement.getBoundingClientRect()
            const box = el.getBoundingClientRect()
            return el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth &&
              box.top >= bounds.top && box.bottom <= bounds.bottom
          }), `Full actor text must be reachable at ${width}px`)
        }
        if (id === 'twin' && width === 320 && description === longDescription) await screenshot('delayed-320-scrolled')
      }
      assert.equal(profileRequests, requests, 'The dialog must reuse the page directory')
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      assert.ok(await issue.evaluate(el => document.activeElement === el))
      await expectPortrait(twin, 'twin')
      assert.deepEqual(await avatar(twin).boundingBox(), before)
    }
    await expectPortrait(row('token-fixture-agent'), 'fixture-agent')
    await avatar(row('token-fixture-human')).locator('.lucide-user').waitFor()
    const unavailable = row('token-archived')
    await avatar(unavailable).locator('.lucide-bot').waitFor()
    brokenImage = false
    await reloadProfiles()
    await expectPortrait(unavailable, 'archived') // same URL after an image error

    failProfiles = true
    await reloadProfiles()
    await avatar(unavailable).locator('.lucide-circle-dashed').waitFor()
    await avatar(twin).locator('.lucide-bot').waitFor()
    assert.ok(await twin.getByRole('button', { name: /编辑/ }).isEnabled())
    assert.ok(await unavailable.getByRole('button', { name: /撤销/ }).isEnabled())
    await issue.click()
    await choice.check()
    assert.ok(await dialog.getByRole('button', { name: '签发 Token' }).isEnabled())
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    failProfiles = false
    await reloadProfiles()
    await expectPortrait(twin, 'twin')
    fixtureProfiles = profiles
    fixtureCatalog = bulkDirectory
    fixtureRows = []
    await page.reload()
    await page.getByText('尚无凭据', { exact: true }).waitFor()
    await openForm('agent')
    const button = (name) => dialog.getByRole('button', { name, exact: true })
    const checked = () => dialog.locator('input[type=checkbox]:checked').count()
    await search.fill('')
    await button('全选').click()
    assert.equal(await checked(), 4)
    assert.ok(await button('全选').isDisabled())
    await button('取消全选').click()
    assert.equal(await checked(), 0)
    assert.ok(await button('取消全选').isDisabled())

    await dialog.getByRole('checkbox', { name: 'workset_list', exact: true }).check()
    await search.fill('  AcToR  ')
    assert.equal(await dialog.getByRole('checkbox').count(), 3)
    await button('全选匹配项').click()
    assert.equal(await checked(), 3)
    await dialog.getByText('已选择 4 项', { exact: true }).waitFor()
    await search.fill('no matches')
    assert.ok(await button('全选匹配项').isDisabled())
    assert.ok(await button('取消选择匹配项').isDisabled())
    await search.fill('actor')
    await button('取消选择匹配项').click()
    assert.equal(await checked(), 0)
    // Only the hidden workset grant should remain in the outgoing request.
    await dialog.getByText('已选择 1 项', { exact: true }).waitFor()
    assert.equal(writes, 0)
    await dialog.getByRole('button', { name: '签发 Token' }).click()
    await dialog.getByText(/未收到有效的签发结果/).waitFor()
    assert.equal(writes, 1)
    assert.ok(await dialog.getByRole('button', { name: '签发 Token' }).isDisabled())
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    fixtureCatalog = directory
    await page.reload()
  }

  const agentId = await openForm('agent')
  const beforeSearch = writes
  await search.press('Enter')
  assert.equal(writes, beforeSearch)
  await screenshot('01-issue-desktop')
  const success = page.waitForResponse((response) => response.url().endsWith(path) && response.request().method() === 'POST' && response.status() === 201)
  await dialog.getByRole('button', { name: '签发 Token' }).click()
  const reply = await success
  assert.match(reply.headers()['cache-control'] ?? '', /\bno-store\b/)
  const { credential: agentCredential, token: agentToken } = await reply.json()
  assert.equal(agentCredential.actor.id, agentId)
  assert.deepEqual(agentCredential.capability_keys, ['tool:workset_list'])
  secrets.push(agentToken)
  const plaintext = dialog.getByLabel('Token 明文', { exact: true })
  await plaintext.waitFor()
  assert.ok(agentToken.length > 0 && (await plaintext.inputValue()) === agentToken, 'The one-time field should match the server result')
  await dialog.getByRole('button', { name: '复制 Token' }).click()
  await dialog.getByRole('status').getByText('已复制到剪贴板。').waitFor()
  assert.ok(await page.evaluate(async (expected) => (await navigator.clipboard.readText()) === expected, agentToken), 'Copy must use the current issuance')
  await page.evaluate(() => navigator.clipboard.writeText(''))
  await screenshot('02-reveal-masked', [plaintext])
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expectAbsent()
  await page.getByText(agentCredential.id, { exact: true }).waitFor()
  await expectPortrait(row(agentCredential.id), agentId)
  await page.getByText('已授予 1 项能力', { exact: true }).click()
  await page.getByText('tool:workset_list', { exact: true }).waitFor()

  if (!backend) {
    // Distinguish two active tokens for the same actor. Also exercise catalog drift.
    const sibling = { ...agentCredential, id: 'sibling-public-id' }
    fixtureRows.push(sibling, { ...sibling, id: 'unavailable-id', status: 'actor_unavailable' })
    fixtureRows[0].capability_keys = [...agentCredential.capability_keys, 'tool:retired']
    await page.reload()
    const target = row(agentCredential.id)
    const edit = target.getByRole('button', { name: `编辑 ${agentCredential.actor.name} 的 Token 权限（${agentCredential.id}）` })
    const save = dialog.getByRole('button', { name: '保存', exact: true })
    const actorTool = dialog.getByRole('checkbox', { name: 'actor_list', exact: true })
    const workset = dialog.getByRole('checkbox', { name: 'workset_list', exact: true })
    await edit.waitFor()
    assert.equal(await page.getByRole('button', { name: /编辑.*unavailable-id/ }).count(), 0)
    await edit.click()
    await dialog.getByText(agentCredential.id, { exact: true }).waitFor()
    await dialog.getByText(agentCredential.actor.name, { exact: true }).waitFor()
    await expectPortrait(dialog, agentId)
    await screenshot('edit-desktop')
    await dialog.getByText('tool:retired', { exact: true }).waitFor()
    await dialog.getByText(agentCredential.actor.id, { exact: true }).waitFor()
    await expectAbsent()
    assert.ok(await workset.isChecked() && !await actorTool.isChecked())
    await workset.uncheck()
    await actorTool.check()
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(patches.length, 0)

    await edit.click()
    assert.ok(await workset.isChecked() && !await actorTool.isChecked())
    await workset.uncheck()
    await actorTool.check()
    await save.click()
    await dialog.getByText(/所选能力已无效/).waitFor()
    assert.ok(await save.isDisabled())
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    await edit.click()
    assert.ok(await workset.isChecked() && !await actorTool.isChecked())
    await workset.uncheck()
    await actorTool.check()
    await save.click()
    await dialog.waitFor({ state: 'hidden' })
    await target.getByText('已授予 1 项能力').click()
    await target.getByText('tool:actor_list', { exact: true }).waitFor()
    await edit.click()
    assert.ok(await actorTool.isChecked() && !await workset.isChecked() && await save.isDisabled())
    await dialog.getByRole('button', { name: '取消全选', exact: true }).click()
    await save.click()
    await target.getByText('已授予 0 项能力').waitFor()
    assert.deepEqual(patches, [['tool:actor_list'], ['tool:actor_list'], []].map(capability_keys => ({
      pathname: `${path}/${agentCredential.id}`, body: { capability_keys },
    })))
    assert.deepEqual(sibling.capability_keys, ['tool:workset_list'])
    await expectAbsent()
  }

  // Drop the owner's reveal by reloading while it is still open.
  const humanId = await openForm('human')
  await screenshot('03-owner-desktop')
  const humanPost = page.waitForResponse((response) => response.url().endsWith(path) && response.request().method() === 'POST' && response.status() === 201)
  await dialog.getByRole('button', { name: '签发 Token' }).click()
  const { credential: humanCredential, token: humanToken } = await (await humanPost).json()
  assert.equal(humanCredential.actor.id, humanId)
  assert.notEqual(humanId, agentId)
  assert.deepEqual(humanCredential.capability_keys, ['tool:actor_list'])
  secrets.push(humanToken)
  await plaintext.waitFor()
  assert.ok((await plaintext.inputValue()) === humanToken)
  await page.reload()
  await page.getByText(humanCredential.id, { exact: true }).waitFor()
  await expectAbsent()

  if (backend) {
    await verifyGrants(humanToken, 'actor_list', 'workset_list', ['actor_list'])
    await verifyGrants(agentToken, 'workset_list', 'actor_list', ['review_list', 'workset_list'])
    for (const [method, suffix, body] of [
      ['GET', '/catalog'], ['GET', ''],
      ['POST', '', { actor_id: humanId, capability_keys: [] }],
      ['DELETE', `/${encodeURIComponent(agentCredential.id)}`],
    ]) {
      const response = await fetch(`${backend}${path}${suffix}`, {
        method, headers: { Authorization: `Bearer ${humanToken}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error', signal: AbortSignal.timeout(5000),
      })
      assert.equal(response.status, 401)
      await response.body?.cancel()
    }
  }

  await page.setViewportSize({ width: 390, height: 844 })
  const revoke = page.getByRole('button', { name: `撤销 ${humanCredential.actor.name} 的 Token（${humanCredential.id}）` })
  await revoke.click()
  await dialog.getByText(humanCredential.id, { exact: true }).waitFor()
  await dialog.getByText(humanCredential.actor.name, { exact: true }).waitFor()
  await dialog.getByText('tool:actor_list', { exact: true }).waitFor()
  assert.ok(await dialog.getByRole('button', { name: '取消' }).evaluate((node) => node === document.activeElement), 'Revocation should focus cancel')
  await expectPortrait(dialog, humanId)
  await screenshot('04-revoke-mobile')
  await dialog.getByRole('button', { name: '取消' }).click()
  assert.equal(deletes, 0)
  if (!backend) {
    await revoke.click()
    await dialog.getByRole('button', { name: '撤销', exact: true }).click()
    await dialog.getByText('凭据存储暂不可用。请稍后刷新清单。').waitFor()
    assert.equal(deletes, 1)
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  }
  await revoke.click()
  await dialog.getByRole('button', { name: '撤销', exact: true }).click()
  await page.getByText('已撤销', { exact: true }).waitFor()
  assert.equal(await revoke.count(), 0)
  assert.equal(await page.getByRole('button', { name: `编辑 ${humanCredential.actor.name} 的 Token 权限（${humanCredential.id}）` }).count(), 0)
  await page.getByRole('button', { name: `撤销 ${agentCredential.actor.name} 的 Token（${agentCredential.id}）` }).waitFor()
  await expectPortrait(row(humanCredential.id), humanId)
  await screenshot('05-list-mobile')
  if (!backend) {
    await openForm('human', false)
    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => { throw new Error('Clipboard permission denied') }
    })
    await dialog.getByRole('button', { name: '签发 Token' }).click()
    await plaintext.waitFor()
    secrets.push(await plaintext.inputValue())
    assert.deepEqual(fixtureRows[0].capability_keys, [])
    await dialog.getByRole('button', { name: '复制 Token' }).click()
    await dialog.getByRole('status').getByText('无法自动复制。请手动复制所选内容。').waitFor()
    assert.ok(await plaintext.evaluate((input) => input.selectionStart === 0 && input.selectionEnd === input.value.length))
    await page.goto(`${origin}/settings/profile`)
    await page.goBack()
    await page.getByRole('heading', { name: 'MCP Token', exact: true }).waitFor()
    await expectAbsent()
    fixtureCatalog = scopedDirectory
    await page.reload()
    await page.setViewportSize({ width: 1440, height: 1280 })
    await issue.click()
    const actor = dialog.getByRole('group', { name: '本人', exact: true }).getByRole('radio').first()
    await actor.check()
    const checkbox = (name) => dialog.getByRole('checkbox', { name, exact: true })
    const fact = checkbox('选择 fact 组全部 2 项工具')
    const sample = checkbox('选择 sample_scope 组全部 2 项工具')
    const list = checkbox('fact-list')
    const candidates = checkbox('fact-list_candidates-preview')
    const sampleList = checkbox('sample_scope-list')
    const sampleShow = checkbox('sample_scope-show')
    const mixed = (locator) => locator.evaluate(node => node.indeterminate)
    const count = (label) => dialog.getByText(label, { exact: true }).waitFor()
    const tools = dialog.getByRole('heading', { name: '工具 7', exact: true }).locator('..')
    const filter = (query) => search.fill(query)
    const batch = (name) => dialog.getByRole('button', { name, exact: true }).click()

    assert.deepEqual(await tools.getByRole('heading', { level: 4 }).locator('code').allTextContents(), ['fact', 'sample_scope'])
    assert.deepEqual(await tools.getByRole('listitem').locator('code.block').allTextContents(),
      ['list', 'list_candidates-preview', 'list', 'show', 'legacy_tool', '-leading', 'trailing-'])
    await tools.getByRole('heading', { name: '未分组' }).waitFor()
    assert.equal(await tools.getByRole('checkbox').count(), 9) // No bulk control for the fallback heading.
    for (const name of ['actor-summary', 'actor-record']) {
      assert.equal(await checkbox(name).locator('..').locator('code').textContent(), name)
    }
    assert.ok(!await fact.isChecked() && !await mixed(fact))
    await list.check()
    assert.ok(!await sampleList.isChecked())
    assert.ok(await mixed(fact) && !await mixed(sample))
    await filter('  LIST_CANDIDATES-preview  ')
    assert.equal(await list.count(), 0)
    assert.equal(await sample.count(), 0)
    await count('显示 1 项 · 操作整组 · 已选 1 / 2')
    await fact.press('Space')
    assert.ok(await fact.isChecked() && await candidates.isChecked() && !await mixed(fact))
    await count('已选择 2 项')
    await filter('tool:fact-list_candidates-preview')
    await candidates.waitFor()
    await filter('演示条目详情')
    await sampleShow.waitFor()
    await filter('demo_list')
    await batch('全选匹配项')
    await count('已选择 3 项')
    await filter('  FACT  ')
    assert.ok(await list.isChecked() && await candidates.isChecked())
    await filter('')
    assert.ok(await sampleList.isChecked() && !await sampleShow.isChecked() && await mixed(sample))
    await dialog.getByRole('heading', { name: '工具 7' }).scrollIntoViewIfNeeded()
    await screenshot('scope-picker-desktop')

    await page.setViewportSize({ width: 320, height: 800 })
    await filter('list_candidates-preview')
    await fact.focus()
    assert.equal(await fact.evaluate((node) => document.getElementById(node.getAttribute('aria-describedby'))?.textContent),
      '显示 1 项 · 操作整组 · 已选 2 / 2')
    assert.ok(await tools.evaluate(node => node.scrollWidth <= node.clientWidth), 'The tools panel should not overflow on a narrow screen')
    await screenshot('scope-picker-mobile-filtered')
    await fact.press('Space')
    await count('已选择 1 项')
    assert.ok(!await fact.isChecked() && !await candidates.isChecked())
    await batch('全选匹配项')
    assert.ok(await mixed(fact))
    await batch('取消选择匹配项')
    await count('已选择 1 项')
    await filter('actor')
    assert.equal(await tools.getByRole('heading', { level: 4 }).count(), 0)
    assert.equal(await tools.getByText('此组没有匹配的能力。', { exact: true }).count(), 1)
    await filter('list_candidates-preview')
    await fact.click()
    await count('已选择 3 项')
    expectedIssue = { actor_id: await actor.inputValue(), capability_keys: ['tool:sample_scope-list', 'tool:fact-list', 'tool:fact-list_candidates-preview'] }
    await dialog.getByRole('button', { name: '签发 Token' }).click()
    await plaintext.waitFor()
    assert.deepEqual(fixtureRows[0].capability_keys, expectedIssue.capability_keys)
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()

    fixtureCatalog = { ...directory, tools: ['property-list', 'property-write'].map(name => ({
      name, kind: 'tool', key: 'tool:' + name, description: '', aliases: [],
    })) }
    await page.reload()
    await issue.click()
    await checkbox('选择 property 组全部 2 项工具').click()
    assert.ok(await checkbox('property-list').isChecked() && await checkbox('property-write').isChecked())
    await dialog.getByRole('button', { name: '取消', exact: true }).click()

    for (const [status, message] of [
      [404, '未找到 MCP Token 管理接口。请检查前后端版本是否匹配。'],
      [401, '需要有效的 PMO 网页凭据。业务 MCP Token 不能用于管理。'],
    ]) {
      managementError = status
      await page.getByRole('button', { name: '刷新清单与目录' }).click()
      await page.getByText(message).waitFor()
      assert.ok(await issue.isDisabled())
      assert.equal(await page.getByRole('heading', { name: '凭据清单' }).count(), 0)
    }
  } else {
    assert.equal((await invoke(humanToken, 'tools/list')).status, 401)
    await verifyGrants(agentToken, 'workset_list', 'actor_list', ['review_list', 'workset_list'])
    const response = await fetch(`${backend}${path}/${encodeURIComponent(agentCredential.id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${webBearer}` }, redirect: 'error', signal: AbortSignal.timeout(5000) })
    assert.equal(response.status, 204)
  }
  assert.equal(pageErrors.length, 0, 'Browser emitted uncaught exceptions')
  console.log(`MCP Token browser check passed (${backend ? 'isolated HTTP' : 'fixture errors and lifecycle'}).`)
} finally {
  await browser?.close()
  await new Promise((resolve) => server.httpServer.close(resolve))
}
