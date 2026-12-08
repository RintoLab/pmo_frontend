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
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from '/src/components/layout/AppShell.tsx';
import { ConversationChatPanel } from '/src/components/chat/ConversationChatPanel.tsx';
import { I18nContext } from '/src/i18n/context.ts';
import { translate } from '/src/i18n/index.ts';
import { ThemeProvider } from '/src/theme/ThemeProvider.tsx';
import { FlashProvider } from '/src/components/ui/flash.tsx';
import '/src/index.css';
const h = React.createElement;
function Fixture() {
  const [id, setId] = useState('page-a');
  const page = { key: 'document:' + id, type: 'document', id, title: id === 'page-a' ? 'Plan A' : 'Plan B', ref: { type: 'document', id } };
  return h('div', {className:'mx-auto flex h-dvh max-w-5xl flex-col bg-background'},
    h('button', {onClick: () => setId('page-b'), className:'self-start p-2 text-xs text-muted-foreground'}, 'Open page B'),
    h(ConversationChatPanel, {layout: 'workbench', pageResources:[page]}));
}
createRoot(document.getElementById('root')).render(h(MemoryRouter, {initialEntries:['/conversations']},
  h(I18nContext.Provider, {value:{locale:'en-US', setLocale(){}, t:(key, params)=>translate('en-US',key,params)}},
    h(ThemeProvider, null, h(FlashProvider, null,
      h(Routes, null, h(Route, {element:h(AppShell)}, h(Route, {path:'/conversations', element:h(Fixture)}))))))));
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
const avatarBase = 'https://avatars.example.test/'
const longDuty = '专业界面工程师，负责基于已批准的产品设计、功能界面契约及可运行的功能基础版本，完成正式页面、UI 组件、设计系统、复杂交互、响应式布局及无障碍支持。具备跨 UI 技术栈的工程实现能力，通过实际界面操作、截图分析及视觉验证持续完善实现，确保视觉与交互符合设计，同时保持既有业务语义、应用逻辑及系统契约不变。'
const agents = [
  { id: 'agent-a', name: 'Mei Ning', description: longDuty, avatar_url: `${avatarBase}mei.svg` },
  { id: 'agent-b', name: 'Yuan Yao', description: 'Investigates technical questions and verifies integrations against deployed versions.', avatar_url: `${avatarBase}yuan.svg` },
  { id: 'agent-no-photo', name: 'Test Reviewer', description: 'Reviews changes before release.' },
  { id: 'agent-broken-photo', name: 'Test Analyst', description: 'Checks project requirements.', avatar_url: `${avatarBase}broken.svg` },
  { id: 'agent-empty', name: 'Test Observer', description: '  ' },
  { id: 'agent-z', name: 'Archived Agent', archived_at: stamp, description: 'No longer available for new chats.' },
].map((row) => ({ kind: 'agent', source: 'multica', archived_at: null, avatar_url: null, ...row }))
const session = { id: 'session-a', agent_id: agents[0].id, status: 'active', title: 'Release handoff', created_at: stamp, updated_at: stamp }
const archived = { ...session, id: 'archived', agent_id: 'agent-z', status: 'archived', title: 'Archived elsewhere' }
const sampleSessions = agents.slice(1, 4).map((agent) => ({ ...session, id: `sample-${agent.id}`, agent_id: agent.id, title: `Sample: ${agent.name}` }))
const sampleHistory = (id) => history([{ id: 'same-message-id', chat_session_id: id, role: 'assistant', content: 'Sample reply.', created_at: stamp }])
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
  page = await browser.newPage({ viewport: { width: 1024, height: 732 }, hasTouch: true })
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  // Controlled directory images: distinct artwork, plus a failed request and an absent URL.
  const portraits = {
    'owner.svg': '<circle cx="32" cy="32" r="20" fill="#148"/>',
    'mei.svg': '<rect width="64" height="64" fill="#d5e5fa"/><path fill="#253954" d="M12 41V27a20 20 0 0 1 40 0v14z"/><circle cx="32" cy="28" r="13" fill="#f3c6a2"/><path fill="#253954" d="M17 27q1-18 15-18 16 0 16 17-7-2-11-9-7 9-20 10"/><path fill="#3f6294" d="M6 64q5-21 26-21t26 21"/>',
    'yuan.svg': '<rect width="64" height="64" fill="#f7dfc8"/><circle cx="32" cy="28" r="14" fill="#ab6c49"/><path fill="#5a3231" d="M16 27q-2-7 3-12 0-6 8-6 5-7 13-1 9-1 9 7 5 5 0 13l-5-8-26 4z"/><path fill="#38736d" d="M4 64q7-21 28-21t28 21"/>',
  }
  await page.route(`${avatarBase}**`, (route) => {
    const artwork = portraits[new URL(route.request().url()).pathname.slice(1)]
    assert.equal(route.request().headers().referer, undefined)
    return artwork
      ? route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${artwork}</svg>` })
      : route.fulfill({ status: 404, body: 'No image' })
  })
  await page.route('**/api/v1/**', (route) => {
    const { pathname } = new URL(route.request().url())
    const path = pathname.replace('/api/v1', '')
    const method = route.request().method()
    const data = (value, status = 200) => route.fulfill({ status, json: { data: value } })
    const error = (code, status) => route.fulfill({ status, json: { error: code, message: code, details: null } })
    if (path === '/chat/agents') return data(agents)
    if (path === '/chat/sessions') {
      if (method === 'GET') return data([...(created && !removed ? [session] : []), { ...archived, status: 'active' }, ...sampleSessions])
      calls.push({ path, body: route.request().postDataJSON() })
      created = true
      return data(session, 201)
    }
    const sample = sampleSessions.find((s) => path === `/chat/sessions/${s.id}` || path === `/chat/sessions/${s.id}/messages`)
    if (sample) return data(path.endsWith('/messages') ? sampleHistory(sample.id) : sample)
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
    if (path === '/actors') return data([{ id: 'owner', kind: 'human', source: 'human', name: 'Owner',
      enabled: true, default: false, description: null, avatar_url: `${avatarBase}owner.svg`, inserted_at: stamp, updated_at: stamp }])
    if (path === '/prompt_shortcuts') return data([])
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
        const sample = sampleSessions.find((s) => topic === `chat:${s.id}`)
        push('snapshot', { history: sample ? sampleHistory(sample.id) : topic === 'chat:archived' ? history([]) : history(), pending: null })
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
  const yuan = page.getByRole('menuitemradio', { name: /Yuan Yao/ })
  const missingPhoto = page.getByRole('menuitemradio', { name: /Test Reviewer/ })
  const brokenPhoto = page.getByRole('menuitemradio', { name: /Test Analyst/ })
  const selected = (name) => page.getByRole('button', { name: `Agent: ${name}`, exact: true })
  const expectPortrait = async (owner, url) => {
    const img = owner.locator('img')
    await img.waitFor()
    await img.evaluate((el) => el.decode())
    assert.equal(await img.getAttribute('src'), url)
    assert.equal(await img.getAttribute('alt'), '')
  }
  const expectBot = async (owner) => {
    await owner.locator('svg.lucide-bot').waitFor()
    assert.equal(await owner.locator('img').count(), 0)
  }
  await expectPortrait(mei, agents[0].avatar_url)
  await expectPortrait(yuan, agents[1].avatar_url)
  await expectBot(missingPhoto)
  await expectBot(brokenPhoto)
  const tip = page.getByRole('tooltip', { name: longDuty, exact: true })
  const duty = (scope) => scope.getByText(longDuty, { exact: true })
  const composerShell = page.locator('.conv-composer')
  const assertLines = async (element, lines, clipped) => {
    const metrics = await element.evaluate((el) => [el.clientHeight, parseFloat(getComputedStyle(el).lineHeight), el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth])
    assert.ok(Math.abs(metrics[0] - metrics[1] * lines) <= 1, `Expected ${lines} lines: ${metrics}`)
    assert.equal(metrics[2], clipped)
  }
  await assertLines(duty(mei), 2, true)
  await assertLines(missingPhoto.getByText(agents[2].description), 1, false)
  assert.equal(await page.getByRole('menuitemradio', { name: 'Test Observer' }).locator('.line-clamp-2').count(), 0)
  await mei.focus()
  await tip.waitFor()
  assert.equal(await tip.textContent(), longDuty)
  await page.keyboard.press('Escape')
  await tip.waitFor({ state: 'hidden' })
  await duty(mei).tap()
  await tip.waitFor()
  assert.equal(await mei.getAttribute('aria-checked'), 'false', 'tapping the duty only previews it')
  await page.keyboard.press('Escape')
  await mei.press('Enter')
  await expectPortrait(selected('Mei Ning'), agents[0].avatar_url)
  await assertLines(duty(composerShell), 1, true)
  const initialHeight = (await composerShell.boundingBox()).height
  await duty(composerShell).hover()
  await tip.waitFor()
  assert.equal((await composerShell.boundingBox()).height, initialHeight, 'preview must not move composer')
  await page.getByRole('button', { name: 'Open page B' }).hover() // outside both anchor and tooltip
  await tip.waitFor({ state: 'hidden' })
  await selected('Mei Ning').press('Enter')
  assert.equal(await mei.getAttribute('aria-checked'), 'true')
  await expectPortrait(yuan, agents[1].avatar_url)
  await expectBot(brokenPhoto)
  await shot('rinto45-draft-menu-1024.png')
  await yuan.press('Enter')
  await expectPortrait(selected('Yuan Yao'), agents[1].avatar_url)
  await page.getByRole('menu').waitFor({ state: 'hidden' })
  await page.locator('.conv-composer').getByText(agents[1].description, { exact: true }).waitFor()
  await shot('rinto45-draft-switched-1024.png')
  await selected('Yuan Yao').press('Enter')
  await brokenPhoto.press('Enter')
  await expectBot(selected('Test Analyst'))
  await page.locator('.conv-composer').getByText('Checks project requirements.', { exact: true }).waitFor()
  await selected('Test Analyst').press('Enter')
  await missingPhoto.press('Enter')
  await expectBot(selected('Test Reviewer'))
  await assertLines(composerShell.getByText('Reviews changes before release.', { exact: true }), 1, false)
  await selected('Test Reviewer').press('Enter')
  await page.getByRole('menuitemradio', { name: 'Test Observer' }).press('Enter')
  await selected('Test Observer').waitFor()
  assert.equal(await selected('Test Observer').getAttribute('aria-describedby'), null)
  assert.equal(await composerShell.locator('span[tabindex="0"]').count(), 0)
  const back = page.getByRole('navigation', { name: 'Workbench path' }).getByRole('button', { name: 'Topics', exact: true })
  const list = page.getByRole('complementary', { name: 'Context panel' })
  await back.click()
  assert.deepEqual(calls, [], 'selecting then canceling a draft does not write')
  await list.getByRole('button', { name: 'New topic', exact: true }).click()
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
  const assistantBubble = page.locator('[data-message-role="assistant"]')
  await expectPortrait(assistantBubble, agents[0].avatar_url) // live fragment, before persistence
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
  await expectPortrait(composerShell, agents[0].avatar_url)
  await assertLines(duty(composerShell), 1, true)
  await duty(composerShell).focus()
  await tip.waitFor()
  await page.keyboard.press('Escape')
  await tip.waitFor({ state: 'hidden' })
  await expectPortrait(assistantBubble, agents[0].avatar_url) // persisted message after reconciliation
  const userBubbles = page.locator('[data-message-role="user"]')
  assert.equal(await userBubbles.count(), 2)
  for (const bubble of await userBubbles.all()) await expectPortrait(bubble, `${avatarBase}owner.svg`)
  await shot('rinto45-session-390.png')
  await duty(composerShell).tap()
  await tip.waitFor()
  await composer.tap()
  await tip.waitFor({ state: 'hidden' })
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
  await back.click()
  await list.waitFor()
  assert.equal(await list.getByRole('button', { name: /Release handoff/ }).count(), 0)
  for (const sample of sampleSessions) {
    await page.getByRole('button', { name: new RegExp(sample.title) }).click()
    await assistantBubble.getByText('Sample reply.', { exact: true }).waitFor()
    if (sample.agent_id === agents[1].id) {
      await expectPortrait(assistantBubble, agents[1].avatar_url)
      await expectPortrait(composerShell, agents[1].avatar_url)
    } else {
      await expectBot(assistantBubble) // missing URL or HTTP 404
      await expectBot(composerShell)
    }
    await back.click()
  }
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
