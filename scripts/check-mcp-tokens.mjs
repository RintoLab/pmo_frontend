// Run after pnpm build. An optional loopback backend must be an empty disposable
// sandbox with an enabled owner and Multica agent, and the existing web Bearer.
// Run without MCP_TEST_BACKEND to cover injected failure paths.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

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
    { key: 'tool:project_list', kind: 'tool', name: 'project_list', description: 'List projects', aliases: [] },
    { key: 'tool:workset_list', kind: 'tool', name: 'workset_list', description: 'List worksets', aliases: ['review_list'] },
  ],
  resources: [], resource_templates: [],
}
const bulkDirectory = {
  ...directory,
  resources: [
    { key: 'resource:summary', kind: 'resource', name: 'summary', description: 'Project summary', aliases: [] },
  ],
  resource_templates: [
    { key: 'resource_template:record', kind: 'resource_template', name: 'record', description: '', aliases: ['project_record'] },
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
  resources: [{ kind: 'resource', key: 'resource:project-summary', name: 'project-summary', description: '', aliases: [] }],
  resource_templates: [{ kind: 'resource_template', key: 'resource:project-record', name: 'project-record', description: '', aliases: [] }],
}
// The real-mode browser-issued secrets are used only in memory, against the loopback MCP endpoint.
async function invoke(token, method, params = {}) {
  const version = '2026-07-28'
  const response = await fetch(`${backend}/mcp/all`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      'Mcp-Protocol-Version': version,
      'Mcp-Method': method,
      ...(params.name ? { 'Mcp-Name': params.name } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: randomUUID(), method, params: {
      ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': version, 'io.modelcontextprotocol/clientCapabilities': {} },
    } }),
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
  })
  if (response.status !== 200) {
    await response.body?.cancel()
    return { status: response.status }
  }
  const body = await response.text()
  const data = response.headers.get('content-type')?.includes('text/event-stream')
    ? body.split('\n').find((line) => line.startsWith('data: '))?.slice(6) : body
  return { status: response.status, ...JSON.parse(data) }
}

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
  await page.route('**/*', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname.startsWith('/@')) return route.abort()
    if (url.pathname === '/config.json') {
      return route.fulfill({ json: { apiToken: webBearer, resourceLinkAllowedHosts: [] }, headers: { 'Cache-Control': 'no-store' } })
    }
    if (!url.pathname.startsWith('/api/')) return route.continue()
    if (!backend && url.pathname === '/api/v1/actors') {
      return route.fulfill({ json: { data: [...directory.actors, { id: 'ineligible', name: 'Excluded' }].map(actor => ({
        ...actor, description: actor.name + ' 简介', avatar_url: '/fixture-avatar.svg',
      })) } })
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
  })

  await page.goto(`${origin}/settings/profile`)
  await page.getByRole('link', { name: 'MCP Token', exact: true }).click()
  await page.getByText('尚无凭据', { exact: true }).waitFor()
  const issue = page.getByRole('button', { name: '签发 Token', exact: true })
  const dialog = page.getByRole('dialog')
  const search = dialog.getByRole('searchbox')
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
    await option.check()
    assert.equal(await dialog.locator('input[type=checkbox]:checked').count(), 0)
    const name = kind === 'human' ? 'project_list' : 'workset_list'
    const query = kind === 'human' ? name : 'review_list'
    await search.fill(query)
    const grant = dialog.getByRole('checkbox', { name, exact: true })
    await grant.waitFor()
    assert.equal(await dialog.getByRole('checkbox', { name: 'review_list', exact: true }).count(), 0)
    assert.equal(await dialog.getByText('服务端未注册此类能力。', { exact: true }).count(),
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
    await search.fill('  PrOjEcT  ')
    assert.equal(await dialog.getByRole('checkbox').count(), 3)
    await button('全选匹配项').click()
    assert.equal(await checked(), 3)
    await dialog.getByText('已选择 4 项', { exact: true }).waitFor()
    await search.fill('no matches')
    assert.ok(await button('全选匹配项').isDisabled())
    assert.ok(await button('取消选择匹配项').isDisabled())
    await search.fill('project')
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
  await page.getByText('已授予 1 项能力', { exact: true }).click()
  await page.getByText('tool:workset_list', { exact: true }).waitFor()

  if (!backend) {
    // Distinguish two active tokens for the same actor. Also exercise catalog drift.
    const sibling = { ...agentCredential, id: 'sibling-public-id' }
    fixtureRows.push(sibling, { ...sibling, id: 'unavailable-id', status: 'actor_unavailable' })
    fixtureRows[0].capability_keys = [...agentCredential.capability_keys, 'tool:retired']
    await page.reload()
    const target = page.getByRole('listitem').filter({ has: page.getByText(agentCredential.id, { exact: true }) })
    const edit = target.getByRole('button', { name: `编辑 ${agentCredential.actor.name} 的 Token 权限（${agentCredential.id}）` })
    const save = dialog.getByRole('button', { name: '保存', exact: true })
    const project = dialog.getByRole('checkbox', { name: 'project_list', exact: true })
    const workset = dialog.getByRole('checkbox', { name: 'workset_list', exact: true })
    await edit.waitFor()
    assert.equal(await page.getByRole('button', { name: /编辑.*unavailable-id/ }).count(), 0)
    await edit.click()
    await dialog.getByText(agentCredential.id, { exact: true }).waitFor()
    await dialog.getByText(agentCredential.actor.name, { exact: true }).waitFor()
    await dialog.getByText('tool:retired', { exact: true }).waitFor()
    await dialog.getByText(agentCredential.actor.id, { exact: true }).waitFor()
    await expectAbsent()
    assert.ok(await workset.isChecked() && !await project.isChecked())
    await workset.uncheck()
    await project.check()
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(patches.length, 0)

    await edit.click()
    assert.ok(await workset.isChecked() && !await project.isChecked())
    await workset.uncheck()
    await project.check()
    await save.click()
    await dialog.getByText(/所选能力已无效/).waitFor()
    assert.ok(await save.isDisabled())
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    await edit.click()
    assert.ok(await workset.isChecked() && !await project.isChecked())
    await workset.uncheck()
    await project.check()
    await save.click()
    await dialog.waitFor({ state: 'hidden' })
    await target.getByText('已授予 1 项能力').click()
    await target.getByText('tool:project_list', { exact: true }).waitFor()
    await edit.click()
    assert.ok(await project.isChecked() && !await workset.isChecked() && await save.isDisabled())
    await dialog.getByRole('button', { name: '取消全选', exact: true }).click()
    await save.click()
    await target.getByText('已授予 0 项能力').waitFor()
    assert.deepEqual(patches, [['tool:project_list'], ['tool:project_list'], []].map(capability_keys => ({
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
  assert.deepEqual(humanCredential.capability_keys, ['tool:project_list'])
  secrets.push(humanToken)
  await plaintext.waitFor()
  assert.ok((await plaintext.inputValue()) === humanToken)
  await page.reload()
  await page.getByText(humanCredential.id, { exact: true }).waitFor()
  await expectAbsent()

  if (backend) {
    await verifyGrants(humanToken, 'project_list', 'workset_list', ['project_list'])
    await verifyGrants(agentToken, 'workset_list', 'project_list', ['review_list', 'workset_list'])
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
  await dialog.getByText('tool:project_list', { exact: true }).waitFor()
  assert.ok(await dialog.getByRole('button', { name: '取消' }).evaluate((node) => node === document.activeElement), 'Revocation should focus cancel')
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
    for (const name of ['project-summary', 'project-record']) {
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
    await filter('project')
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
    await verifyGrants(agentToken, 'workset_list', 'project_list', ['review_list', 'workset_list'])
    const response = await fetch(`${backend}${path}/${encodeURIComponent(agentCredential.id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${webBearer}` }, redirect: 'error', signal: AbortSignal.timeout(5000) })
    assert.equal(response.status, 204)
  }
  assert.equal(pageErrors.length, 0, 'Browser emitted uncaught exceptions')
  console.log(`MCP Token browser check passed (${backend ? 'isolated HTTP' : 'fixture errors and lifecycle'}).`)
} finally {
  await browser?.close()
  await new Promise((resolve) => server.httpServer.close(resolve))
}
