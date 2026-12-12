// Writes only to an explicitly selected disposable Compose generation. Run after pnpm build.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { sandboxRpc } from './sandbox-mcp.mjs'

const { API_PROXY_TARGET: backend, RINTO268_ACTOR: actor, RINTO268_MCP: token } = process.env
assert.equal(process.env.RINTO268_ISOLATED_DB, 'yes', 'Confirm disposable backend, migrated schema, project, SHA and generation first')
assert.match(backend ?? '', /^http:\/\/127\.0\.0\.1:\d+$/)
assert.ok(actor && token, 'Provide isolated REST actor and document label MCP tokens')
const name = `Platform-${randomUUID()}`
async function rest(path, body) {
  const response = await fetch(`${backend}/api/v1${path}`, {
    method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${actor}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(10000), redirect: 'error',
  })
  assert.equal(response.status, body ? 201 : 200, path)
  return (await response.json()).data
}
const { id: document_id } = await rest('/documents', { title: name, kind: 'general' })
async function mcp(action, label_id) {
  const response = await sandboxRpc(`${backend}/mcp`, token, 'tools/call', {
    name: 'document-' + action, arguments: label_id ? { document_id, label_id } : { document_id },
  })
  assert.equal(response.status, 200)
  assert.ok(response.result && !response.result.isError, action)
  return response.result.structuredContent ?? JSON.parse(response.result.content[0].text)
}
async function verify(ids) {
  const rows = await rest(`/documents/${document_id}/labels`)
  const { labels } = await mcp('list_labels')
  assert.deepEqual(rows.map(row => row.id), ids)
  assert.deepEqual(labels.map(row => row.id), ids)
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
  const first = await session()
  await button(first, 'New property').click()
  await first.getByLabel('Property name').fill(name)
  for (const [i, value] of ['Web', 'iOS'].entries()) {
    await button(first, 'Add option').click()
    await first.getByLabel(`Option ${i + 1}`).fill(value)
  }
  await button(first, 'Save').click()
  await first.getByText(`Saved “${name}”`).waitFor()
  const second = await session()
  for (const page of [first, second]) {
    await button(page.locator('article').filter({ hasText: name }), 'Edit').click()
    await page.getByLabel('Property name').fill(name + (page === first ? '-winner' : '-draft'))
  }
  await button(first, 'Save').click()
  await first.getByText(`Saved “${name}-winner”`).waitFor()
  await button(second, 'Save').click()
  await second.getByRole('dialog').getByText(`${name}-winner`, { exact: true }).waitFor()
  assert.equal(await second.getByLabel('Property name').inputValue(), name + '-draft')
  const [{ options: [web, ios] }] = await rest(`/properties?name=${name}-winner`)
  await first.goto(`${origin}/documents/${document_id}`)
  await button(first, 'Expand document info').click()
  const edit = () => button(first, 'Edit labels').click()
  const close = () => first.keyboard.press('Escape')
  const check = value => first.getByRole('group', { name: name + '-winner', exact: true }).getByRole('checkbox', { name: value })
  async function toggle(value) {
    await check(value).click()
    await first.getByRole('dialog').getByText(`${name}-winner: ${value} · Saved`, { exact: true }).waitFor()
  }
  await edit(); await toggle('Web'); await close()
  await verify([web.id])
  await mcp('bind_label', ios.id); await mcp('bind_label', ios.id)
  await verify([web.id, ios.id])
  await edit(); await check('iOS').and(first.locator(':checked')).waitFor()
  await toggle('Web'); await close(); await verify([ios.id])
  assert.equal((await mcp('unbind_label', ios.id)).unbound, true)
  await verify([])
  await edit(); await toggle('iOS'); await verify([ios.id])
  const { id: requirementId } = await rest('/requirements', { title: name })
  await first.goto(`${origin}/requirements/${requirementId}`)
  await button(first, 'Manage requirement').click()
  await edit(); await toggle('Web'); await toggle('iOS'); await close()
  const requirementLabels = () => rest(`/requirements/${requirementId}/labels`)
  assert.deepEqual((await requirementLabels()).map(row => row.id), [web.id, ios.id])
  const query = `label_ids=${web.id},${ios.id}&label_match=all`
  const matches = await rest('/requirements?parent_id=all&' + query)
  assert.ok(matches.some(row => row.id === requirementId))
  assert(!matches.some(row => 'labels' in row))
  assert.deepEqual(await rest('/documents/library?' + query), [])
  const any = await rest('/documents/library?' + query.replace('match=all', 'match=any'))
  assert.ok(any.some(row => row.id === document_id))
  assert(!any.some(row => 'labels' in row))
  await edit(); await toggle('Web'); await toggle('iOS'); await close()
  assert.deepEqual(await requirementLabels(), [])
  await verify([ios.id])
  assert.deepEqual(errors, [])
  console.log('PASS: two-session conflict, zero-use first bind and alternating Web/MCP labels, requirement any/all isolation', requirementId, document_id, web.id, ios.id)
} finally {
  await browser?.close()
  await server.close()
}
