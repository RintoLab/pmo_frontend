// After pnpm build, use a fresh local pgvector DB and PMO with the fact_list effective view.
// KNOWLEDGE_SANDBOX=1 API_PROXY_TARGET=http://127.0.0.1:<port> API_TOKEN=<sandbox web token>
// KNOWLEDGE_MCP_TOKEN=<sandbox agent credential> node scripts/check-knowledge-live.mjs
// The agent token never goes to the browser. Fixtures persist in the disposable DB.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const { KNOWLEDGE_SANDBOX, API_PROXY_TARGET, API_TOKEN, KNOWLEDGE_MCP_TOKEN } = process.env
assert(KNOWLEDGE_SANDBOX === '1' && /^http:\/\/127\.0\.0\.1:\d+$/.test(API_PROXY_TARGET) && API_TOKEN && KNOWLEDGE_MCP_TOKEN,
  'An explicit disposable loopback backend and both sandbox credentials are required')
const stamp = randomUUID()
const version = '2026-07-28'
async function mcp(name, args) {
  const response = await fetch(`${API_PROXY_TARGET}/mcp/all`, {
    method: 'POST', redirect: 'error',
    headers: { Authorization: `Bearer ${KNOWLEDGE_MCP_TOKEN}`, 'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream', 'mcp-protocol-version': version, 'mcp-method': 'tools/call', 'mcp-name': name },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args, _meta: {
      'io.modelcontextprotocol/protocolVersion': version, 'io.modelcontextprotocol/clientCapabilities': {},
    } } }),
  })
  assert(response.ok, `${name}: HTTP ${response.status}`)
  const raw = await response.text()
  const json = raw.startsWith('{') ? raw : raw.split('\n').find(line => line.startsWith('data: {'))?.slice(6)
  const { result } = JSON.parse(json)
  assert(result && !result.isError, `MCP rejected ${name}: ${result?.content?.[0]?.text ?? ''}`)
  return result.structuredContent ?? JSON.parse(result.content[0].text)
}

