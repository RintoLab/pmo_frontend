// Run from the repository root: node scripts/check-document-reader.mjs
// Renders the actual Documents route with isolated HTTP fixtures; no backend writes.
// Set DOCUMENT_READER_SCREENSHOTS to save the rendered comparison states.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-document-reader',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': resolve('src') } },
  server: { host: '127.0.0.1', port: 0 },
})
const date = '2026-12-03T10:00:00Z'
const actor = { id: 'reader', kind: 'human', source: 'human', name: 'Reader', enabled: true }
const stableBlock = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c11'
const blocks = [
  '# 身份模型',
  'Agent Token 用于标识发起请求的代理，并关联其所在工作区。每次调用应明确回答两个问题：谁在操作，以及允许做什么。',
  '调用有明确身份，但身份本身不授予额外能力。',
  '## 身份与工作区',
  '代理身份与工作区上下文绑定。\n\n文档通过这一关系描述资源访问的边界。',
  '## 能力范围',
  '下一节定义可执行的操作及其适用条件。',
  '## 管理契约',
  '只有被明确授予的能力才会生效。变更权限前，先检查代理身份和资源范围，再记录授权变更。',
  ...Array.from({ length: 18 }, (_, i) => `### 权限检查 ${i + 1}\n\n在相同的工作区准备一次读取请求，核对令牌身份、授予的能力以及目标资源。`),
].map((content, position) => ({ block_id: position === 20 ? stableBlock : `block-${position}`, content, position, actor_id: actor.id }))
const title = 'PMO MCP Agent Token：身份、能力范围与管理契约'
const revision = { id: 'r1', document_id: 'reader', title, parent_id: null, change_summary: null, inserted_at: date }
const doc = {
  id: 'reader', scope: 'requirement', scope_binding_id: 'binding', content_format: 'legacy', publish_mode: 'direct', requirement_id: 'requirement', kind: 'rfc', status: 'draft',
  archived_at: null, latest_revision: { ...revision, blocks },
}
const base = '/api/v1/documents/reader'
const annotation = (id, fields) => ({
  id, document_id: doc.id, actor_id: actor.id, revision_id: revision.id, block_id: null, block_text: null, selected_text: null,
  confirmed_at: null, confirmed_by_revision_id: null, replies: [], inserted_at: date, updated_at: date, ...fields,
})
const notes = [
  annotation('a1', { block_id: 'block-4', block_text: blocks[4].content,
    selected_text: '代理身份与工作区上下文绑定。', content: '建议补充跨工作区的示例。' }),
  annotation('a2', { confirmed_at: date, content: '操作范围与下节定义一致。' }),
]
const proposal = {
  id: 'p1', document_id: doc.id, operation: 'title', block_id: null,
  before: title, after: `${title}（修订）`, base_revision_id: revision.id, actor_id: actor.id,
  conflicting_proposal_ids: [], computed_at: date, captured_at: null, published_revision_id: null,
}
const screenshotDir = process.env.DOCUMENT_READER_SCREENSHOTS
const webOrigin = 'https://pmo.example.test:8443'
const referenceUris = []
let failResolution = false
let withoutWebUrl = false
let browser
try {
  await server.listen()
  if (screenshotDir) await mkdir(screenshotDir, { recursive: true })
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ viewport: { width: 1440, height: 770 }, deviceScaleFactor: 2,
    colorScheme: 'light', locale: 'en-US', reducedMotion: 'reduce' })
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  page.setDefaultTimeout(12_000)
  const writes = []
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    localStorage.setItem('pmo-locale', 'en-US')
    localStorage.setItem('pmo-theme', 'parchment')
  })
  await page.routeWebSocket('**/socket/**', () => {})
  let apiToken = 'sandbox-reader'
  let deletedBlock = false
  let detailReads = 0
  await page.route('**/config.json', route => route.fulfill({ json: { resourceLinkAllowedHosts: [], apiToken } }))
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const { pathname, searchParams } = new URL(request.url())
    const reply = (data, meta) => route.fulfill({ json: { data, meta } })
    const method = request.method()
    if (pathname === `/api/v1/references/target/block/${stableBlock}` && method === 'GET') {
      if (request.headers().authorization !== 'Bearer sandbox-reader') return route.fulfill({ status: 401, json: { error: 'unauthorized' } })
      if (deletedBlock) return route.fulfill({ status: 404, json: { error: 'not_found' } })
      return route.fulfill({ headers: { 'Cache-Control': 'no-store' }, json: { target_path: `/documents/reader?block=${stableBlock}` } })
    }
    if (pathname === '/api/v1/references/resolve' && method === 'POST') {
      const { uris } = request.postDataJSON()
      referenceUris.push(...uris)
      if (failResolution) return route.fulfill({ status: 503, json: { error: 'unavailable' } })
      return reply(uris.map(uri => {
        const [, type, id] = uri.match(/^rinto:\/\/([^/]+)\/(.+)$/)
        return { uri, type, id, state: 'ok', ...(!withoutWebUrl && { web_url: `${webOrigin}/r/${type}/${id}` }) }
      }))
    }
    if (method !== 'GET') {
      writes.push([method, pathname])
      if (method === 'PATCH' && pathname === base) {
        doc.kind = request.postDataJSON().kind
        return reply(doc)
      }
      if (pathname === `${base}/formalize`) {
        assert.deepEqual(request.postDataJSON(), {scope: 'requirement', scope_binding_id: 'binding', expected_requirement_id: 'requirement', base_revision_id: 'r1'})
        doc.status = 'formal'
        doc.publish_mode = 'manual'
        return reply(doc)
      }
      if (pathname === `${base}/file_breakdown`) {
        assert.equal(request.postDataJSON().expected_requirement_id, doc.requirement_id)
        doc.status = 'applied'
        doc.publish_mode = 'read_only'
        return reply([])
      }
      if (pathname === `${base}/proposals/p1/pin`) {
        proposal.captured_at = date
        return reply(proposal)
      }
      if (pathname === `${base}/annotations`) {
        const created = annotation('a3', request.postDataJSON())
        notes.push(created)
        return reply(created)
      }
      if (pathname === `${base}/annotations/a3/confirm`) {
        notes.find(note => note.id === 'a3').confirmed_at = date
        return reply(notes.find(note => note.id === 'a3'))
      }
      return route.fulfill({ status: 404, json: { error: 'unexpected_write' } })
    }
    if (pathname === '/api/v1/documents/library') return route.fulfill({ json: { data: [{ id: doc.id, latest_revision: revision, pin: false, scope: 'native', scope_binding_id: null, locked: doc.status === 'formal', category_id: null, publish_mode: doc.publish_mode, archived_at: null }], total: 1 } })
    if (pathname === '/api/v1/documents/label-candidates') return reply([])
    if (pathname === '/api/v1/actors/me') return reply(actor)
    const context = { document_id: doc.id, scope: doc.scope, scope_binding_id: doc.scope_binding_id, requirement_id: doc.requirement_id,
      status: doc.status, current_revision_id: revision.id, publish_mode: doc.publish_mode, content_format: doc.content_format }
    if (pathname === base) { detailReads++; return reply(doc) }
    if (pathname === `${base}/revisions`) return reply([revision])
    if (pathname === `${base}/revisions/r1`) return reply(doc.latest_revision)
    if (pathname === `${base}/content` && searchParams.get('working_copy') === 'true') {
      return reply({ ...context, working_copies: searchParams.get('actor_id') === 'me'
        ? [{ id: null, actor_id: actor.id, persisted: false, base_revision_id: revision.id, title, blocks, version: null, pending: [] }] : [] })
    }
    if (pathname === `${base}/proposals`) return reply(doc.status === 'formal' ? [proposal] : [], { ...context, proposal_count: doc.status === 'formal' ? 1 : 0, pending_count: 0 })
    if (pathname === `${base}/proposals/p1`) return reply(proposal)
    if (pathname === `${base}/annotations`) return reply(notes.filter(note =>
      !searchParams.has('confirmed') || (note.confirmed_at === null) === (searchParams.get('confirmed') === 'false')))
    if (pathname.startsWith(`${base}/annotations/`)) return reply(notes.find(note => note.id === pathname.split('/').at(-1)))
    if (pathname === '/api/v1/actors') return reply([actor])
    if (pathname === '/api/v1/backlinks') return reply({ total: 0, groups: [] })
    return reply([])
  })
  const screenshot = name => screenshotDir && page.screenshot({ path: join(screenshotDir, `${name}.png`), animations: 'disabled', scale: 'css' })
  const loadReader = () => page.goto(new URL('/documents/reader', server.resolvedUrls.local[0]).href)
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const bounds = async locator => {
    const box = await locator.boundingBox()
    assert.ok(box, `Expected visible ${locator}`)
    return box
  }
  const hasFocus = locator => locator.evaluate(element => element === document.activeElement)
  const waitForCount = (selector, count) => page.waitForFunction(({ selector, count }) => document.querySelectorAll(selector).length === count, { selector, count })
  await page.goto(new URL('/documents?q=Agent&locked=false', server.resolvedUrls.local[0]).href)
  await page.getByRole('link', { name: new RegExp(`^${title}`) }).press('Enter')
  await page.waitForURL('**/documents/reader')
  const documentsCrumb = page.getByRole('navigation', { name: 'Workbench path' }).getByRole('link', { name: 'Documents' })
  await documentsCrumb.click()
  await page.waitForURL('**/documents?q=Agent&locked=false')
  await loadReader()
  const nav = page.getByRole('navigation', { name: 'Document navigation' })
  const read = button('Read', nav)
  const changes = nav.getByRole('button', { name: /^Changes\b/ })
  const annotationEntry = nav.getByRole('button', { name: /^Annotations\b/ })
  const currentPage = nav.locator('[aria-current="page"]')
  const toc = page.getByRole('navigation', { name: 'Contents' })
  const info = page.getByRole('region', { name: 'Document info' })
  const body = page.getByRole('region', { name: 'Document content' })
  const rail = page.getByRole('complementary', { name: 'Annotations sidebar' })
  const footer = page.getByRole('contentinfo')
  const showInfo = button('Expand document info')
  const hideInfo = button('Collapse document info')
  const showNotes = count => button(`Show annotations (${count})`)
  const hideNotes = button('Hide annotations')
  const readSettings = button('Reading', footer)
  const markSelector = 'article mark[data-ann-mark]'
  await read.waitFor()
  assert.equal(await currentPage.textContent(), 'Read')
  assert.equal(await changes.count(), 0, 'draft readers must not offer proposal review')
  assert.equal(await annotationEntry.getAttribute('aria-controls'), await showNotes(2).getAttribute('aria-controls'))
  await annotationEntry.press('Enter')
  await rail.getByText(notes[0].content).waitFor()
  assert.equal(await annotationEntry.getAttribute('aria-expanded'), 'true')
  assert.equal(await currentPage.textContent(), 'Read')
  await page.waitForFunction(title => document.querySelector('.workbench-trail-current')?.title === title, title)
  assert.equal(await body.getByRole('heading', { name: title, exact: true }).count(), 1)
  assert.equal(await showInfo.getAttribute('aria-expanded'), 'false')
  assert.equal(await hideNotes.getAttribute('aria-expanded'), 'true')
  assert.ok((await bounds(toc)).x < (await bounds(body)).x)
  assert.ok((await bounds(rail)).x > (await bounds(body)).x)
  const originalTocY = (await bounds(toc)).y
  const originalWidth = (await bounds(body)).width
  await waitForCount(markSelector, 1)
  await rail.getByText('Show 1 confirmed', { exact: true }).click()
  await rail.getByText(notes[1].content).waitFor()
  await page.mouse.move(720, 30)
  await screenshot('documents-v8-implemented-info-closed-notes-open')

  await showInfo.press('Enter')
  assert.equal(await hasFocus(hideInfo), true)
  assert.ok((await bounds(toc)).y > originalTocY)
  assert.equal(await hideNotes.getAttribute('aria-expanded'), 'true')
  await hideNotes.press('Space')
  assert.equal(await hasFocus(showNotes(2)), true)
  await rail.waitFor({ state: 'hidden' })
  assert.ok((await bounds(body)).width > originalWidth + 200)
  assert.equal(await hideInfo.getAttribute('aria-expanded'), 'true')
  await info.getByText('Unconfirmed annotations', { exact: true }).waitFor()
  assert.equal(await button('Actions').count(), 0)
  await waitForCount(markSelector, 0)
  await showNotes(2).blur()
  await screenshot('documents-v8-implemented-info-open-notes-closed')

  await hideInfo.click()
  assert.equal((await bounds(toc)).y, originalTocY)
  assert.equal(await showNotes(2).getAttribute('aria-expanded'), 'false')
  await button('管理契约', toc).click()
  await page.waitForFunction(() => document.querySelector('nav[aria-label="Contents"] [aria-current="location"]')?.textContent.includes('管理契约'))
  assert.ok(await body.evaluate(element => element.scrollTop > 0))
  assert.equal(await currentPage.textContent(), 'Read')
  assert.match(await read.evaluate(element => getComputedStyle(element).boxShadow), /inset/)
  assert.equal(await toc.locator('[aria-current="location"]').evaluate(element => getComputedStyle(element).boxShadow), 'none')
  await button('Overview', toc).click()
  assert.equal(await body.evaluate(element => element.scrollTop), 0)
  assert.ok(await toc.evaluate(element => {
    const panel = element.closest('#workbench-context')
    return panel && panel.scrollHeight > panel.clientHeight
  }))

  for (const name of ['Topics', 'New topic', 'New topic options']) await button(name, footer).waitFor()
  await footer.getByRole('button', { name: /^Switch language/ }).waitFor()
  const theme = footer.getByRole('button', { name: /^Switch theme/ })
  assert.ok((await bounds(readSettings)).x > (await bounds(theme)).x)
  await readSettings.press('Enter')
  await page.getByRole('tab', { name: 'Body' }).click()
  const slider = page.getByRole('slider', { name: 'Font size' })
  const before = Number(await slider.inputValue())
  await slider.press('ArrowRight')
  assert.equal(Number(await slider.inputValue()), before + 0.5)
  assert.equal(await body.locator('article').evaluate(element => element.style.getPropertyValue('--doc-font-size')), `${before + 0.5}px`)
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Reading')

  await showNotes(2).click()
  await waitForCount(markSelector, 1)
  await rail.getByText(notes[1].content).waitFor() // Confirmed section state survives folding.
  await button('Annotate current revision', rail).click()
  await rail.getByPlaceholder('Write your feedback…').fill('Reader smoke-test note')
  await hideNotes.click()
  await showNotes(2).click()
  assert.equal(await rail.getByPlaceholder('Write your feedback…').inputValue(), 'Reader smoke-test note')
  await button('Submit', rail).click()
  await rail.getByText('Reader smoke-test note').waitFor()
  const created = rail.locator('#annotation-a3')
  await button('Confirm', created).click()
  await button('Confirm', created).waitFor({ state: 'hidden' })
  await created.getByText('Reader smoke-test note').waitFor()
  await hideNotes.click()
  await showNotes(3).waitFor()

  await showInfo.click()
  await button('Open 0 backlinks', info).click()
  await page.getByRole('dialog', { name: 'Backlinks' }).waitFor()
  await page.keyboard.press('Escape')
  const revisions = button('1 revisions', nav)
  await revisions.click()
  await page.getByRole('region', { name: 'Revision history' }).waitFor()
  assert.equal(await revisions.getAttribute('aria-current'), 'page')
  assert.equal(await toc.count(), 0)
  await read.click()
  await body.waitFor()

  const edit = button('Edit content', nav)
  await edit.press('Enter')
  await page.getByRole('textbox', { name: 'Document title' }).waitFor()
  assert.equal(await edit.getAttribute('aria-current'), 'page')
  assert.equal(await toc.count(), 0)
  await button('Cancel').click()
  await body.waitFor()
  await button('Edit document type', info).click()
  await page.getByRole('menuitemradio', { name: 'Spec' }).click()
  await button('Edit document type', info).getByText('Spec', { exact: true }).waitFor()

  await button('Draft', info).press('Enter')
  await page.getByRole('menuitem', { name: 'Adopt as formal' }).press('Enter')
  const confirmFormal = page.getByRole('dialog', { name: 'Adopt as a formal document?' })
  await confirmFormal.waitFor()
  assert.ok(!writes.some(([, path]) => path.endsWith('/formalize')))
  await button('Cancel', confirmFormal).click()
  await page.waitForFunction(() => document.activeElement?.textContent === 'Draft')
  await button('Draft', info).click()
  await page.getByRole('menuitem', { name: 'Adopt as formal' }).click()
  await button('Adopt', confirmFormal).click()
  await info.getByText('Formal', { exact: true }).waitFor()
  await button('File as tasks', info).click()
  const confirmFile = page.getByRole('dialog', { name: 'File this list as tasks?' })
  await confirmFile.waitFor()
  assert.ok(!writes.some(([, path]) => path.endsWith('/file_breakdown')))
  await button('File tasks', confirmFile).click()
  await page.waitForURL('**/planning')
  await readSettings.waitFor({ state: 'hidden' })

  await page.setViewportSize({ width: 390, height: 844 })
  doc.archived_at = date
  await loadReader()
  await button('Show context panel').click()
  await showInfo.click()
  await info.getByText('Archived', { exact: true }).waitFor()
  assert.equal(await button('Edit document type', info).count(), 0)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  assert.ok((await bounds(body)).height > 400)
  await hideInfo.click()
  await button('Hide context panel').click()
  await showNotes(3).click()
  await rail.waitFor()
  await readSettings.click()
  assert.ok((await bounds(page.getByRole('tablist', { name: 'Reading' }))).x >= 0)
  await page.keyboard.press('Escape')
  await hideNotes.click()
  await screenshot('documents-v8-implemented-mobile')

  doc.status = 'formal'
  doc.publish_mode = 'manual'
  doc.archived_at = null
  const formalList = '/documents?q=Agent&locked=true'
  await page.goto(new URL(formalList, server.resolvedUrls.local[0]).href)
  await page.getByRole('link', { name: new RegExp(`^${title}`) }).press('Enter')
  await page.waitForURL('**/documents/reader')
  const showContext = button('Show context panel')
  const hideContext = button('Hide context panel')
  await showContext.click()
  await button('管理契约', toc).press('Enter')
  await hideContext.waitFor({ state: 'hidden' })
  assert.equal(await hasFocus(showContext), true)
  assert.ok(await body.evaluate(element => element.scrollTop > 0))
  await showContext.press('Enter')
  assert.equal(await toc.locator('[aria-current="location"]').textContent(), '§管理契约')
  await screenshot('rinto-216-reader-390')
  await changes.press('Enter')
  await page.waitForURL('**/documents/reader/review')
  const review = page.getByRole('region', { name: 'Review and publish' })
  await review.getByRole('heading', { name: 'Review and publish' }).waitFor()
  await showContext.waitFor()
  assert.equal(await toc.count(), 0)
  assert.equal(await hasFocus(showContext), true)
  await showContext.press('Enter')
  assert.equal(await changes.getAttribute('aria-current'), 'page')
  assert.equal(await annotationEntry.getAttribute('aria-expanded'), 'false')
  const drawer = page.locator('#workbench-context')
  const reviewToolbar = await bounds(page.locator('main button').filter({ hasText: 'Preview result' }))
  const drawerBox = await bounds(drawer)
  assert.equal(await drawer.evaluate((element, point) => element.contains(document.elementFromPoint(point.x, point.y)), {
    x: drawerBox.x + drawerBox.width - 8,
    y: reviewToolbar.y + reviewToolbar.height / 2,
  }), true, 'the sticky publish toolbar must stay behind the open drawer')
  await screenshot('rinto-216-review-390')
  await annotationEntry.press('Enter')
  await rail.waitFor()
  await review.getByRole('checkbox').check()
  assert.equal(await button('Preview result', review).isEnabled(), true)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await showContext.press('Enter')
  assert.equal(await annotationEntry.getAttribute('aria-expanded'), 'true')
  assert.equal(await changes.getAttribute('aria-current'), 'page')
  await read.press('Enter')
  await body.waitFor()
  await documentsCrumb.click()
  await page.waitForURL(`**${formalList}`)

  await page.setViewportSize({ width: 1440, height: 770 })
  await page.goto(new URL('/documents/reader?revision=r1', server.resolvedUrls.local[0]).href)
  await page.getByRole('region', { name: 'Revision history' }).waitFor()
  assert.equal(await revisions.getAttribute('aria-current'), 'page')
  assert.equal(await toc.count(), 0)
  await read.click()
  await page.waitForURL('**/documents/reader')
  await body.waitFor()
  await button('管理契约', toc).click()
  await page.waitForFunction(() => document.querySelector('nav[aria-label="Contents"] [aria-current="location"]')?.textContent.includes('管理契约'))
  await annotationEntry.click()
  await rail.waitFor()
  await page.mouse.move(720, 30)
  await screenshot('rinto-216-reader-1440')

  await page.goto(new URL('/documents/reader/review?proposal=p1', server.resolvedUrls.local[0]).href)
  await review.locator('details[open]').waitFor()
  assert.equal(await changes.getAttribute('aria-current'), 'page')
  assert.equal(await toc.count(), 0)
  await review.getByRole('checkbox').check()
  await changes.click()
  assert.match(page.url(), /\/review\?proposal=p1$/)
  assert.equal(await review.getByRole('checkbox').isChecked(), true)
  await page.mouse.move(720, 30)
  await screenshot('rinto-216-review-1440')
  assert.deepEqual(writes, [
    ['POST', `${base}/annotations`], ['POST', `${base}/annotations/a3/confirm`],
    ['PATCH', base], ['POST', `${base}/formalize`], ['POST', `${base}/file_breakdown`],
  ])
  const go = (location) => page.goto(new URL(location, server.resolvedUrls.local[0]).href)
  const menuItem = name => page.getByRole('menuitem', { name, exact: true })
  const verifyCopy = async (trigger, type, id) => {
    for (const [label, value] of [
      ['Copy web link', `${webOrigin}/r/${type}/${id}`],
      ['Copy internal reference', `rinto://${type}/${id}`],
    ]) {
      await trigger.press('Enter')
      await menuItem(label).click()
      await page.waitForFunction(async (expected) => (await navigator.clipboard.readText()) === expected, value)
      assert.equal(referenceUris.at(-1), `rinto://${type}/${id}`)
      await page.getByRole('menu').waitFor({ state: 'hidden' })
    }
  }

  await page.setViewportSize({ width: 1440, height: 770 })
  // Enter from a separate site's ordinary anchor, not an in-app Link or a pre-authorized GET.
  const entry = new URL(`/r/block/${stableBlock}`, server.resolvedUrls.local[0]).href
  const source = 'https://external.example.test/issue'
  await page.route(source, route => route.fulfill({ contentType: 'text/html', body: `<a href="${entry}">Open block</a>` }))
  const clickExternal = async () => {
    await page.goto(source)
    const [navigation] = await Promise.all([page.waitForRequest(req => req.url() === entry && req.isNavigationRequest()), page.getByText('Open block').click()])
    assert.equal(await navigation.headerValue('authorization'), null)
  }
  await clickExternal()
  await page.waitForURL(`**/documents/reader?block=${stableBlock}`)
  const linkedBlock = body.locator(`[data-block-id="${stableBlock}"][aria-current="location"]`)
  await linkedBlock.waitFor()
  await page.waitForFunction(id => document.activeElement?.getAttribute('data-block-id') === id, stableBlock)
  const bodyBox = await bounds(body)
  const blockBox = await bounds(linkedBlock)
  assert.ok(blockBox.y >= bodyBox.y && blockBox.y + blockBox.height <= bodyBox.y + bodyBox.height)
  assert.deepEqual(referenceUris, [], 'Copy resolution must be lazy')
  const blockCopy = button('Copy block links', linkedBlock)
  await blockCopy.press('Enter')
  await menuItem('Copy web link').waitFor()
  await screenshot('rinto-127-block-copy-desktop')
  await page.keyboard.press('Escape')
  await page.getByRole('menu').waitFor({ state: 'hidden' })
  assert.equal(await hasFocus(blockCopy), true)
  await verifyCopy(blockCopy, 'block', stableBlock)
  await verifyCopy(button('Copy document links'), 'document', 'reader')

  await page.goBack()
  assert.equal(page.url(), source, 'Back must skip the /r/ entry')
  const readsBeforeFailure = detailReads
  for (const [token, deleted, expected] of [['', false, /token|auth/i], ['invalid', false, /token|auth/i], ['sandbox-reader', true, /not found/i]]) {
    apiToken = token
    deletedBlock = deleted
    await clickExternal()
    const error = page.getByRole('alert')
    await error.waitFor()
    assert.match(await error.innerText(), expected)
    assert.equal(page.url(), entry)
    assert.equal(await body.count(), 0)
    assert.equal(detailReads, readsBeforeFailure)
  }
  apiToken = 'sandbox-reader'
  deletedBlock = false
  for (const invalid of ['/r/', '/r/block/', '/r/block/invalid', `/r/block/${stableBlock}?revision=other`]) {
    await go(invalid)
    await page.getByRole('alert').waitFor()
    assert.equal(page.url(), new URL(invalid, entry).href)
    assert.equal(detailReads, readsBeforeFailure)
  }

  // Confirmed, document-level annotation: no anchor is required to reveal the specific card.
  await page.setViewportSize({ width: 390, height: 844 })
  await go('/documents/reader?annotation=a2')
  const linkedCard = rail.locator('#annotation-a2[aria-current="location"]')
  await linkedCard.getByText(notes[1].content).waitFor()
  await page.waitForFunction(() => document.activeElement?.id === 'annotation-a2')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await screenshot('rinto-127-confirmed-annotation-mobile')
  await verifyCopy(button('Copy annotation links', linkedCard), 'annotation', 'a2')

  await go('/documents/reader?annotation=not-in-document')
  await page.getByRole('alert').getByText('The linked annotation could not be opened in this document.').waitFor()
  assert.equal(await rail.locator('[aria-current="location"]').count(), 0)
  await go('/documents/reader?block=deleted')
  await page.getByRole('alert').getByText('The linked block could not be found in this document.').waitFor()

  await go('/documents/reader/proposals/p1')
  await page.locator('ins').getByText('（修订）', { exact: true }).waitFor()
  const proposalCopy = button('Copy proposal links')
  failResolution = true
  await proposalCopy.press('Enter')
  await page.getByText('Could not load links. Reopen the menu to retry.').waitFor()
  assert.equal(await menuItem('Copy web link').isDisabled(), true)
  await page.keyboard.press('Escape')
  await page.getByRole('menu').waitFor({ state: 'hidden' })
  failResolution = false
  withoutWebUrl = true
  await proposalCopy.press('Enter')
  await page.getByText('No web link available').waitFor()
  assert.equal(await menuItem('Copy web link').isDisabled(), true)
  await menuItem('Copy internal reference').press('Enter')
  await page.waitForFunction(async () => (await navigator.clipboard.readText()) === 'rinto://proposal/p1')
  await page.getByRole('menu').waitFor({ state: 'hidden' })
  withoutWebUrl = false
  await verifyCopy(proposalCopy, 'proposal', 'p1')

  // Compare an actual knowledge detail route with the formal document. Both must
  // resolve the default label, navigate to the block (not just its document), and focus it.
  const uri = `rinto://block/${stableBlock}`
  const expectedRoute = `/documents/reader?block=${stableBlock}`
  const targetTitle = '权限检查 12'
  const rawSource = `${webOrigin}/r/block/${stableBlock}`
  const evidence = `<${uri}> and [${uri}](${uri}) and [Named evidence](${uri})`
  const current = { id: 'confirmed', state: 'current', proposed_at: date, confirmed_at: date,
    statement: '`<rinto://block/code-example>`', evidence, proposed_via: { channel: 'mcp', source: rawSource } }
  await page.route('**/knowledge-library?**', route => route.fulfill({ json: {
    tab: 'fact', detail: { id: 'reference', subject: 'Reference fixture', current_revision_id: current.id,
      archived_at: null, current, pending: [], history: [] }, labels: [], changes: [],
  } }))
  await page.route('**/facts/reference/revisions/confirmed/approval', route => route.fulfill({ json: {
    ...current, fact_id: 'reference', subject: 'Reference fixture', revision_id: current.id,
    current_revision_id: current.id, pending_revision_id: null, base_revision_id: null, archived_at: null,
    proposed_by: null, reviewed_by: null, reviewed_at: date, applies_to: null,
    classification: 'current_confirmed', reviewable: false, snapshot_backfilled: false,
  } }))
  await page.route('**/references/resolve', route => {
    assert.deepEqual(route.request().postDataJSON().uris, [uri])
    return route.fulfill({ json: { data: [{ uri, type: 'block', state: 'ok', title: targetTitle,
      document_id: doc.id, document_title: title, archived: false }] } })
  })
  blocks[1].content = evidence
  notes[0].content = `[Annotation evidence](${uri})`
  notes[0].replies = [{ id: 'reply', annotation_id: notes[0].id, actor_id: actor.id,
    content: `[Reply evidence](${uri})`, position: 0, inserted_at: date, updated_at: date }]
  await page.setViewportSize({ width: 1440, height: 770 })
  for (const fromFact of [true, false]) {
    await go(fromFact ? '/facts?fact=reference' : '/documents/reader')
    const region = fromFact ? page.getByRole('main') : body
    const links = region.getByRole('link', { name: targetTitle, exact: true })
    await links.nth(1).waitFor()
    assert.deepEqual(await links.allTextContents(), [targetTitle, targetTitle])
    assert.equal(await region.getByRole('link', { name: 'Named evidence' }).getAttribute('href'), expectedRoute)
    if (fromFact) {
      await region.getByText('Revision source and review history', { exact: true }).click()
      assert.equal(await region.getByRole('link', { name: rawSource, exact: true }).getAttribute('href'), rawSource)
      assert.equal(await region.locator('code').filter({ hasText: '<rinto://block/code-example>' }).count(), 1)
    } else {
      await showNotes(3).click()
      for (const name of ['Annotation evidence', 'Reply evidence']) {
        assert.equal(await rail.getByRole('link', { name }).getAttribute('href'), expectedRoute)
      }
    }
    await links.first().click()
    await page.waitForURL(`**${expectedRoute}`)
    await linkedBlock.waitFor()
    await page.waitForFunction(id => document.activeElement?.getAttribute('data-block-id') === id, stableBlock)
  }
  assert.deepEqual(errors, [])
  console.log('Document reader passed: reader regressions, exact block and annotation destinations, missing-target feedback, and document/block/annotation/proposal link copies.')
} finally {
  await browser?.close()
  await server.close()
}
