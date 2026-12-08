// After pnpm build: node scripts/check-conversations-workbench.mjs
// Uses the real route and dock with isolated API data. Optional: CHROME_PATH, PMO_CHAT_SCREENSHOTS.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const screenshotDir = process.env.PMO_CHAT_SCREENSHOTS
const now = new Date('2026-12-06T10:30:00Z')
const agent = { id: 'agent', name: '紫灵', kind: 'agent', source: 'multica', avatar_url: null, description: null, archived_at: null }
const topics = [
  ['newest', '需求文档的阅读顺序', '2026-12-06T10:27:00.000000001Z'],
  ['release', '发布前的验收清单', '2026-12-06T10:18:00Z'],
  ['test', '梳理测试环境依赖', '2026-12-06T09:30:00Z'],
  ['schedule', '复核排期变更', '2026-12-05T16:25:00Z'],
  ['docs', '文档目录调整', '2026-12-05T09:40:00Z'],
  ['home', '工作区入口命名', '2026-12-04T09:00:00Z'],
  ['feedback', '梳理本周反馈', '2026-12-03T09:00:00Z'],
].map(([id, title, updated_at]) => ({ id, title, updated_at, created_at: '2026-12-01T09:00:00Z', status: 'active', agent_id: agent.id }))
const [newest, release, test, schedule, docs, home, feedback] = topics
const unsorted = [docs, test, feedback, release, newest, home, schedule]
const archived = { ...feedback, status: 'archived' }
const history = (id) => ({ messages: id === 'release' ? [
  { id: 'm1', chat_session_id: id, role: 'user', content: '这次发布前，先核对哪几项？', created_at: release.updated_at },
  { id: 'm2', chat_session_id: id, role: 'assistant', content: '先走一遍完整的使用路径：打开话题，找到上次的讨论，再继续回复。\n重点看两个地方：能否认出当前话题，以及收起列表后能否继续阅读。', created_at: '2026-12-06T10:19:00Z' },
] : [], has_more: false, next_cursor: null })
let rows = unsorted
let listReads = 0
let archiveAttempts = 0
const finishArchive = Promise.withResolvers()
let threadReads = 0
const writes = []
const finishSend = Promise.withResolvers()
let browser

