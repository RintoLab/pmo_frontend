// After pnpm build: node scripts/check-workbench-topbar.mjs
// Optional: CHROME_PATH and WORKBENCH_SCREENSHOTS. API data is mocked in the browser.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const screenshotDir = process.env.WORKBENCH_SCREENSHOTS
const rule = { id: 'demo', name: 'Publication alert', inputs: [{ source: 'pmo', type: 'document.published', source_id: null }], retired_inputs: [], events: ['document.published'], target_ids: ['hook'], enabled: false }
const failure = 'unavailable'
const validation = 'Choose another display name.'
const requirement = {
  id: 'example', title: 'Fixture requirement', description: 'Original requirement description.',
  parent_id: null, child_count: 0, priority: 3, status: 'backlog', status_sequence: 1,
  tracking: { kind: 'leaf', effective_minutes: 0, estimate: null, as_of: '2026-10-01T00:00:00Z', status_since: '2026-10-01T00:00:00Z' }, documents: [], archived_at: null,
  inserted_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z',
  workload: { task_count: 0, remaining_task_count: 0, unplanned_requirement_count: 1,
    estimate: { total: null, remaining: null, unestimated_tasks: 0, unestimated_tasks_remaining: 0 } },
}
const requirementFailure = 'Requirement update was rejected.'
const worksetTitle = 'Quarterly planning workspace with a very long title for a narrow screen'
const documentTitle = 'Review notes for week four and additional follow-up material'
const worksetDocument = { id: 'notes', workset_id: 'quarter', title: documentTitle, markdown: 'Example notes', version: 1, updated_at: '2026-11-30T12:00:00Z' }
const workset = { id: 'quarter', title: worksetTitle, status: 'open', description: 'Example workspace', documents: [worksetDocument] }
const prototype = { id: 'demo', workset_id: workset.id, title: 'SMS login prototype', ready: true, entry_path: 'index.html', file_count: 1, byte_size: 120 }
const previewUrl = 'https://preview.example.test/workbench-fixture/index.html'
let browser

