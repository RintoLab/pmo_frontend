// Run from pmo_frontend: node scripts/check-requirement-card-restrictions.mjs
// Real workbench and chat dock; isolated synthetic REST and realtime.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({ mode: 'test', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } })
const stamp = '2026-12-22T03:00:00Z'
const target = '01912345-0000-7000-8000-000000000001'
const other = '01912345-0000-7000-8000-000000000002'
const titles = { [target]: 'Target requirement', [other]: 'Other requirement' }
const session = { id: 'test-session', agent_id: 'agent-a', status: 'active', title: 'Fixture topic', created_at: stamp, updated_at: stamp }
const history = { messages: [], has_more: false, next_cursor: null }
const manual = 'My own notes. Keep this text.'
let priority = 3
let hasParent = false, parentStatus = 200, parentGate, parentReads = 0
let targetFailure, committed = false, targetReads = 0
const priorityWrites = [], chatWrites = [], errors = []

function row(id) {
  return { id, parent_id: hasParent && id === target ? other : null, child_count: 0, priority,
    workload: { task_count: 0, remaining_task_count: 0, unplanned_requirement_count: 0,
      estimate: { total: null, remaining: null, unestimated_tasks: 0, unestimated_tasks_remaining: 0 } },
    title: titles[id], description: `Body of ${titles[id]}`, status: 'backlog', status_sequence: 1,
    archived_at: null, stage: null, inserted_at: stamp, updated_at: stamp, documents: [], multica_issues: [],
    tracking: { kind: 'leaf', as_of: stamp, status_since: stamp, effective_minutes: 0, estimate: null } }
}
function blocks(id) {
  const requirement = row(id)
  return [requirement.title, requirement.description].map((content, position) => ({
    content, position, block_id: `block-${position}`, role: position ? 'body' : 'title',
  }))
}