const server = await preview({ preview: { host: '127.0.0.1', port: 0, proxy: { '/api': API_PROXY_TARGET } } })
let browser
try {
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`
  const habitBody = `Verification habit ${stamp}`
  const factSubject = `Verification fact ${stamp}`
  const { habit_id: archivedHabit } = await mcp('habit_register', { body: habitBody, request_id: stamp })
  await mcp('habit_archive', { ids: [archivedHabit] })
  const { habit_id: habit } = await mcp('habit_register', { body: `Active ${habitBody}`, request_id: `${stamp}-active` })
  const { fact_id: fact, pending_revision_id: r1 } = await mcp('fact_register', {
    subject: factSubject, statement: 'R1 confirmed evidence', request_id: stamp,
  })
  const { id: label } = await mcp('label_create', { name: 'sandbox', value: stamp })
  await mcp('habit_label_bind', { id: archivedHabit, label_id: label })
  await mcp('fact_label_bind', { id: fact, label_id: label })
  const skillBody = 'Skill candidate ready for review.'
  const revised = 'Revised skill candidate that still needs review.'
  const { skill_id: skill } = await mcp('skill_submit', { name: `Verification skill ${stamp}`, body: skillBody, sources: [], request_id: stamp })

  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 900 } })
  const other = await browser.newPage({ locale: 'en-US', viewport: { width: 390, height: 844 } })
  for (const tab of [page, other]) tab.setDefaultTimeout(10000)
  const visible = (tab, text) => tab.getByText(text, { exact: true }).first().waitFor()
  const confirm = (tab, kind) => tab.locator(`[data-action-id="${kind}.confirm"]`)
  const capture = (tab, name) => process.env.WORKBENCH_SCREENSHOTS && tab.screenshot({
    path: resolve(process.env.WORKBENCH_SCREENSHOTS, `${name}.png`), animations: 'disabled',
  })
  const submit = async (tab, kind, id, body, status, rid) => {
    const path = `/api/v1/${kind}s/${id}${rid ? `/revisions/${rid}` : ''}/confirm`
    const [result] = await Promise.all([
      tab.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === 'POST'),
      confirm(tab, kind).click(),
    ])
    assert.deepEqual(result.request().postDataJSON(), body)
    assert.equal(result.status(), status, JSON.stringify(await result.json()))
    return result.json()
  }
  await page.goto(`${origin}/habits?label_id=${label}&confirmed=false&archived=true`)
  await visible(page, habitBody)
  assert.deepEqual(await page.getByRole('navigation', { name: 'Knowledge library' }).getByRole('link').allTextContents(), ['Habits', 'Facts', 'Skills'])
  await page.getByRole('main').getByRole('link', { name: /Verification habit/ }).click()
  await page.getByText('Record materials', { exact: true }).click()
  await visible(page, `sandbox = ${stamp}`)
  await visible(page, 'No confirmed content yet.')
  assert.equal(await confirm(page, 'habit').count(), 0)
  await page.goto(`${origin}/habits/${habit}`)
  await page.waitForURL(url => url.searchParams.has('review'))
  const habitRevision = new URL(page.url()).searchParams.get('review')
  await other.goto(page.url())
  await visible(other, `Active ${habitBody}`)
  await other.getByRole('button', { name: 'Show context panel', exact: true }).press('Enter')
  await confirm(other, 'habit').waitFor()
  assert.equal((await submit(page, 'habit', habit, { expected_current_revision_id: null }, 200, habitRevision)).status, 'confirmed')
  assert.equal((await submit(other, 'habit', habit, { expected_current_revision_id: null }, 200, habitRevision)).status, 'already_confirmed')
  await visible(other, 'This version was already confirmed.')

  await page.goto(`${origin}/facts?label_id=${label}&confirmed=false&archived=false`)
  await visible(page, factSubject)
  await page.getByRole('main').getByRole('link', { name: /Verification fact/ }).click()
  assert.equal((await submit(page, 'fact', fact, { revision_id: r1, expected_current_revision_id: null }, 200)).status, 'confirmed')
  const { revision_id: r2 } = await mcp('fact_propose_correction', { id: fact, base_revision_id: r1,
    statement: 'R2 candidate not yet effective', evidence: 'Sandbox evidence supporting the correction', request_id: stamp })
  const { records } = await mcp('fact_list', { view: 'effective', label_id: label })
  assert.deepEqual(records, [{
    id: fact, revision_id: r1, subject: factSubject, applies_to: null, statement: 'R1 confirmed evidence',
  }], 'While R2 is pending, the effective view exposes only R1 and no candidate or audit fields')
  await page.goto(`${origin}/facts?label_id=${label}&confirmed=false&archived=false`)
  await visible(page, 'No matching facts')
  await page.goto(`${origin}/facts?label_id=${label}&confirmed=true&archived=false`)
  await visible(page, factSubject)
  await visible(page, 'Correction pending')
  await capture(page, 'live-fact-filters-desktop')
  await page.goto(`${origin}/facts?project=old-slug&facts=search&factQuery=R1`)
  await visible(page, 'Project-scoped Fact links have been retired')
  await page.getByRole('main').getByRole('link', { name: 'Open Facts library', exact: true }).click()
  await page.waitForURL(url => url.pathname === '/facts' && url.search === '')
  await page.goto(`${origin}/facts?fact=${fact}&evidence=${r1}`)
  await visible(page, 'Evidence bookmark')
  await visible(page, 'R1 confirmed evidence')
  assert.equal(await confirm(page, 'fact').count(), 0)
  await page.goto(`${origin}/facts?fact=${fact}&review=${r2}`)
  await visible(page, 'R2 candidate not yet effective')
  await capture(page, 'live-fact-review-desktop')
  await submit(page, 'fact', fact, { revision_id: r2, expected_current_revision_id: r1 }, 200)

  await other.goto(`${origin}/skills/${skill}`)
  await visible(other, skillBody)
  await mcp('skill_update', { id: skill, expected_content_seq: 1, name: `Verification skill ${stamp}`, body: revised,
    sources: [{ habit_id: habit, content_seq: 1, fully_covered: true }] })
  const conflict = await submit(other, 'skill', skill, { expected_content_seq: 1 }, 409)
  assert.equal(conflict.error, 'knowledge_content_conflict')
  assert(await confirm(other, 'skill').isDisabled())
  await visible(other, skillBody)
  await other.getByRole('button', { name: 'Reload record' }).scrollIntoViewIfNeeded()
  await capture(other, 'live-skill-conflict-mobile')
  await other.getByRole('button', { name: 'Reload record' }).click()
  await visible(other, revised)
  assert.equal(await other.getByRole('main').evaluate(el => el.scrollWidth), await other.getByRole('main').evaluate(el => el.clientWidth))
  await submit(other, 'skill', skill, { expected_content_seq: 2 }, 200)
  await visible(other, 'This version was confirmed.')
  await mcp('habit_update', { id: habit, expected_content_seq: 1, body: `${habitBody} updated` })
  await other.reload()
  await visible(other, 'Latest version 2')
  assert.equal(await other.getByText('Source review needed', { exact: true }).count(), 0)
  await mcp('habit_confirm', { id: habit, expected_content_seq: 2 })
  const sourceReview = await mcp('skill_show', { id: skill })
  assert.equal(sourceReview.approved, true)
  await other.reload()
  await visible(other, 'Source review needed')
  await visible(other, 'Confirmed')
  assert.equal(await confirm(other, 'skill').count(), 0)
  console.log('PASS: real PMO projections, three confirmations, replay, R1/R2, stale Skill conflict and source-review continuity')
} finally {
  await browser?.close()
  await new Promise((done, reject) => server.httpServer.close(error => error ? reject(error) : done()))
}