try {
  if (screenshotDir) await mkdir(screenshotDir, { recursive: true })
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US', colorScheme: 'light' })
  page.setDefaultTimeout(8000)
  const errors = []
  const writes = []
  const requirementWrites = []
  let createdPrototype
  let listGate
  let precedingPrototypes = []
  let prototypeWrites = 0
  let previewGrants = 0
  let createdDocument
  page.on('pageerror', error => errors.push(error.message))
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.href === previewUrl) return route.fulfill({ contentType: 'text/html', body: '<h2>Mobile sign-in</h2><label>Phone number <input type="tel"></label> <button>Get code</button>' })
    if (url.origin !== origin) return route.abort()
    if (route.request().method() === 'POST' && /\/prototypes(?:\/[^/]+\/files)?$/.test(url.pathname)) prototypeWrites++
    const send = (json, status = 200) => route.fulfill({ json, status })
    switch (url.pathname) {
      case '/config.json': return send({ resourceLinkAllowedHosts: [] })
      case '/api/v1/notifications/inbound-webhooks': return send({ inbound_webhooks: [] })
      case '/api/v1/notifications/events': return send({ events: [{ source: 'pmo', type: 'document.published' }] })
      case '/api/v1/notifications/targets': return send({ targets: [{ id: 'hook', channel: 'webhook', name: 'Example webhook', ready: true }] })
      case '/api/v1/notifications/rules': return send({ rules: [rule] })
      case '/api/v1/notifications/rules/demo': {
        assert.equal(route.request().method(), 'PATCH')
        writes.push(route.request().postDataJSON())
        if (writes.length === 2) return send({ error: { code: failure } }, 422)
        rule.enabled = writes.at(-1).enabled
        return send(rule)
      }
      case '/api/v1/actors': return route.request().method() === 'POST'
        ? send({ error: 'validation_error', errors: { name: [validation] } }, 422)
        : send({ data: [] })
      case '/api/v1/requirements': return send({ data: url.searchParams.get('parent_id') === requirement.id ? [] : [requirement] })
      case '/api/v1/requirements/example':
      case '/api/v1/requirements/example/transitions': {
        const request = route.request()
        if (request.method() === 'GET') {
          if (url.searchParams.get('page') !== 'content') return send({ data: requirement })
          return send({ data: { id: requirement.id, content_source: 'legacy', next_cursor: null,
            fragments: [requirement.title, requirement.description].map((text, position) => ({
              position, role: position ? 'body' : 'title', start_byte: 0, end_byte: Buffer.byteLength(text), text,
            })) } })
        }
        requirementWrites.push({ method: request.method(), body: request.postDataJSON() })
        return send({ error: 'fixture_update_failed', message: requirementFailure }, request.method() === 'PATCH' ? 422 : 503)
      }
      case '/api/v1/worksets': return send({ data: [{ ...workset, document_count: 1, updated_at: worksetDocument.updated_at }] })
      case '/api/v1/worksets/quarter': return send({ data: workset })
      case '/api/v1/worksets/quarter/documents/notes': return send({ data: worksetDocument })
      case '/api/v1/worksets/quarter/documents/new-notes': return send({ data: createdDocument })
      case '/api/v1/worksets/quarter/documents': {
        assert.equal(route.request().method(), 'POST')
        createdDocument = { ...worksetDocument, ...route.request().postDataJSON(), id: 'new-notes' }
        workset.documents.push(createdDocument)
        return send({ data: createdDocument }, 201)
      }
      case '/api/v1/worksets/quarter/prototypes': {
        if (route.request().method() === 'GET') {
          if (listGate) await listGate
          return send({ data: [...precedingPrototypes, prototype, createdPrototype].filter(Boolean) })
        }
        assert.equal(route.request().method(), 'POST')
        const { title, entry_path } = route.request().postDataJSON()
        createdPrototype = { ...prototype, id: 'new-demo', title, entry_path }
        return send({ data: createdPrototype }, 201)
      }
      case '/api/v1/worksets/quarter/prototypes/demo/files': {
        const [file] = route.request().postDataJSON().files
        prototype.file_count++
        prototype.ready = file.path === prototype.entry_path
        return send({ data: prototype })
      }
      case '/api/v1/worksets/quarter/prototypes/demo/preview':
      case '/api/v1/worksets/quarter/prototypes/new-demo/preview':
        previewGrants++
        return send({ data: { url: previewUrl } })
      default: return url.pathname.startsWith('/api/v1/') ? send({ data: [] }) : route.continue()
    }
  })
  await page.goto(`${origin}/notifications`)
  const main = page.getByRole('main')
  const topbar = page.locator('header.workbench-topbar')
  const trail = topbar.getByRole('navigation', { name: 'Workbench path' })
  const current = trail.locator('[aria-current="page"]')
  const footer = page.getByRole('contentinfo')
  const launchSearch = footer.getByRole('button', { name: 'Global search', exact: true })
  const flash = footer.locator('[data-slot="flash"]')
  const clear = flash.getByRole('button', { name: 'Clear', exact: true })
  const home = page.locator('.workbench-activity').getByRole('link', { name: 'Requirements', exact: true })
  const brand = page.locator('.workbench-activity .workbench-topbar').filter({ has: page.getByRole('img', { name: 'Rinto PMO' }) })
  const ruleSwitch = page.getByRole('article', { name: rule.name }).getByRole('switch')
  const bounds = async locator => {
    const box = await locator.boundingBox()
    assert.ok(box, `Expected ${locator} to be visible`)
    return box
  }
  const shot = name => screenshotDir && page.screenshot({ path: join(screenshotDir, `${name}.png`), animations: 'disabled' })
  const pageFits = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width)
  const bodyLayout = () => Promise.all([main, main.getByRole('searchbox'), footer].map(bounds))
  const readFlash = async message => {
    await flash.getByRole('status').getByText(message, { exact: true }).waitFor()
    assert.equal(await page.getByText(message, { exact: true }).count(), 1)
  }
  const clearWithKeyboard = async key => {
    // The message is focusable for keyboard scrolling; Clear is next in the tab order.
    await flash.getByRole('status').focus()
    await page.keyboard.press('Tab')
    assert.equal(await clear.evaluate(el => el === document.activeElement), true)
    await page.keyboard.press(key)
    await flash.waitFor({ state: 'detached' })
    await page.keyboard.press('Tab')
    await launchSearch.and(page.locator(':focus')).waitFor()
  }

  await main.getByRole('heading', { name: 'Rules', exact: true }).waitFor()
  await trail.getByRole('link', { name: 'Notifications', exact: true }).waitFor()
  await current.getByText('Rules', { exact: true }).waitFor()
  assert.equal(await page.getByRole('navigation', { name: 'Workbench path' }).count(), 1)
  assert.equal(await footer.getByRole('navigation').count(), 0)
  for (const width of [1440, 641, 640, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const [left, right, firstItem, location] = await Promise.all([brand, topbar, home, trail].map(bounds))
    assert.equal(left.y + left.height, right.y + right.height, `${width}px: left and right dividers must align`)
    assert.ok(firstItem.y >= left.y + left.height, `${width}px: Requirements starts below the brand`)
    assert.equal(right.height, 44)
    assert.ok(location.x >= left.x + left.width)
    await pageFits()
  }

  const rail = page.locator('.workbench-activity')
  const checkRail = async (navName, labels) => {
    const nav = rail.getByRole('navigation', { name: navName, exact: true })
    await nav.getByRole('link', { name: labels[0], exact: true }).waitFor()
    assert.equal(await rail.getByRole('link').count(), labels.length)
    const links = nav.getByRole('link')
    assert.equal(await links.count(), labels.length, 'All activity links must be in the main navigation')
    for (const [index, label] of labels.entries()) {
      assert.equal(await links.nth(index).getAttribute('title'), label)
      const caption = links.nth(index).getByText(label, { exact: true })
      await caption.waitFor()
      const box = await bounds(caption)
      const item = await bounds(links.nth(index))
      assert.ok(box.x >= item.x && box.x + box.width <= item.x + item.width, label)
    }
    const notifications = links.nth(-2)
    const settings = links.last()
    assert.equal(await notifications.getAttribute('href'), '/notifications')
    assert.equal(await settings.getAttribute('href'), '/settings')
    const [topicsBox, notificationsBox, settingsBox] = await Promise.all([links.nth(-3), notifications, settings].map(bounds))
    const gap = settingsBox.y - (notificationsBox.y + notificationsBox.height)
    const previousGap = notificationsBox.y - (topicsBox.y + topicsBox.height)
    assert.ok(Math.abs(gap) <= 1 && Math.abs(gap - previousGap) <= 1, 'Settings must sit directly below Notifications')
    assert.equal(await footer.locator('a[href="/settings"]').count(), 0)
  }
  await checkRail('Main navigation', ['Requirements', 'Draft Books', 'Documents', 'Knowledge library', 'Planning', 'Topics', 'Notifications', 'Settings'])
  await page.setViewportSize({ width: 390, height: 844 })
  await footer.getByRole('button', { name: /^Switch language/ }).click()
  await page.getByRole('menuitemradio', { name: '简体中文', exact: true }).click()
  await checkRail('主导航', ['需求', '草稿本', '文档', '知识库', '排期', '话题', '通知', '设置'])
  await shot('rinto-121-390-navigation')
  await footer.getByRole('button', { name: /^切换语言/ }).click()
  await page.getByRole('menuitemradio', { name: 'English', exact: true }).click()
  await page.setViewportSize({ width: 1440, height: 900 })
  await home.waitFor()
  await shot('rinto-121-1440-navigation')

  const desktopLayout = await bodyLayout()
  await ruleSwitch.click()
  await readFlash('Saved.')
  await ruleSwitch.and(page.getByRole('switch', { checked: true })).waitFor()
  assert.deepEqual(await bodyLayout(), desktopLayout, 'Success must not reposition the page or footer')
  await shot('rinto-83-1440-notifications-success')
  await clearWithKeyboard('Enter')
  assert.equal(await ruleSwitch.getAttribute('aria-checked'), 'true', 'Clearing feedback must not undo the action')
  assert.equal(writes.length, 1)

  await page.setViewportSize({ width: 390, height: 844 })
  const mobileLayout = await bodyLayout()
  await ruleSwitch.click()
  await readFlash(failure)
  assert.equal(await ruleSwitch.getAttribute('aria-checked'), 'true', 'Rejected requests must not change the switch')
  assert.deepEqual(await bodyLayout(), mobileLayout, 'An error must not reposition the page or footer')
  assert.ok((await bounds(clear)).height >= 44)
  await pageFits()
  await shot('rinto-83-390-notifications-failure')
  await clearWithKeyboard('Space')
  await ruleSwitch.click()
  await readFlash('Saved.')
  await ruleSwitch.and(page.getByRole('switch', { checked: false })).waitFor()
  await clearWithKeyboard('Enter')
  assert.deepEqual(writes, [{ enabled: true }, { enabled: false }, { enabled: false }])

  await rail.getByRole('link', { name: 'Notifications', exact: true }).press('Tab')
  assert.ok(await rail.getByRole('link', { name: 'Settings', exact: true }).evaluate(el => el.matches(':focus-visible')))
  await page.keyboard.press('Enter')
  await page.waitForURL('**/settings/profile')
  await current.getByText('Profile', { exact: true }).waitFor()
  await main.getByRole('textbox', { name: 'Display name', exact: true }).fill('Fixture')
  await main.getByRole('button', { name: 'Save', exact: true }).click()
  await main.locator('label').getByText(validation, { exact: true }).waitFor()
  assert.equal(await flash.count(), 0, 'Field validation must remain with the field')
  await trail.getByRole('link', { name: 'Workspace', exact: true }).click()
  await page.waitForURL(`${origin}/`)
  await current.getByText('Requirements', { exact: true }).waitFor()

  await page.goto(`${origin}/worksets/quarter/documents/notes`)
  await current.getByText(documentTitle, { exact: true }).waitFor()
  await pageFits()
  const workspace = trail.getByRole('link', { name: 'Workspace', exact: true })
  assert.ok(await workspace.evaluate(el => el.scrollWidth <= el.clientWidth), 'Keep Workspace legible at 390px')
  if (screenshotDir) {
    const { y, height } = await bounds(topbar)
    await page.screenshot({ path: join(screenshotDir, 'rinto-83-390-long-breadcrumb.png'), clip: {
      x: 0, y, width: 390, height,
    }, animations: 'disabled' })
  }
  await page.setViewportSize({ width: 320, height: 780 })
  await pageFits()
  const parentWorkset = trail.getByRole('link', { name: worksetTitle, exact: true })
  await parentWorkset.press('Enter')
  await page.waitForURL('**/draft-books/quarter')
  await current.getByText('Overview', { exact: true }).waitFor()
  await trail.getByRole('link', { name: 'Draft Books', exact: true }).click()
  await page.waitForURL('**/worksets')
  await current.getByText('Draft Books', { exact: true }).waitFor()

  // RINTO-170: the same topbar control owns the desktop column and narrow drawer.
  await page.setViewportSize({ width: 1440, height: 900 })
  const toggle = topbar.getByRole('button', { name: /^(Show|Hide) context panel$/ })
  const menu = page.getByRole('complementary', { name: 'Context panel' })
  const reader = page.locator('main')
  const book = reader.getByRole('link', { name: worksetTitle, exact: true })
  const search = menu.getByRole('searchbox', { name: 'Keyword' })
  const listCrumb = trail.getByRole('link', { name: 'Draft Books', exact: true })
  const menuPosition = () => Promise.all([toggle, trail].map(bounds))
  assert.equal(await reader.getByRole('searchbox').count(), 0)
  await search.fill('Quarterly')
  await page.waitForURL('**/worksets?q=Quarterly')
  await book.waitFor()
  const [target, crumb] = await menuPosition()
  const openWidth = (await bounds(reader)).width
  assert.deepEqual([target.width, target.height], [44, 44])
  assert.ok(target.x + target.width <= crumb.x)
  assert.equal(await toggle.locator('svg').evaluate(svg => svg.getBoundingClientRect().width), 16)
  assert.ok(await toggle.locator('svg').evaluate(svg => svg.classList.contains('lucide-panel-left-close')))
  await shot('rinto-170-desktop-list')
  await toggle.press('Space')
  await menu.waitFor({ state: 'hidden' })
  assert.deepEqual(await menuPosition(), [target, crumb])
  assert.equal((await bounds(reader)).width, openWidth + 220)
  assert.equal(new URL(page.url()).search, '?q=Quarterly')
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  assert.ok(await toggle.locator('svg').evaluate(svg => svg.classList.contains('lucide-panel-left-open')))
  assert.ok(await toggle.evaluate(button => button.matches(':focus-visible')))
  await shot('rinto-170-desktop-folded')
  const globalSearch = page.getByRole('dialog', { name: 'Global search', exact: true })
  const globalInput = globalSearch.getByRole('combobox', { name: /Enter keywords/ })
  await page.keyboard.press('Control+k')
  await globalInput.and(page.locator(':focus')).waitFor()
  await globalInput.press('Escape')
  await toggle.and(page.locator(':focus')).waitFor()
  await menu.waitFor({ state: 'hidden' })
  assert.equal(new URL(page.url()).search, '?q=Quarterly')
  await book.click()
  await page.waitForURL('**/draft-books/quarter')
  await toggle.and(topbar.getByRole('button', { expanded: false })).waitFor()
  await toggle.press('Enter')
  const directory = menu.getByRole('navigation', { name: 'Draft book contents' })
  const notesLink = directory.getByRole('link', { name: documentTitle, exact: true })
  const prototypeLink = directory.getByRole('link', { name: prototype.title, exact: true })
  const selected = directory.locator('[aria-current="page"]')
  const expectSelection = async (link, title) => {
    await link.and(selected).waitFor()
    assert.equal(await selected.count(), 1)
    await current.getByText(title, { exact: true }).waitFor()
  }
  await expectSelection(directory.getByRole('link', { name: 'Overview' }), 'Overview')
  assert.equal(await menu.getByRole('searchbox').count(), 0)
  assert.equal(await directory.getByRole('link', { name: workset.title, exact: true }).count(), 0)
  await shot('rinto-170-desktop-draft-book')
  const directoryNode = await directory.elementHandle()
  await notesLink.click()
  await expectSelection(notesLink, documentTitle)
  await reader.getByRole('heading', { name: documentTitle }).waitFor()
  await shot('rinto-199-desktop-document')
  await toggle.press('Space')
  await menu.waitFor({ state: 'hidden' })
  assert.ok(page.url().endsWith('/documents/notes'))
  await toggle.press('Space')
  await expectSelection(notesLink, documentTitle)
  await prototypeLink.click()
  await expectSelection(prototypeLink, prototype.title)
  assert.ok(await directoryNode.evaluate(el => el.isConnected), 'Switching within the same book must not replace the directory')
  await reader.frameLocator('iframe').getByRole('heading', { name: 'Mobile sign-in' }).waitFor()
  const refresh = directory.getByRole('button', { name: 'Refresh preview: SMS login prototype' })
  await prototypeLink.focus()
  await page.keyboard.press('Tab')
  await refresh.and(page.locator(':focus')).waitFor()
  const hint = page.getByRole('tooltip')
  await hint.getByText(/Temporary changes may be lost/).waitFor()
  assert.equal(await hint.getAttribute('data-state'), 'open')
  assert.equal(await refresh.evaluate(el => getComputedStyle(el).outlineStyle), 'solid')
  const scroll = await menu.evaluate(el => el.scrollTop)
  await refresh.press('Space')
  await reader.frameLocator('iframe').getByRole('heading', { name: 'Mobile sign-in' }).waitFor()
  assert.equal(await menu.evaluate(el => el.scrollTop), scroll)
  await refresh.and(page.locator(':focus')).waitFor()
  // Use the live shell, not a standalone panel: all four edges must follow the workspace.
  const embedded = reader.locator('iframe')
  const originalFrame = await embedded.elementHandle()
  const checkEdges = async () => {
    const workspace = await bounds(reader)
    assert.deepEqual(await bounds(embedded), workspace)
    assert.equal(workspace.y, (await bounds(topbar)).height)
    assert.equal(workspace.y + workspace.height, (await bounds(footer)).y)
    assert.ok(await originalFrame.evaluate(el => el.isConnected))
  }
  await checkEdges()
  await shot('rinto-199-desktop-prototype')
  await toggle.click()
  await menu.waitFor({ state: 'hidden' })
  await checkEdges()
  await toggle.click()
  const actions = directory.getByRole('button', { name: 'Prototype actions' })
  const touchTarget = async locator => {
    const { width, height } = await bounds(locator)
    assert.ok(width >= 44 && height >= 44, `${locator} has a ${width}×${height} touch target`)
  }
  for (const [width, height] of [[1280, 800], [900, 672], [641, 480], [640, 560], [390, 780], [320, 510], [740, 344]]) {
    await page.setViewportSize({ width, height })
    const narrow = width <= 640
    await menu.waitFor({ state: narrow ? 'hidden' : 'visible' })
    await checkEdges()
    if (narrow) {
      await touchTarget(parentWorkset)
      const bookLink = await bounds(parentWorkset)
      assert.ok(bookLink.x >= 0 && bookLink.x + bookLink.width <= width, 'The book remains reachable from the path')
      await toggle.click()
      for (const control of [prototypeLink, refresh, actions]) await touchTarget(control)
    }
    await actions.press('Enter')
    const popup = page.getByRole('menu')
    await popup.waitFor()
    await popup.evaluate(el => Promise.allSettled(el.getAnimations().map(animation => animation.finished)))
    const box = await bounds(popup)
    assert.ok(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height)
    if (narrow) for (const item of await popup.getByRole('menuitem').all()) await touchTarget(item)
    await page.keyboard.press('Escape')
    await actions.and(page.locator(':focus')).waitFor()
    if (narrow) await toggle.click()
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await parentWorkset.click()
  await reader.getByRole('heading', { name: 'Overview', exact: true }).waitFor()
  await listCrumb.click()
  assert.equal(await search.inputValue(), 'Quarterly')

  await page.setViewportSize({ width: 390, height: 844 })
  await toggle.and(topbar.getByRole('button', { expanded: false })).waitFor()
  const foldedReader = await bounds(reader)
  const narrowPosition = await menuPosition()
  await shot('rinto-170-mobile-folded')
  await launchSearch.click()
  await globalInput.and(page.locator(':focus')).waitFor()
  await globalInput.press('Escape')
  await launchSearch.and(page.locator(':focus')).waitFor()
  await menu.waitFor({ state: 'hidden' })
  await toggle.press('Enter')
  await menu.waitFor()
  assert.deepEqual(await bounds(reader), foldedReader)
  assert.deepEqual(await menuPosition(), narrowPosition)
  assert.equal(await reader.getAttribute('inert'), '')
  await shot('rinto-170-mobile-drawer')
  await page.keyboard.press('Escape')
  await toggle.and(page.locator(':focus')).waitFor()
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await reader.getAttribute('inert'), null)
  await book.click()
  await page.waitForURL('**/draft-books/quarter')
  await reader.getByRole('heading', { name: 'Overview', exact: true }).waitFor()
  await toggle.and(topbar.getByRole('button', { expanded: false })).waitFor()
  await toggle.press('Space')
  await notesLink.press('Enter')
  await page.waitForURL('**/worksets/quarter/documents/notes')
  await menu.waitFor({ state: 'hidden' })
  await toggle.and(page.locator(':focus')).waitFor()
  await toggle.press('Enter')
  await expectSelection(notesLink, documentTitle)
  await shot('rinto-199-mobile-directory')
  const newDoc = directory.getByRole('button', { name: 'New draft book document' })
  const newPrototype = directory.getByRole('button', { name: 'New prototype' })
  for (const add of [newDoc, newPrototype]) {
    await add.press('Enter')
    await page.getByRole('dialog').waitFor()
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await add.and(page.locator(':focus')).waitFor()
  }
  await prototypeLink.press('Enter')
  await page.waitForURL('**/worksets/quarter/prototypes/demo')
  await menu.waitFor({ state: 'hidden' })
  await toggle.and(page.locator(':focus')).waitFor()
  await reader.frameLocator('iframe').getByRole('heading', { name: 'Mobile sign-in' }).waitFor()
  await shot('rinto-199-mobile-prototype')
  await toggle.press('Enter')
  await expectSelection(prototypeLink, prototype.title)
  await listCrumb.click()
  await menu.waitFor({ state: 'hidden' })
  await toggle.press('Enter')
  assert.equal(await search.inputValue(), 'Quarterly')
  await page.keyboard.press('Escape')
  await pageFits()

  await page.goto(`${origin}/worksets/quarter/prototypes/demo`)
  await reader.frameLocator('iframe').getByRole('heading', { name: 'Mobile sign-in' }).waitFor()
  await toggle.press('Enter')
  await expectSelection(prototypeLink, prototype.title)
  await pageFits()

  // Successful directory creation must focus new content, not the hidden mobile trigger.
  const createDialog = page.getByRole('dialog')
  await refresh.press('Enter')
  await menu.waitFor({ state: 'hidden' })
  await toggle.and(page.locator(':focus')).waitFor()
  await toggle.press('Enter')
  await actions.press('Enter')
  await page.getByRole('menuitem', { name: /Add files to .*SMS login prototype/ }).press('Enter')
  await createDialog.waitFor()
  await page.keyboard.press('Escape')
  await actions.and(page.locator(':focus')).waitFor()
  await actions.press('Enter')
  await page.getByRole('menuitem', { name: 'New prototype' }).press('Enter')
  await createDialog.getByLabel('Prototype title').fill('Second prototype')
  await createDialog.locator('input[type=file]').setInputFiles({ name: 'index.html', mimeType: 'text/html', buffer: Buffer.from('<h2>Mobile sign-in</h2>') })
  await createDialog.getByRole('button', { name: 'Save', exact: true }).press('Enter')
  await page.waitForURL('**/prototypes/new-demo')
  await menu.waitFor({ state: 'hidden' })
  await reader.getByRole('heading', { name: 'Second prototype', exact: true }).and(page.locator(':focus')).waitFor()
  await shot('rinto-199-mobile-created-prototype-focus')
  await toggle.press('Enter')
  await newDoc.press('Enter')
  await createDialog.getByLabel('Document title', { exact: true }).fill('Second document')
  await createDialog.getByRole('button', { name: 'Create', exact: true }).press('Enter')
  await page.waitForURL('**/documents/new-notes?edit=true')
  await menu.waitFor({ state: 'hidden' })
  await reader.getByRole('heading', { name: 'Second document', exact: true }).and(page.locator(':focus')).waitFor()
  await shot('rinto-199-mobile-created-document-focus')

  // Crossing into desktop mode must reveal even a row taller than the panel.
  const deepLink = `${origin}/worksets/quarter/prototypes/demo`
  const shortTitle = prototype.title
  prototype.title = 'A'.repeat(250)
  await page.goto(deepLink)
  await reader.frameLocator('iframe').getByRole('heading', { name: 'Mobile sign-in' }).waitFor()
  await page.setViewportSize({ width: 740, height: 344 })
  await menu.waitFor()
  const rowRefresh = directory.getByRole('button', { name: /^Refresh preview:/ })
  const panelBox = await bounds(menu)
  const buttonBox = await bounds(rowRefresh)
  assert.ok(buttonBox.y >= panelBox.y && buttonBox.y + buttonBox.height <= panelBox.y + panelBox.height)
  const initialScroll = await menu.evaluate(el => el.scrollTop)
  await rowRefresh.press('Enter')
  await reader.frameLocator('iframe').getByRole('heading', { name: 'Mobile sign-in' }).waitFor()
  assert.equal(await menu.evaluate(el => el.scrollTop), initialScroll)
  prototype.title = shortTitle

  // A delayed directory can replace the original upload trigger before Esc.
  await page.setViewportSize({ width: 641, height: 480 })
  let releaseList
  listGate = new Promise(resolve => { releaseList = resolve })
  await page.goto(deepLink)
  await newPrototype.press('Enter')
  await createDialog.waitFor()
  releaseList()
  listGate = null
  await reader.locator('iframe').waitFor()
  await page.keyboard.press('Escape')
  await actions.and(page.locator(':focus')).waitFor()
  // Crossing into drawer mode hides even a still-connected menu trigger.
  await actions.press('Enter')
  await page.getByRole('menuitem', { name: /Add files to .*SMS login prototype/ }).press('Enter')
  await createDialog.waitFor()
  const beforeCancel = previewGrants
  await page.setViewportSize({ width: 640, height: 560 })
  await page.keyboard.press('Escape')
  await toggle.and(page.locator(':focus')).waitFor()
  assert.equal(previewGrants, beforeCancel)

  // Use only real keys: locator actions could scroll an offscreen focus target
  // into view, hiding a broken handoff from the dialog to the menu.
  const tabTo = async locator => {
    await locator.waitFor()
    for (let i = 0; i < 50; i++) {
      if (await locator.evaluate(el => el === document.activeElement)) return
      await page.keyboard.press('Tab')
    }
    assert.fail(`Could not tab to ${locator}`)
  }
  const inside = (box, clip, margin = 0) => {
    assert.ok(box.x - margin >= clip.x && box.y - margin >= clip.y &&
      box.x + box.width + margin <= clip.x + clip.width && box.y + box.height + margin <= clip.y + clip.height,
      JSON.stringify({ box, clip, margin }))
  }
  const cancelAndCheckMenu = async name => {
    const viewport = { x: 0, y: 0, ...page.viewportSize() }
    const before = [previewGrants, prototypeWrites]
    await page.keyboard.press('Escape')
    await createDialog.waitFor({ state: 'hidden' })
    await actions.and(page.locator(':focus-visible')).waitFor()
    const ring = await actions.evaluate(el => {
      const style = getComputedStyle(el)
      return style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)
    })
    assert.ok(ring > 0)
    inside(await bounds(actions), await bounds(menu), ring)
    inside(await bounds(actions), viewport, ring)
    await shot(`${name}-focus`)
    await page.keyboard.press('Enter')
    const popup = page.getByRole('menu')
    await popup.getByRole('menuitem', { name: 'New prototype' }).and(page.locator(':focus')).waitFor()
    await popup.evaluate(el => Promise.allSettled(el.getAnimations().map(animation => animation.finished)))
    inside(await bounds(popup), viewport)
    await page.keyboard.press('ArrowDown')
    const active = popup.getByRole('menuitem', { name: /Add files to/ }).and(page.locator(':focus'))
    await active.waitFor()
    inside(await bounds(active), await bounds(popup))
    assert(await active.evaluate(el => {
      const rect = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
    }))
    await shot(`${name}-menu`)
    await page.keyboard.press('Escape')
    await actions.and(page.locator(':focus-visible')).waitFor()
    inside(await bounds(actions), await bounds(menu), ring)
    assert.deepEqual([previewGrants, prototypeWrites], before)
  }
  const originalDocuments = workset.documents
  workset.documents = [worksetDocument]
  precedingPrototypes = Array.from({ length: 25 }, (_, i) => ({ ...prototype, id: `draft-${i}`, title: `Draft ${i}` }))
  for (const [width, height] of [[641, 480], [390, 780], [740, 344]]) {
    await page.setViewportSize({ width, height })
    listGate = new Promise(resolve => { releaseList = resolve })
    await page.goto(deepLink)
    if (width <= 640) {
      await tabTo(toggle)
      await page.keyboard.press('Enter')
    }
    await tabTo(newPrototype)
    await page.keyboard.press('Enter')
    await createDialog.waitFor()
    releaseList()
    listGate = null
    await reader.locator('iframe').waitFor()
    await cancelAndCheckMenu(`rinto-293-replaced-${width}`)
  }
  precedingPrototypes = []
  workset.documents = Array.from({ length: 14 }, (_, i) => ({ ...worksetDocument, id: `note-${i}`, title: `Note ${i}` }))
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(deepLink)
  await reader.locator('iframe').waitFor()
  await tabTo(actions)
  await page.keyboard.press('Enter')
  await page.getByRole('menuitem', { name: 'New prototype' }).and(page.locator(':focus')).waitFor()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await createDialog.waitFor()
  await page.setViewportSize({ width: 740, height: 344 })
  await cancelAndCheckMenu('rinto-293-resized')
  workset.documents = originalDocuments

  // Navigating away with the dialog open must not focus a replacement
  // directory button on the previous page.
  await page.goto(`${origin}/worksets/quarter/documents/notes`)
  await tabTo(prototypeLink)
  await page.keyboard.press('Enter')
  await reader.locator('iframe').waitFor()
  await page.keyboard.press('Shift+Tab')
  await actions.and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitem', { name: 'New prototype' }).and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Enter')
  await createDialog.waitFor()
  await page.goBack()
  await createDialog.waitFor({ state: 'hidden' })
  await reader.getByRole('heading', { name: documentTitle }).waitFor()
  assert.equal(await actions.count(), 0)
  assert.equal(await newPrototype.and(page.locator(':focus')).count(), 0)
  assert.equal(await toggle.and(page.locator(':focus')).count(), 0)

  // Repair in place: while incomplete return to the button; when it goes
  // away, the very next Tab from the focused title must enter the preview.
  for (const [width, height] of [[1280, 800], [390, 780]]) {
    prototype.ready = false
    await page.setViewportSize({ width, height })
    await page.goto(deepLink)
    const repair = reader.getByRole('button', { name: 'Add files', exact: true })
    await repair.waitFor()
    const beforeRepair = previewGrants
    for (const name of ['extra.css', 'index.html']) {
      await repair.press('Enter')
      await createDialog.locator('input[type=file]').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from('fixture') })
      await createDialog.getByRole('button', { name: 'Save', exact: true }).press('Enter')
      await createDialog.waitFor({ state: 'hidden' })
      if (name !== 'index.html') {
        await repair.and(page.locator(':focus-visible')).waitFor()
        assert.equal(await repair.evaluate(el => getComputedStyle(el).outlineStyle), 'solid')
        assert.equal(previewGrants, beforeRepair)
      }
    }
    const phone = reader.frameLocator('iframe').getByRole('textbox', { name: 'Phone number' })
    await phone.waitFor()
    await reader.getByRole('heading', { name: prototype.title }).and(page.locator(':focus')).waitFor()
    await page.keyboard.press('Tab')
    assert(await phone.evaluate(el => document.activeElement === el))
    assert.equal(previewGrants, beforeRepair + 1)
  }

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${origin}/?q=Fixture&status=backlog`)
  const requirementRow = main.getByRole('link', { name: requirement.title, exact: true })
  await requirementRow.press('Enter')
  await page.waitForURL('**/requirements/example')
  const sections = menu.getByRole('navigation', { name: 'Requirement sections' })
  await sections.getByRole('button', { name: /^Sub-requirements/ }).click()
  await sections.getByRole('button', { name: /^Sub-requirements/ }).and(page.locator('[aria-current="page"]')).waitFor()
  assert.equal(new URL(page.url()).pathname, '/requirements/example')
  await page.setViewportSize({ width: 390, height: 844 })
  await toggle.and(topbar.getByRole('button', { expanded: false })).waitFor()
  await toggle.press('Enter')
  await menu.getByRole('button', { name: 'Manage requirement', exact: true }).press('Enter')
  await menu.waitFor({ state: 'hidden' })
  await main.getByRole('heading', { name: 'Manage requirement', exact: true }).and(page.locator(':focus')).waitFor()
  await trail.getByRole('button', { name: 'Requirements', exact: true }).click()
  await page.waitForURL('**/?q=Fixture&status=backlog')
  await requirementRow.and(page.locator(':focus')).waitFor()
  await page.setViewportSize({ width: 1280, height: 900 })
  assert.equal(await menu.getByRole('searchbox').inputValue(), 'Fixture')

  await page.goto(`${origin}/?requirement=example&view=requirements`)
  const card = page.getByRole('dialog')
  const modalFlash = card.locator('.workbench-flash-overlay')
  const modalStatus = modalFlash.getByRole('status')
  const modalClear = modalFlash.getByRole('button', { name: 'Clear', exact: true })
  const expectRequirementFlash = async (dialog = card) => {
    const alert = dialog.locator('.workbench-flash-overlay')
    await alert.getByRole('status').getByText(requirementFailure, { exact: true }).waitFor()
    assert.equal(await page.getByText(requirementFailure, { exact: true }).count(), 1)
    assert.equal(await dialog.locator('[data-slot="dialog-body"]').getByText(requirementFailure, { exact: true }).count(), 0)
    const box = await bounds(alert)
    assert.equal(box.y + box.height, 900, 'Modal feedback must appear in the workbench status row')
  }
  await card.getByRole('button', { name: 'Edit title', exact: true }).click()
  const input = card.getByRole('textbox', { name: 'Title', exact: true })
  await input.fill('Draft title')
  await input.press('Enter')
  await card.getByRole('alert').getByText(requirementFailure, { exact: true }).waitFor()
  await shot('rinto-83-1280-requirement-error')
  assert.equal(await input.inputValue(), 'Draft title', 'A rejected body update must preserve the draft')
  await card.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('dialog', { name: 'Discard unsaved content?' }).getByRole('button', { name: 'Confirm', exact: true }).click()
  await card.getByText(requirement.title, { exact: true }).waitFor()

  await card.getByRole('button', { name: /^Priority:/ }).click()
  await page.getByRole('menuitemradio', { name: 'P1 · High', exact: true }).click()
  await expectRequirementFlash()
  await modalStatus.focus()
  await page.keyboard.press('Tab')
  assert.ok(await modalClear.evaluate(el => el === document.activeElement), 'Clear must be reachable without leaving the dialog')
  await page.keyboard.press('Enter')
  await modalClear.waitFor({ state: 'detached' })
  await card.getByRole('button', { name: 'Change status: Backlog', exact: true }).press('Enter')
  await page.getByRole('menuitem', { name: 'In Design', exact: true }).click()
  const statusDialog = page.getByRole('dialog', { name: 'Change requirement status', exact: true })
  await statusDialog.getByRole('button', { name: 'Confirm', exact: true }).click()
  await statusDialog.getByRole('alert').waitFor()
  await statusDialog.locator('form').getByRole('button', { name: 'Close', exact: true }).click()
  await statusDialog.waitFor({ state: 'hidden' })
  await card.getByRole('button', { name: 'Actions', exact: true }).click()
  assert.equal(await page.getByRole('menuitem', { name: 'Archive requirement', exact: true }).isDisabled(), true)
  requirement.status = 'cancelled' // Mock a terminal requirement before testing archive failure.
  await page.goto(`${origin}/?requirement=example&view=requirements`)
  await card.getByRole('button', { name: 'Actions', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Archive requirement', exact: true }).click()
  const confirmation = page.getByRole('dialog', { name: 'Archive requirement', exact: true })
  await confirmation.getByRole('button', { name: 'Archive requirement', exact: true }).click()
  await confirmation.waitFor({ state: 'hidden' })
  await expectRequirementFlash()
  await modalClear.click()
  const commandId = requirementWrites[2].body.command_id
  assert.match(commandId, /^[0-9a-f-]{36}$/)
  assert.deepEqual(requirementWrites, [
    { method: 'PATCH', body: { title: 'Draft title', expected_legacy_body: { title: requirement.title, description: requirement.description } } },
    { method: 'PATCH', body: { priority: 2 } },
    { method: 'POST', body: { command_id: commandId, expected_sequence: 1, to_status: 'in_design' } },
    { method: 'DELETE', body: null },
  ])
  assert.deepEqual(errors, [])
  console.log('Workbench topbar and footer passed: 320–1440px; stable 44px toggle, cross-level folding, drawer width/Escape/focus, filtered breadcrumb returns, ancestor links, feedback and keyboard clearing, and requirement card failures.')
} finally {
  await browser?.close()
  await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()))
}
