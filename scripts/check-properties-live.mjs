// Writes only to an explicitly selected disposable Compose generation. Run after pnpm build.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { sandboxRpc } from './sandbox-mcp.mjs'

const {
  API_PROXY_TARGET: backend, RINTO268_ACTOR: actor, RINTO268_MCP: documentToken, RINTO297_SHOW: detailToken,
  RINTO268_WRITE: writer, RINTO268_PROPERTY_READ: propertyReader, RINTO268_LABEL_READ: labelReader,
} = process.env
assert.equal(process.env.RINTO268_ISOLATED_DB, 'yes', 'Confirm disposable backend, migrated schema, project, SHA and generation first')
assert.match(backend ?? '', /^http:\/\/127\.0\.0\.1:\d+$/)
assert.equal(process.env.RINTO268_CTYPE, 'en_US.utf8', 'Check the actual database LC_CTYPE before running the Unicode collision case')
const credentials = [actor, documentToken, detailToken, writer, propertyReader, labelReader]
assert.ok(credentials.every(Boolean) && new Set(credentials).size === credentials.length, 'Separate sandbox credentials required')
const suffix = randomUUID()
const name = `platform-${suffix}`
const original = { name: ` Platform-${suffix} `, options: [{ value: ' Web ' }, { value: 'iOS' }] }
async function request(path, body, status = body ? 201 : 200) {
  const response = await fetch(`${backend}/api/v1${path}`, {
    method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${actor}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(10000), redirect: 'error',
  })
  assert.equal(response.status, status, path)
  return response.json()
}
async function rest(path, body) {
  return (await request(path, body)).data
}
async function call(token, tool, args, expectError = false) {
  const response = await sandboxRpc(`${backend}/mcp`, token, 'tools/call', { name: tool, arguments: args })
  assert.equal(response.status, 200)
  assert.ok(response.result, tool)
  assert.equal(!!response.result.isError, expectError, tool)
  return response.result.structuredContent ?? JSON.parse(response.result.content[0].text)
}
for (const [token, tools] of [
  [documentToken, ['document-bind_label', 'document-unbind_label']], [detailToken, ['document-show']],
  [writer, ['property-write']], [propertyReader, ['property-list']], [labelReader, ['label-list']],
]) {
  const response = await sandboxRpc(`${backend}/mcp`, token, 'tools/list')
  assert.deepEqual(response.result?.tools.map(tool => tool.name).sort(), tools)
}
const { id: document_id } = await rest('/documents', { title: name, kind: 'general' })
for (const name of ['document-list_labels', 'document-list_label_candidates', 'document-show']) {
  const result = await sandboxRpc(`${backend}/mcp`, documentToken, 'tools/call', { name, arguments: { document_id } })
  assert.ok(result.error && !result.result, name + ' must not dispatch')
}
function mcp(action, label_id) {
  return call(documentToken, 'document-' + action, label_id ? { document_id, label_id } : { document_id })
}
async function verifyQueries(key, queryName) {
  const filter = { k: queryName, v: ' WeB ' }
  const properties = await rest('/properties?' + new URLSearchParams({ name: queryName }))
  assert.deepEqual(properties, [key])
  assert.deepEqual((await call(propertyReader, 'property-list', { name: queryName })).properties, properties)
  const labels = await request('/labels?' + new URLSearchParams(filter))
  assert.deepEqual(labels, [{ ...key.options[0], name: key.name }])
  assert.deepEqual(await call(labelReader, 'label-list', filter), { [key.name]: { web: key.options[0].id } })
}
async function verify(ids) {
  const rows = await rest(`/documents/${document_id}/labels`)
  const { labels } = await call(detailToken, 'document-show', { document_id })
  assert.deepEqual(rows.map(row => row.id), ids)
  assert.deepEqual(labels, rows)
}
const server = await preview({ configFile: false, preview: {
  host: '127.0.0.1', port: 0, proxy: { '/api': { target: backend, changeOrigin: true } },
} })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const errors = []
  const button = (page, name) => page.getByRole('button', { name, exact: true })
  async function session() {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(10000)
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(() => localStorage.setItem('pmo-locale', 'en-US'))
    await page.routeWebSocket('**/socket/**', () => {})
    await page.route(origin + '/config.json', route => route.fulfill({ json: { resourceLinkAllowedHosts: [], apiToken: actor } }))
    await page.goto(origin + '/settings/properties')
    return page
  }
  async function save(page, method, status, expected) {
    const pending = page.waitForResponse(res => res.request().method() === method && res.url().includes('/api/v1/properties'))
    await button(page, 'Save').click()
    const response = await pending
    assert.deepEqual(response.request().postDataJSON(), expected)
    assert.equal(response.status(), status)
    return response.json()
  }
  const first = await session()
  const duplicate = { name: 'collision-' + suffix, options: [{ value: 'İ' }, { value: 'i' }] }
  const snapshot = await rest('/properties')
  const labelsBefore = await request('/labels')
  await button(first, 'New property').click()
  await first.getByLabel('Property name').fill(duplicate.name)
  for (const [i, { value }] of duplicate.options.entries()) {
    await button(first, 'Add option').click()
    await first.getByLabel(`Option ${i + 1}`).fill(value)
  }
  const rejected = await save(first, 'POST', 422, duplicate)
  assert.equal(rejected.error, 'validation_error')
  await first.getByRole('dialog').getByRole('alert').waitFor()
  assert.equal((await request('/properties', duplicate, 422)).error, rejected.error)
  assert.deepEqual(await call(writer, 'property-write', { action: 'create', ...duplicate }, true), { code: rejected.error })
  assert.deepEqual(await rest('/properties'), snapshot)
  assert.deepEqual(await request('/labels'), labelsBefore)
  for (const path of ['/properties?name=%20', '/labels?k=%20', '/labels?v=Web']) {
    assert.equal((await request(path, undefined, 422)).error, 'validation_error')
  }
  await first.getByLabel('Property name').fill(original.name)
  for (const [i, { value }] of original.options.entries()) await first.getByLabel(`Option ${i + 1}`).fill(value)
  const { data: key } = await save(first, 'POST', 201, original)
  assert.equal(key.name, name)
  assert.equal(key.lock_version, 1)
  assert.deepEqual(key.options.map(row => [row.value, row.position]), [['web', 0], ['ios', 1]])
  await first.getByText(`Saved: ${name}`, { exact: true }).waitFor()
  await verifyQueries(key, original.name)
  await button(first.locator('article').filter({ hasText: name }), 'Edit').click()
  const caseOnly = `Platform-${suffix}`
  await first.getByLabel('Property name').fill(caseOnly)
  const { data: renamed } = await save(first, 'PATCH', 200, { name: caseOnly, expected_lock_version: 1 })
  assert.deepEqual(renamed, { ...key, lock_version: 2 })
  await first.getByRole('dialog').waitFor({ state: 'hidden' })
  const second = await session()
  for (const page of [first, second]) {
    await button(page.locator('article').filter({ hasText: name }), 'Edit').click()
    await page.getByLabel('Property name').fill(caseOnly + (page === first ? '-Winner' : '-DRAFT'))
  }
  const { data: winner } = await save(first, 'PATCH', 200, { name: caseOnly + '-Winner', expected_lock_version: 2 })
  assert.deepEqual(winner, { ...key, name: name + '-winner', lock_version: 3 })
  const stale = await save(second, 'PATCH', 409, { name: caseOnly + '-DRAFT', expected_lock_version: 2 })
  assert.equal(stale.error, 'property_version_conflict')
  assert.deepEqual(stale.details.current, winner)
  await second.getByRole('dialog').getByText(winner.name, { exact: true }).waitFor()
  assert.equal(await second.getByLabel('Property name').inputValue(), caseOnly + '-DRAFT')
  await verifyQueries(winner, caseOnly + '-Winner')
  const [web, ios] = winner.options
  await button(first.locator('article').filter({ hasText: winner.name }), 'Edit').click()
  await first.getByLabel('Option 2').fill(' iOS ')
  await button(first, 'Move up').last().click()
  const { data: reordered } = await save(first, 'PATCH', 200, {
    expected_lock_version: 3, options: [{ id: ios.id, value: ' iOS ' }, { id: web.id, value: 'web' }],
  })
  assert.deepEqual(reordered, {
    ...winner, lock_version: 4, options: [{ ...ios, position: 0 }, { ...web, position: 1 }],
  })
  await first.getByRole('dialog').waitFor({ state: 'hidden' })
  await first.goto(`${origin}/documents/${document_id}`)
  await button(first, 'Expand document info').click()
  const edit = () => button(first, 'Edit labels').click()
  const close = () => first.keyboard.press('Escape')
  const check = value => first.getByRole('group', { name: name + '-winner', exact: true }).getByRole('checkbox', { name: value })
  async function toggle(value) {
    await check(value).click()
    await first.getByRole('dialog').getByText(`${name}-winner: ${value} · Saved`, { exact: true }).waitFor()
  }
  await edit(); await toggle('web'); await close()
  await verify([web.id])
  await mcp('bind_label', ios.id); await mcp('bind_label', ios.id)
  await verify([ios.id, web.id])
  const candidate = async () => (await rest('/documents/label-candidates')).some(l => l.id === ios.id)
  const secondDoc = await rest('/documents', { title: name + '-second', kind: 'general' })
  const other = { document_id: secondDoc.id, label_id: ios.id }
  await call(documentToken, 'document-bind_label', other)
  assert.equal(await candidate(), true)
  await edit(); await check('ios').and(first.locator(':checked')).waitFor()
  await toggle('web'); await close(); await verify([ios.id])
  assert.equal((await mcp('unbind_label', ios.id)).unbound, true)
  assert.equal((await mcp('unbind_label', ios.id)).unbound, false)
  await verify([])
  assert.equal(await candidate(), true)
  await call(documentToken, 'document-unbind_label', other)
  assert.equal(await candidate(), false)
  assert.deepEqual(await call(labelReader, 'label-list', { k: name + '-winner', v: 'ios' }),
    { [name + '-winner']: { ios: ios.id } })
  await edit(); await toggle('ios'); await verify([ios.id])
  const { id: requirementId } = await rest('/requirements', { title: name })
  await first.goto(`${origin}/requirements/${requirementId}`)
  await button(first, 'Manage requirement').click()
  await edit(); await toggle('web'); await toggle('ios'); await close()
  const requirementLabels = () => rest(`/requirements/${requirementId}/labels`)
  assert.deepEqual((await requirementLabels()).map(row => row.id), [ios.id, web.id])
  const query = `label_ids=${web.id},${ios.id}&label_match=all`
  const matches = await rest('/requirements?parent_id=all&' + query)
  assert.ok(matches.some(row => row.id === requirementId))
  assert(!matches.some(row => 'labels' in row))
  assert.deepEqual(await rest('/documents/library?' + query), [])
  const any = await rest('/documents/library?' + query.replace('match=all', 'match=any'))
  assert.ok(any.some(row => row.id === document_id))
  assert(!any.some(row => 'labels' in row))
  await edit(); await toggle('web'); await toggle('ios'); await close()
  assert.deepEqual(await requirementLabels(), [])
  await verify([ios.id])
  assert.deepEqual(await rest('/properties/' + key.id), reordered)
  assert.deepEqual(errors, [])
  console.log('PASS: en_US.utf8 Web/REST/MCP collision, raw payloads, four queries, 409, zero-use binding, Web/MCP interop, any/all', requirementId, document_id, web.id, ios.id)
} finally {
  await browser?.close()
  await server.close()
}
