// Run: node scripts/check-multica-chat.mjs (optional PMO_CHAT_SCREENSHOTS directory).
// Uses the real frontend and an in-memory PMO REST/Phoenix test double, not Multica.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'

const html = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><main id="root"></main><script type="module">
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { ConversationChatPanel } from '/src/components/chat/ConversationChatPanel.tsx';
import { I18nContext } from '/src/i18n/context.ts';
import { translate } from '/src/i18n/index.ts';
import '/src/index.css';
const h = React.createElement;
function Fixture() {
  const [id, setId] = useState('page-a');
  const page = { key: 'document:' + id, type: 'document', id, title: id === 'page-a' ? 'Plan A' : 'Plan B', ref: { type: 'document', id } };
  return h('div', {className:'mx-auto flex h-dvh max-w-5xl flex-col bg-background'},
    h('button', {onClick: () => setId('page-b'), className:'self-start p-2 text-xs text-muted-foreground'}, 'Open page B'),
    h(ConversationChatPanel, {splitLayout: true, pageResources:[page]}));
}
createRoot(document.getElementById('root')).render(h(MemoryRouter, null,
  h(I18nContext.Provider, {value:{locale:'en-US', setLocale(){}, t:(key, params)=>translate('en-US',key,params)}}, h(Fixture))));