try {
  if (screenshotDir) await mkdir(screenshotDir, { recursive: true })
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', timezoneId: 'UTC', colorScheme: 'light' })
  await page.clock.setFixedTime(now)
  page.setDefaultTimeout(8_000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.routeWebSocket('**/socket/**', ws => ws.onMessage(message => {
    const [joinRef, ref, topic] = JSON.parse(message)
    ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: { realtime: 'ready' } }]))
  }))
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    const path = url.pathname
    if (path === '/config.json') return route.fulfill({ json: { resourceLinkAllowedHosts: [] } })
    if (!path.startsWith('/api/v1/')) return route.continue()
    const data = (value) => route.fulfill({ json: { data: value } })
    if (route.request().method() !== 'GET') {
      writes.push(path)
      if (path === '/api/v1/chat/sessions/release/archive') {
        assert.equal(route.request().method(), 'PATCH')
        assert.deepEqual(route.request().postDataJSON(), { archived: true })
        if (++archiveAttempts === 1) return route.fulfill({ status: 504, json: { error: 'chat_timeout' } })
        await finishArchive.promise
        rows = rows.filter(topic => topic.id !== release.id)
        return data({ ...release, status: 'archived' })
      }
      if (path === '/api/v1/chat/sessions/release/messages') {
        await finishSend.promise
      }
      return route.fulfill({ status: 422, json: { error: 'chat_rejected', message: 'Controlled rejection' } })
    }
    if (path === '/api/v1/chat/agents') return data([agent])
    if (path === '/api/v1/chat/sessions') { assert.equal(url.search, ''); listReads++; return data(rows) }
    const sessionPath = path.match(/^\/api\/v1\/chat\/sessions\/([^/]+)(\/messages)?$/)
    if (sessionPath) {
      const topic = rows.find(topic => topic.id === sessionPath[1])
      threadReads++
      return data(sessionPath[2] ? history(topic.id) : topic.id === feedback.id ? archived : topic)
    }
    return data([])
  })

  const panel = page.locator('#workbench-context')
  const toggle = page.getByRole('button').and(page.locator('[aria-controls="workbench-context"]'))
  const breadcrumb = page.locator('.workbench-location-slot').getByRole('navigation')
  const trail = breadcrumb.locator('[aria-current="page"]')
  const back = breadcrumb.getByRole('button', { name: '话题', exact: true })
  const main = page.getByRole('main')
  const composer = main.getByRole('textbox')
  const list = panel.getByRole('list', { name: '话题', exact: true })
  const refresh = panel.getByRole('button', { name: '刷新会话' })
  const newTopic = panel.getByRole('button', { name: '新话题' })
  const row = (topic) => list.getByRole('button', { name: new RegExp(topic.title) })
  const shot = (name) => screenshotDir && page.screenshot({ path: join(screenshotDir, `${name}.png`), animations: 'disabled' })
  const order = async (expected = topics) => {
    await row(expected[0]).waitFor()
    assert.deepEqual(await list.locator('button:has(time)').evaluateAll(buttons => buttons.map(button => button.title)), expected.map(topic => topic.title))
  }
  const exactTrail = (title) => trail.getByText(title, { exact: true }).waitFor()
  const fits = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width)

  await page.goto(`${origin}/conversations`)
  await order()
  assert.equal(await list.locator('time[datetime]').count(), topics.length)
  assert.equal(await panel.locator('h3, [aria-expanded]').count(), 0, 'no date headings or group folds')
  assert.equal(await newTopic.getAttribute('aria-current'), 'true')
  assert.equal(await page.getByRole('contentinfo').getByRole('button', { name: '新话题' }).count(), 0, 'preserve the dock’s existing route visibility')
  const trailLeft = (await breadcrumb.boundingBox()).x
  await row(release).click()
  await exactTrail(release.title)
  await main.getByText('这次发布前，先核对哪几项？', { exact: true }).waitFor()
  assert.equal(await row(release).getAttribute('aria-current'), 'true')
  await order()
  assert.equal(await main.getByRole('button', { name: '返回话题列表' }).count(), 0)
  await fits()
  await shot('rinto-193-desktop-1440')

  await composer.fill('先保留这段未发送的输入')
  const beforeToggle = [listReads, threadReads]
  const mainWidth = (await main.boundingBox()).width
  await toggle.press('Space')
  await panel.waitFor({ state: 'hidden' })
  assert.ok((await main.boundingBox()).width > mainWidth)
  assert.equal((await breadcrumb.boundingBox()).x, trailLeft)
  await exactTrail(release.title)
  await toggle.press('Enter')
  await order()
  assert.equal(await composer.innerText(), '先保留这段未发送的输入')
  assert.deepEqual([listReads, threadReads], beforeToggle, 'visibility toggles must not read or reopen a thread')
  assert.deepEqual(writes, [])

  await back.click()
  await exactTrail('话题')
  assert.equal(await main.getByRole('textbox').count(), 0, 'breadcrumb really returns to the list')
  await panel.waitFor()
  assert.equal(await panel.locator('[aria-current=true]').count(), 0)

  await row(release).click()
  await exactTrail(release.title)
  await main.getByText('这次发布前，先核对哪几项？', { exact: true }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await panel.waitFor({ state: 'hidden' })
  await fits()
  const mobileWidth = (await main.boundingBox()).width
  await toggle.click()
  await order()
  assert.equal((await main.boundingBox()).width, mobileWidth, 'drawer overlays instead of resizing the thread')
  await shot('rinto-193-narrow-drawer-390')
  await row(test).focus()
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  assert.equal(await toggle.evaluate(button => button === document.activeElement), true)
  await exactTrail(release.title)
  await toggle.click()
  await row(test).click()
  await panel.waitFor({ state: 'hidden' })
  await exactTrail(test.title)
  await back.click()
  await order()
  await row(release).click()
  await panel.waitFor({ state: 'hidden' })
  await exactTrail(release.title)
  await main.getByText('这次发布前，先核对哪几项？', { exact: true }).waitFor()
  await fits()
  await shot('rinto-193-narrow-reading-390')

  await composer.fill('保持当前话题的输入')
  await toggle.click()
  await row(release).click()
  await panel.waitFor({ state: 'hidden' })
  assert.equal(await composer.innerText(), '保持当前话题的输入')

  const send = main.getByRole('button', { name: '发送消息' })
  const requested = page.waitForRequest(request => request.method() === 'POST' &&
    request.url() === `${origin}/api/v1/chat/sessions/release/messages`)
  await send.click()
  await requested
  await toggle.click()
  try {
    assert.equal(await newTopic.isDisabled(), true)
    assert.equal(await row(test).isDisabled(), true)
    assert.equal(await back.isDisabled(), true)
  } finally {
    finishSend.resolve()
  }
  await panel.locator('button:enabled').filter({ hasText: '新话题' }).waitFor()

  const latestDocs = { ...docs, updated_at: '2026-12-06T10:27:00.000000002Z' }
  rows = [...unsorted.filter(topic => topic.id !== docs.id), latestDocs]
  const reloaded = page.waitForResponse(response => response.url() === `${origin}/api/v1/chat/sessions`)
  await refresh.click()
  await reloaded
  await list.getByRole('button').first().filter({ hasText: docs.title }).waitFor()
  await order([latestDocs, ...topics.filter(topic => topic.id !== docs.id)])
  assert.equal(await row(release).getAttribute('aria-current'), 'true')

  const remove = row(release).locator('..').getByRole('button', { name: '删除会话' })
  const dialog = page.getByRole('dialog', { name: '删除会话' })
  const confirm = dialog.getByRole('button', { name: '删除会话' })
  const beforeArchive = ['/api/v1/chat/sessions/release/messages']
  const readsBeforeDialog = [listReads, threadReads]
  await remove.click()
  await dialog.getByText(release.title, { exact: true }).waitFor()
  await dialog.getByText('会话将被归档并从列表移除，聊天记录不会被删除。').waitFor()
  await dialog.getByRole('button', { name: '取消' }).click()
  await remove.click()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await remove.click()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(writes, beforeArchive)
  assert.deepEqual([listReads, threadReads], readsBeforeDialog)
  await remove.click()
  await confirm.click()
  await dialog.getByRole('alert').getByText(/可重试/).waitFor()
  assert.equal(await panel.locator('li time').count(), topics.length)
  const patch = page.waitForRequest(r => r.method() === 'PATCH')
  await confirm.click()
  await patch
  assert.equal(await dialog.getByRole('button', { name: /处理中/ }).isDisabled(), true)
  assert.equal(await panel.locator('li time').count(), topics.length)
  finishArchive.resolve()
  await dialog.waitFor({ state: 'hidden' })
  await row(release).waitFor({ state: 'hidden' })
  await exactTrail('话题')
  await Promise.all([
    page.waitForResponse(response => response.url() === origin + '/api/v1/chat/sessions'),
    refresh.click(),
  ])
  await order([latestDocs, ...topics.filter(topic => ![docs.id, release.id].includes(topic.id))])

  rows = []
  await refresh.click()
  await list.waitFor({ state: 'hidden' })
  assert.equal(await panel.getByRole('button').count(), 2)
  await newTopic.click()
  await panel.waitFor({ state: 'hidden' })
  await exactTrail('新话题')
  await toggle.click()
  assert.equal(await newTopic.getAttribute('aria-current'), 'true')
  assert.equal(await list.count(), 0)
  const expectedWrites = [...beforeArchive, '/api/v1/chat/sessions/release/archive', '/api/v1/chat/sessions/release/archive']
  assert.deepEqual(writes, expectedWrites)

  // The global dock retains date groups; an entry archived after listing opens read-only.
  rows = [newest, feedback, { ...archived, id: 'already-archived', title: 'Already archived' }]
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${origin}/notifications`)
  const footer = page.getByRole('contentinfo')
  const dock = page.locator('.workbench-chat')
  await footer.getByRole('button', { name: '话题', exact: true }).click()
  const oldGroup = dock.getByRole('button', { name: /12月3日/ })
  await oldGroup.waitFor()
  assert.equal(await oldGroup.getAttribute('aria-expanded'), 'false')
  await oldGroup.click()
  assert.equal(await dock.getByText('Already archived').count(), 0)
  await dock.getByRole('button', { name: new RegExp(archived.title) }).locator('..').getByRole('button', { name: '删除会话' }).click()
  await dialog.getByText(archived.title, { exact: true }).waitFor()
  await dialog.getByRole('button', { name: '取消' }).click()
  await dock.getByRole('button', { name: new RegExp(archived.title) }).click()
  await dock.getByRole('button', { name: '返回话题列表' }).waitFor()
  assert.equal(await dock.getByRole('button', { name: '发送消息' }).isDisabled(), true)
  await footer.getByRole('button', { name: '新话题', exact: true }).click()
  await dock.getByRole('heading', { name: '新话题', exact: true }).waitFor()
  assert.deepEqual(writes, expectedWrites)
  assert.deepEqual(errors, [])
  console.log('Conversations workbench passed: flat updated-time order, busy guards, keyboard folding and drawer, breadcrumb return, cancel/close without requests, archive timeout/retry/refresh, empty list and dock regression.')
} finally {
  finishSend.resolve()
  finishArchive.resolve()
  await browser?.close()
  await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()))
}