let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const base = new URL(server.resolvedUrls.local[0])
  const reqPath = id => `/requirements/${id}`
  const fixedLink = id => new URL(`${reqPath(id)}?revision=r1`, base).href
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US', reducedMotion: 'reduce' })
  page.setDefaultTimeout(8000)
  await page.addInitScript(() => sessionStorage.setItem('pmo-conversation-open', '1'))
  page.on('pageerror', error => errors.push(String(error)))
  await page.routeWebSocket('**/socket/websocket?**', ws => ws.onMessage(raw => {
    const [joinRef, ref, topic, event] = JSON.parse(raw)
    ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: { realtime: 'ready' } }]))
    if (event === 'phx_join') ws.send(JSON.stringify([joinRef, null, topic, 'snapshot', { history, pending: null }]))
  }))
  await page.route('**/*', async route => {
    const req = route.request()
    const { origin, pathname, searchParams } = new URL(req.url())
    if (origin !== base.origin) return route.abort()
    if (pathname === '/config.json') return route.fulfill({ json: { apiToken: 'synthetic-token', resourceLinkAllowedHosts: [] } })
    if (!pathname.startsWith('/api/v1/')) return route.continue()
    const path = pathname.slice('/api/v1'.length)
    const json = data => route.fulfill({ json: { data } })
    const failure = status => route.fulfill({ status, json: { error: status === 403 ? 'forbidden' : status === 404 ? 'not_found' : 'fixture_unavailable' } })
    if (path.startsWith('/chat/') && req.method() !== 'GET') { chatWrites.push(path); return failure(500) }
    if (path === '/chat/sessions') return json([session])
    if (path === `/chat/sessions/${session.id}`) return json(session)
    if (path === `/chat/sessions/${session.id}/messages`) return json(history)
    if (path === '/chat/agents') return json([{ id: 'agent-a', name: 'Agent A', kind: 'agent', source: 'multica', archived_at: null }])
    if (path === '/requirements') return json(searchParams.has('parent_id') && searchParams.get('parent_id') !== 'all' ? [] : [row(target), row(other)])
    for (const id of [target, other]) {
      if (path === reqPath(id)) {
        if (req.method() === 'PATCH' && id === target) {
          const patch = req.postDataJSON()
          priorityWrites.push(patch)
          priority = patch.priority
          return json(committed ? { result: 'committed' } : { result: 'updated', id, priority })
        }
        if (searchParams.get('page') === 'content') {
          return json({ id, body_revision_id: 'r1', content_source: 'dedicated', inserted_at: stamp, creator_id: null, next_cursor: null,
            fragments: blocks(id).map(({ content, ...block }) => ({ ...block, start_byte: 0, end_byte: Buffer.byteLength(content), text: content })) })
        }
        if (id === other) {
          parentReads++
          if (parentGate) await parentGate
          if (parentStatus !== 200) return failure(parentStatus)
        } else {
          targetReads++
          if (targetFailure === 'network') return route.abort('failed')
          if (targetFailure) return failure(targetFailure)
        }
        return json(row(id))
      }
      if (path === `${reqPath(id)}/body/revisions/r1`) return json({ id, body_revision_id: 'r1', parent_body_revision_id: null,
        current: true, inserted_at: stamp, creator_id: null, content_source: 'dedicated', blocks: blocks(id) })
    }
    return json([])
  })

  const message = page.locator('.workbench-chat').getByRole('textbox', { name: 'Message', exact: true })
  const button = name => page.getByRole('button', { name, exact: true })
  const priorityButton = scope => scope.getByRole('button', { name: /^Priority:/ })
  const navigateTo = async id => {
    await page.locator(`[data-requirement-link="${id}"]`).click()
    await page.waitForURL(`**${reqPath(id)}`)
  }
  const pickPriority = async (scope, label) => {
    await priorityButton(scope).click()
    await page.getByRole('menuitemradio', { name: label, exact: true }).click()
  }
  const prefill = async id => {
    await button('Bring to chat').click()
    await page.getByRole('dialog', { name: 'Append the version link?' }).getByRole('button', { name: 'Confirm', exact: true }).click()
    await page.waitForFunction(link => document.querySelector('.workbench-chat [role="textbox"]')?.innerText.includes(link), fixedLink(id))
  }

  for (const loss of [403, 404, 'committed']) {
    priority = 3; targetFailure = undefined; committed = false
    await page.goto(new URL('/?view=requirements', base).href)
    await page.getByText(session.title, { exact: true }).click()
    await message.fill(manual)
    await navigateTo(other)
    await prefill(other)
    await page.getByRole('navigation', { name: 'Workbench path' }).getByRole('button', { name: 'Requirements', exact: true }).click()
    await navigateTo(target)
    await prefill(target)
    const allText = `${manual}\n${fixedLink(other)}\n${fixedLink(target)}`
    assert.equal(await message.innerText(), allText)

    if (loss === 403) {
      for (const [failure, option] of [[503, 'P1 · High'], ['network', 'P2 · Normal']]) {
        targetFailure = failure
        await pickPriority(page, option)
        await button('Retry').waitFor()
        assert.equal(await message.innerText(), allText, `${failure} must not clear draft links`)
        targetFailure = undefined
        await button('Retry').click()
        await page.getByRole('button', { name: `Priority: ${option}`, exact: true }).waitFor()
      }
    }

    const writes = priorityWrites.length, reads = targetReads
    if (loss === 'committed') committed = true
    else targetFailure = loss
    await pickPriority(page, 'P1 · High')
    await page.getByText(loss === 'committed' ? 'Submitted. You no longer have access to its details.'
      : 'You no longer have access to this version.', { exact: true }).waitFor()
    assert.equal(await message.innerText(), `${manual}\n${fixedLink(other)}`)
    assert.equal(priorityWrites.length, writes + 1)
    assert.equal(targetReads, reads + (loss === 'committed' ? 0 : 1), 'do not reopen a denied or already committed read')
  }

  // A child card can render independently of its parent; only null denotes a root.
  committed = false; targetFailure = undefined; priority = 3; hasParent = true; parentStatus = 503
  let releaseParent
  parentGate = new Promise(resolve => { releaseParent = resolve })
  await page.goto(new URL(`/?view=requirements&requirement=${target}`, base).href)
  const card = page.getByRole('dialog')
  const parentField = card.getByText('Parent requirement', { exact: true }).locator('..').locator('dd')
  await parentField.getByText('Loading…', { exact: true }).waitFor()
  assert.equal(await card.getByText('Top-level requirement', { exact: true }).count(), 0)
  releaseParent(); parentGate = undefined
  await parentField.getByText('Parent details unavailable', { exact: true }).waitFor()
  assert.equal(await parentField.getByText(titles[other], { exact: true }).count(), 0)
  assert.equal(await card.getByText('Top-level requirement', { exact: true }).count(), 0)
  parentStatus = 200
  await parentField.getByRole('button', { name: 'Retry', exact: true }).click()
  await parentField.getByRole('button', { name: titles[other], exact: true }).waitFor()

  await card.getByRole('button', { name: 'Edit title', exact: true }).click()
  const draft = card.getByRole('textbox', { name: 'Title', exact: true })
  await draft.fill('Independent child draft')
  parentStatus = 403
  const deniedParent = page.waitForResponse(res => new URL(res.url()).pathname === `/api/v1${reqPath(other)}` && res.status() === 403)
  await pickPriority(card, 'P1 · High')
  await deniedParent
  assert.equal(await draft.inputValue(), 'Independent child draft')
  await card.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('dialog', { name: 'Discard unsaved content?' }).getByRole('button', { name: 'Confirm', exact: true }).click()
  await parentField.getByText('Parent details unavailable', { exact: true }).waitFor()
  assert.equal(await parentField.getByText(titles[other], { exact: true }).count(), 0)
  assert.equal(await card.getByText('Top-level requirement', { exact: true }).count(), 0)

  hasParent = false
  const previousReads = parentReads
  await page.goto(new URL(`/?view=requirements&requirement=${target}`, base).href)
  await parentField.getByText('Top-level requirement', { exact: true }).waitFor()
  assert.equal(parentReads, previousReads, 'a root has no parent detail to fetch')
  assert.deepEqual(chatWrites, [], 'prefill and clearing must not write or send a chat message')
  assert.deepEqual(errors, [])
  console.log('Requirement card passed: scoped chat prefill cleanup (403/404/committed), no cleanup on 503/network, and parent loading/failure/recovery/denial vs root.')
} finally {
  await browser?.close()
  await server.close()
}