</script></html>`

const server = await createServer({ mode: 'test', server: { host: '127.0.0.1', port: 0 }, plugins: [{
  name: 'multica-chat-check', configureServer(vite) { vite.middlewares.use(async (req, res, next) => {
    if (req.url !== '/multica-chat-check') return next()
    res.setHeader('Content-Type', 'text/html')
    res.end(await vite.transformIndexHtml('/multica-chat-check', html))
  }) },
}] })
const executablePath = process.env.CHROME_PATH ?? ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync)
const screenshots = process.env.PMO_CHAT_SCREENSHOTS
const time = Date.now()
const stamp = new Date(time).toISOString()
const agents = [
  { id: 'agent-a', name: 'Mei Ning', description: 'Implements application flows and connects the interface to PMO services.' },
  { id: 'agent-b', name: 'Yuan Yao', description: 'Investigates technical questions and verifies integrations against deployed versions.' },
  { id: 'agent-z', name: 'Archived Agent', archived_at: stamp, description: 'No longer available for new chats.' },
]
const session = { id: 'session-a', agent_id: agents[0].id, status: 'active', title: 'Release handoff', created_at: stamp, updated_at: stamp }
const archived = { ...session, id: 'archived', agent_id: agents[2].id, status: 'archived', title: 'Archived elsewhere' }
let created = false
let removed = false
let unavailable = false
let rows = []
let activeSocket
const history = (messages = rows) => ({ messages, has_more: false, next_cursor: null })
let calls = []
let browser
let page
try {
  await server.listen()
  browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), headless: true })
  page = await browser.newPage({ viewport: { width: 1024, height: 732 } })
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/api/v1/**', (route) => {
    const { pathname } = new URL(route.request().url())
    const path = pathname.replace('/api/v1', '')
    const method = route.request().method()
    const data = (value, status = 200) => route.fulfill({ status, json: { data: value } })
    const error = (code, status) => route.fulfill({ status, json: { error: code, message: code, details: null } })
    if (path === '/chat/agents') return data(agents)
    if (path === '/chat/sessions') {
      if (method === 'GET') return data([...(created && !removed ? [session] : []), archived])
      calls.push({ path, body: route.request().postDataJSON() })
      created = true
      return data(session, 201)
    }
    if (path === '/chat/sessions/archived') return data(archived)
    if (path === '/chat/sessions/archived/messages') return data(history([]))
    if (path === '/chat/sessions/session-a' || path === '/chat/sessions/session-a/messages') {
      if (unavailable) return error('chat_unavailable', 503)
      if (removed) return error('chat_session_not_found', 404)
      if (path === '/chat/sessions/session-a') return data(session)
      if (method === 'GET') return data(history())
      const body = route.request().postDataJSON()
      calls.push({ path, body })
      if (calls.length === 2) return error('chat_timeout', 504)
      const ref = body.refs?.find((item) => item.type === 'document')
      const content = ref ? `${body.content}\n\n[${ref.id === 'page-a' ? 'Plan A' : 'Plan B'}](rinto://document/${ref.id})` : body.content
      rows = [...rows, { id: `m-${calls.length}`, chat_session_id: session.id, role: 'user', content, created_at: new Date(time + calls.length * 2_000).toISOString() }]
      return data({ message_id: rows.at(-1).id, task_id: `task-${calls.length}`, queued: false }, 201)
    }
    if (path === '/references/resolve') return data(route.request().postDataJSON().uris.map((uri) => ({
      uri, type: 'document', state: 'ok', title: uri.endsWith('page-a') ? 'Plan A' : 'Plan B',
    })))
    if (['/prompt_shortcuts', '/actors'].includes(path)) return data([])
    errors.push(`Unexpected request: ${method} ${path}`)
    return error('unexpected', 500)
  })
  await page.routeWebSocket('**/socket/websocket?**', (ws) => {
    ws.onMessage((raw) => {
      const [joinRef, ref, topic, event] = JSON.parse(raw)
      const reply = (response = {}) => ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]))
      const push = (name, payload) => ws.send(JSON.stringify([joinRef, null, topic, name, payload]))
      if (event === 'phx_join') {
        if (topic === 'chat:session-a') activeSocket = { ws, push }
        reply({ realtime: 'ready' })
        push('snapshot', { history: topic === 'chat:archived' ? history([]) : history(), pending: null })
      } else {
        reply()
      }
    })
  })
  const shot = async (name) => {
    if (!screenshots) return
    mkdirSync(screenshots, { recursive: true })
    await page.screenshot({ path: join(screenshots, name), animations: 'disabled' })
  }
  await page.goto(new URL('/multica-chat-check', server.resolvedUrls.local[0]).href)
  const choose = page.getByRole('button', { name: 'Choose an agent' })
  await choose.press('Enter')
  const mei = page.getByRole('menuitemradio', { name: /Mei Ning/ })
  await mei.waitFor()
  assert.equal(await page.getByRole('menuitemradio', { name: /Archived Agent/ }).count(), 0)
  await shot('rinto45-draft-menu-1024.png')
  await mei.press('Enter')
  await page.getByRole('button', { name: 'Agent: Mei Ning' }).waitFor()
  await page.getByRole('button', { name: 'Back to topics' }).click()
  assert.deepEqual(calls, [], 'selecting then canceling a draft does not write')
  await page.getByRole('button', { name: /new topic/i }).click()
  await choose.press('Enter')
  await mei.press('Enter')
  const composer = page.getByRole('textbox')
  const send = page.getByRole('button', { name: 'Send message' })
  await composer.fill('What remains before cutover?')
  await send.click()
  await page.getByText('The chat request timed out.', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: /agent/i }).count(), 0)
  await page.getByRole('button', { name: 'Open page B' }).click()
  const retry = page.getByRole('button', { name: 'Retry this message' })
  await retry.click()
  await page.getByRole('link', { name: 'Plan A', exact: true }).waitFor()
  assert.equal(calls.filter(({ path }) => path === '/chat/sessions').length, 1)
  assert.deepEqual(calls[1].body, calls[2].body, 'retry preserves UUID, content and page A')
  assert.deepEqual(calls[2].body.refs, [{ type: 'document', id: 'page-a' }])
  assert.equal((await composer.textContent()).trim(), '')
  assert.ok(activeSocket, 'real PMO Phoenix subscription joined chat:session-a')
  activeSocket.push('text', { task_id: 'task-3', seq: 2, content: ' validated.' })
  activeSocket.push('text', { task_id: 'task-3', seq: 1, content: 'Local checks' })
  activeSocket.push('text', { task_id: 'task-3', seq: 1, content: 'Local checks' })
  await page.getByText('Local checks validated.', { exact: true }).waitFor()
  activeSocket.push('realtime', { status: 'disconnected' })
  await page.getByText('Updates may be delayed.', { exact: false }).waitFor()
  const completed = { id: 'assistant-3', chat_session_id: session.id, task_id: 'task-3', role: 'assistant', content: 'Local checks validated.', created_at: new Date(time + 7_000).toISOString() }
  rows = [...rows, completed]
  activeSocket.push('snapshot', { history: history(), pending: null })
  activeSocket.push('realtime', { status: 'ready' })
  activeSocket.push('finished', { task_id: 'task-3', message: completed })
  await page.getByText('Updates may be delayed.', { exact: false }).waitFor({ state: 'hidden' })
  assert.equal(await page.getByText('Local checks validated.', { exact: true }).count(), 1)
  await composer.fill('And the next page?')
  await send.click()
  await page.getByRole('link', { name: 'Plan B', exact: true }).waitFor()
  assert.deepEqual(calls[3].body.refs, [{ type: 'document', id: 'page-b' }])
  await page.setViewportSize({ width: 390, height: 754 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await shot('rinto45-session-390.png')
  unavailable = true
  activeSocket.push('realtime', { status: 'disconnected' })
  await page.getByRole('button', { name: 'Refresh history' }).click()
  await page.getByText('The chat connection is unavailable.', { exact: false }).first().waitFor()
  assert.equal(await page.getByText('This chat no longer exists in Multica.', { exact: true }).count(), 0)
  unavailable = false
  removed = true
  activeSocket.push('deleted', { error: 'chat_session_not_found' })
  await page.getByText('This chat no longer exists in Multica.', { exact: true }).waitFor()
  assert.equal(await send.isDisabled(), true)
  await page.getByRole('button', { name: 'Back to topics' }).click()
  assert.equal(await page.getByRole('button', { name: /Release handoff/ }).count(), 0)
  await page.getByRole('button', { name: /Archived elsewhere/ }).click()
  await page.getByText('Archived Agent', { exact: true }).waitFor()
  await page.getByText('Read-only chat', { exact: true }).waitFor()
  assert.equal(await send.isDisabled(), true)
  assert.deepEqual(errors, [])
  console.log('Multica chat UI passed: draft, retry and stable refs, streamed reconciliation, second-page send, responsive layout, outage vs deletion, and archived identity.')
} catch (error) {
  if (page) console.error(await page.locator('body').innerText())
  throw error
} finally {
  await browser?.close()
  await server.close()
}
