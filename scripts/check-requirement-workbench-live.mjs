// Called by scripts/fixtures/requirement_workbench_live_test.exs with an isolated Phoenix test DB.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

async function assertSameLine(locators) {
  const boxes = await Promise.all(locators.map(locator => locator.boundingBox()))
  assert.ok(boxes.every(Boolean) && Math.max(...boxes.map(b => b.y)) < Math.min(...boxes.map(b => b.y + b.height)), 'fields must share one line')
}

const [port, parent, branch, leaf, archived, report, known, scenariosJson] = process.argv.slice(2)
assert.match(port, /^\d{1,5}$/)
const target = `http://127.0.0.1:${port}`
const server = await createServer({ mode: 'test', cacheDir: 'node_modules/.vite-req-workbench-live',
  server: { host: '127.0.0.1', hmr: false, watch: null, proxy: { '/api': { target, changeOrigin: true } } } })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const base = server.resolvedUrls.local[0]
  const dir = process.env.REQUIREMENT_WORKBENCH_SCREENSHOTS
  if (dir) await mkdir(dir, { recursive: true })
  async function scenario(name, width, height) {
    const page = await browser.newPage({ viewport: { width, height }, locale: 'en-US', reducedMotion: 'reduce' })
    page.setDefaultTimeout(9000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.routeWebSocket('**/socket/**', () => {})
    await page.route('**/config.json', route => route.fulfill({ json: { apiToken: 'test-actor-token', resourceLinkAllowedHosts: [] } }))
    const shot = (view) => dir && page.screenshot({ path: join(dir, `rinto-195-${name}-${view}.png`) })
    const rail = page.locator('#workbench-context')
    const search = rail.getByRole('searchbox', { name: 'Search requirements by name' })
    const link = (id) => page.locator(`[data-requirement-link="${id}"]`)
    const scroll = page.locator('[data-requirement-list-scroll]')
    const filterToggle = page.getByRole('button', { name: /^(Show|Hide) context panel$/ })
    if (name === 'desktop') {
      await page.goto(base + '?status=failed&q=Workbook&priority=3')
      await page.getByText(/old filter.*failed.*no longer valid/).waitFor()
      assert.equal(new URL(page.url()).search, '?q=Workbook&priority=3')
      await page.goto(base + 'requirements/' + leaf + '?status=failed')
      await page.getByRole('article').getByRole('heading', { name: 'Requirement body', level: 1, exact: true }).waitFor()
      assert.equal(new URL(page.url()).search, '?status=failed')
    }
    await page.goto(base)
    if (name === 'mobile') {
      assert.equal(await filterToggle.getAttribute('aria-expanded'), 'false')
      await filterToggle.click()
    }
    await search.fill('Workbook').catch(async error => { throw new Error(`${page.url()}\n${await page.locator('body').innerText()}\n${errors.join('\n')}`, { cause: error }) })
    await page.waitForURL((url) => url.searchParams.get('q') === 'Workbook')
    await rail.getByRole('button', { name: 'Filter by status', exact: true }).click()
    await page.getByRole('menuitemradio', { name: 'Backlog', exact: true }).click()
    await page.waitForURL((url) => url.searchParams.get('status') === 'backlog' && url.searchParams.get('q') === 'Workbook').catch(async error => {
      await shot('filter-debug')
      throw new Error(`${page.url()} / ${await search.inputValue()} / ${await rail.getByRole('button', { name: 'Filter by status', exact: true }).textContent()}`, { cause: error })
    })
    await rail.getByRole('button', { name: 'Filter by status', exact: true }).and(page.locator('[aria-expanded="false"]:focus')).waitFor()
    const priority = rail.getByRole('button', { name: 'Priority', exact: true })
    await priority.click()
    await page.getByRole('menuitemradio', { name: 'P0', exact: true }).click()
    await priority.and(page.locator('[aria-expanded="false"]:focus')).waitFor()
    if (name === 'mobile') await filterToggle.click()
    await page.getByText('No matching requirements', { exact: true }).waitFor()
    if (name === 'mobile') await filterToggle.click()
    await priority.click()
    await page.getByRole('menuitemradio', { name: 'P2', exact: true }).click()
    await priority.and(page.locator('[aria-expanded="false"]:focus')).waitFor()
    await rail.getByRole('button', { name: 'Sort requirements', exact: true }).click()
    await page.getByRole('menuitemradio', { name: 'Created: newest first', exact: true }).click()
    if (name === 'mobile') await filterToggle.click()
    const url = new URL(page.url())
    assert.equal(url.searchParams.get('q'), 'Workbook')
    assert.equal(url.searchParams.get('status'), 'backlog')
    const expandParent = page.getByRole('button', { name: 'Expand Workbook parent', exact: true })
    const expandBranch = page.getByRole('button', { name: 'Expand Workbook branch', exact: true })
    await expandParent.press('Enter')
    await expandBranch.press('Enter')
    await link(leaf).scrollIntoViewIfNeeded()
    const start = await scroll.evaluate(node => node.scrollTop)
    assert.ok(start > 0)
    assert.equal(await link(leaf).count(), 1)
    await shot('tree')
    await link(leaf).press('Enter')
    await page.waitForURL(`**/requirements/${leaf}`)
    const article = page.getByRole('article')
    await article.getByRole('heading', { name: 'Requirement body', level: 1, exact: true }).waitFor()
    assert.equal(await article.getByText('First committed body.', { exact: true }).count(), 0, 'opening a requirement does not choose the first associated document')
    if (name === 'mobile') await filterToggle.click()
    await rail.getByRole('button', { name: /Alpha plan/ }).click()
    await article.getByRole('heading', { name: 'Alpha plan', level: 1 }).waitFor()
    assert.equal(await article.getByRole('button', { name: 'Back to requirements' }).count(), 0)
    assert.equal(await article.locator(':scope > header').count(), 0, 'no toolbar or empty strip above the document')
    await article.getByText('First committed body.', { exact: true }).waitFor()
    const trail = page.getByRole('navigation', { name: 'Workbench path' })
    await trail.getByText('Workbook delivery leaf', { exact: true }).waitFor()
    if (name === 'mobile') await filterToggle.click()
    await rail.getByRole('button', { name: /Beta spec/ }).click()
    await article.getByRole('heading', { name: 'Beta spec', level: 1 }).and(page.locator(':focus')).waitFor()
    await article.getByText('Second committed body.', { exact: true }).waitFor()
    assert.equal(await article.getByText('First committed body.', { exact: true }).count(), 0)
    assert.equal(new URL(page.url()).pathname, `/requirements/${leaf}`)
    assert.equal(await page.getByRole('dialog').count(), 0)
    await shot('detail')
    if (name === 'mobile') await filterToggle.click()
    const referenced = rail.getByRole('button', { name: /Shared policy/ })
    assert.equal(await referenced.count(), 1)
    assert.equal(await rail.getByRole('button', { name: /Indirect policy/ }).count(), 0)
    await referenced.click()
    await article.getByRole('heading', { name: 'Shared policy', level: 1 }).and(page.locator(':focus')).waitFor()
    await article.getByText('Policy body.', { exact: true }).waitFor()
    assert.equal(new URL(page.url()).pathname, `/requirements/${leaf}`)
    await trail.getByText('Workbook delivery leaf', { exact: true }).waitFor()
    await shot('referenced-document')
    if (name === 'mobile') await filterToggle.click()
    await rail.getByRole('button', { name: 'Status log', exact: true }).click()
    await article.getByText('#1', { exact: true }).waitFor()
    await trail.getByRole('button', { name: 'Workbook branch', exact: true }).click()
    await article.getByRole('heading', { name: 'Sub-requirements', level: 1 }).waitFor()
    await article.getByRole('link', { name: /Workbook delivery leaf/ }).waitFor()
    await trail.getByRole('button', { name: 'Requirements', exact: true }).click()
    await page.waitForURL(url.href)
    assert.ok(await link(leaf).evaluate(node => node === document.activeElement))
    assert.equal(await scroll.evaluate(node => node.scrollTop), start)
    await page.getByRole('button', { name: 'Collapse Workbook branch', exact: true }).waitFor()
    await page.getByRole('button', { name: 'Collapse Workbook parent', exact: true }).waitFor()
    if (name === 'mobile') await filterToggle.click()
    assert.equal(await search.inputValue(), 'Workbook')
    assert.equal(await priority.innerText(), 'P2')
    if (name === 'mobile') await filterToggle.click()
    await link(leaf).press('Enter')
    await page.waitForURL(`**/requirements/${leaf}`)
    await page.goBack()
    await page.waitForURL(url.href)
    assert.ok(await link(leaf).evaluate(node => node === document.activeElement))
    assert.equal(await scroll.evaluate(node => node.scrollTop), start)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.deepEqual(errors, [])
    console.log(`PASS ${name}: filter, two levels, independent by-ID route, explicit return and browser Back restore ${start}px and original link focus.`)
    await page.close()
  }
  async function menuEvidence(width, height) {
    const page = await browser.newPage({ viewport: { width, height }, locale: 'zh-CN', reducedMotion: 'reduce' })
    page.setDefaultTimeout(10000)
    await page.routeWebSocket('**/socket/**', () => {})
    await page.route('**/config.json', route => route.fulfill({ json: { apiToken: 'test-actor-token', resourceLinkAllowedHosts: [] } }))
    const rail = page.locator('#workbench-context')
    const nav = rail.getByRole('navigation', { name: '需求目录' })
    const open = async () => { if (width === 390) await page.getByRole('button', { name: '显示上下文面板' }).click() }
    const shot = state => dir && page.screenshot({ path: join(dir, `rinto-195-menu-${width}-${state}.png`) })
    async function checkHeadingColumn(names) {
      // Measure glyph runs, not row boxes: extra button borders or padding can move only the text.
      const measure = locator => locator.evaluate(el => {
        const range = document.createRange()
        range.selectNodeContents(el)
        const style = getComputedStyle(el)
        return { x: range.getBoundingClientRect().x, size: parseFloat(style.fontSize), weight: Number(style.fontWeight) }
      })
      const title = await measure(rail.getByRole('heading', { level: 1 }))
      for (const name of names) {
        const label = await measure(rail.getByText(name, { exact: true }))
        assert.ok(Math.abs(title.x - label.x) < 1, `${name}: text starts at ${label.x}, expected ${title.x}`)
        assert.ok(label.weight >= 700 && label.size >= 14 && label.size < title.size, `${name}: section emphasis`)
      }
    }
    const sections = ['基础信息', '本需求文档', '子需求', '关联 Multica 议题', '文档中引用', '状态记录']
    const refsUrl = id => `/api/v1/requirements/${id}/document-references`
    const visit = async (id, status) => {
      const response = page.waitForResponse(r => new URL(r.url()).pathname === refsUrl(id) && r.status() === status)
      await page.goto(new URL(`requirements/${id}`, base).href)
      await response
      await open()
    }
    await visit(leaf, 200)
    const longTitle = '季度交付核验：跨项目数据导出的验收条件与兼容性说明'
    const longRow = nav.getByRole('button', { name: new RegExp(longTitle) })
    await longRow.press('Enter')
    await page.getByRole('article').getByRole('heading', { name: longTitle }).and(page.locator(':focus')).waitFor()
    await open()
    assert.equal(await longRow.getAttribute('aria-current'), 'page')
    assert.ok(await longRow.evaluate(el => getComputedStyle(el).boxShadow.includes('inset')), 'selected row has a visible left indicator')
    const menuTitle = rail.getByRole('heading', { level: 1 })
    assert.ok(await menuTitle.evaluate(el => getComputedStyle(el).fontSize === '16px' && getComputedStyle(el).fontFamily === getComputedStyle(document.body).fontFamily))
    assert.equal(await rail.getByText('管理需求', { exact: true }).count(), 0)
    assert.equal(await rail.getByRole('heading', { level: 3 }).count(), 0)
    assert.deepEqual(await rail.getByRole('heading', { level: 2 }).allTextContents(), ['基础信息', '本需求文档 3', '子需求', '关联 Multica 议题 1', '文档中引用 1', '状态记录'])
    assert.equal(await nav.getByRole('link').getAttribute('target'), '_blank')
    assert.equal(await nav.getByRole('button', { name: '管理需求' }).count(), 0)
    for (const row of [...await nav.locator('a,button').all(), rail.getByRole('button', { name: '管理需求' })]) {
      assert.ok((await row.boundingBox()).height >= (width === 390 ? 44 : 32))
    }
    assert.ok(await longRow.evaluate(el => el.scrollWidth <= el.clientWidth))
    await checkHeadingColumn(sections)
    assert.ok((await longRow.locator('span').first().boundingBox()).x > (await rail.getByText('本需求文档', { exact: true }).boundingBox()).x)
    await shot('selected')
    await visit(branch, 200)
    await nav.getByText('暂无所属文档', { exact: true }).waitFor()
    await nav.getByText('暂无关联议题', { exact: true }).waitFor()
    assert.deepEqual(await rail.getByRole('heading', { level: 2 }).allTextContents(), ['基础信息', '本需求文档 0', '子需求0 / 1', '关联 Multica 议题 0', '状态记录'])
    await nav.getByRole('button', { name: /子需求.*0 \/ 1/ }).waitFor()
    await checkHeadingColumn(sections.filter(name => name !== '文档中引用'))
    await shot('empty')

    // Exercise a real Phoenix 401 for the reference read only; the other reads stay authenticated.
    const pattern = `**${refsUrl(leaf)}`
    await page.route(pattern, route => route.continue({ headers: { ...route.request().headers(), authorization: undefined } }))
    await visit(leaf, 401)
    const retry = nav.getByRole('alert').getByRole('button', { name: '重试' })
    await retry.waitFor()
    await nav.getByRole('heading', { name: '文档中引用', exact: true }).waitFor()
    assert.equal(await nav.getByRole('heading', { name: /文档中引用.*\d/ }).count(), 0)
    await checkHeadingColumn(sections)
    await shot('error')
    await page.unroute(pattern)
    await retry.click()
    await nav.getByRole('heading', { name: '文档中引用 1' }).waitFor()
    await page.close()
  }
  await menuEvidence(1360, 900)
  await menuEvidence(390, 844)
  await scenario('desktop', 1360, 900)
  await scenario('mobile', 390, 844)

  async function verifyLabelQuery() {
    const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1360, height: 900 } })
    page.setDefaultTimeout(9000)
    await page.routeWebSocket('**/socket/**', () => {})
    await page.route('**/config.json', route => route.fulfill({ json: { apiToken: 'test-actor-token', resourceLinkAllowedHosts: [] } }))
    const requests = []
    page.on('request', req => { if (new URL(req.url()).pathname.endsWith('/requirements')) requests.push(req.url()) })
    const initial = new URL('?q=Workbook&priority=3&status=backlog', base)
    await page.goto(initial.href)
    const rail = page.locator('#workbench-context')
    const heading = page.locator('[data-requirement-list-heading]')
    await heading.getByText('39 results', { exact: true }).waitFor()
    async function add(value) {
      await rail.getByRole('button', { name: 'Add label' }).click()
      await rail.getByRole('button', { name: 'Select key' }).click()
      await page.getByRole('menuitemradio', { name: 'area', exact: true }).click()
      await rail.getByRole('button', { name: 'Select value' }).click()
      const before = requests.length, url = page.url()
      await page.getByRole('searchbox', { name: 'Search values' }).fill(value.toLowerCase())
      assert.equal(page.url(), url)
      assert.equal(requests.length, before)
      await page.getByRole('button', { name: value, exact: true }).click()
      await rail.getByRole('button', { name: `Remove area: ${value}` }).waitFor()
    }
    await add('API')
    await heading.getByText('3 results', { exact: true }).waitFor()
    await add('UI')
    await heading.getByText('3 results', { exact: true }).waitFor()
    await rail.getByRole('button', { name: 'ALL', exact: true }).click()
    await heading.getByText('2 results', { exact: true }).waitFor()
    const filteredUrl = page.url()
    const applied = new URL(requests.at(-1))
    assert.equal(applied.searchParams.get('name'), 'Workbook')
    assert.equal(applied.searchParams.get('label_match'), 'all')
    // Compare the UI's full result with two separate pages of the very same server query.
    const rowIds = []
    for (const offset of [0, 1, 2]) {
      applied.searchParams.set('limit', '1'); applied.searchParams.set('offset', String(offset))
      const res = await page.request.get(applied.href, { headers: { Authorization: 'Bearer test-actor-token' } })
      assert.equal(res.status(), 200)
      rowIds.push(...(await res.json()).data.map(row => row.id))
    }
    assert.deepEqual(rowIds.sort(), [parent, leaf].sort())
    for (const id of rowIds) await page.locator(`[data-requirement-link="${id}"]:not([data-requirement-destination])`).waitFor()
    if (dir) await page.screenshot({ path: join(dir, 'rinto-195-combined-all.png') })
    const result = page.locator(`[data-requirement-link="${leaf}"]:not([data-requirement-destination])`)
    await result.click(); await page.getByRole('article').getByRole('heading', { name: 'Requirement body', exact: true }).waitFor()
    await page.getByRole('navigation', { name: 'Workbench path' }).getByRole('button', { name: 'Requirements', exact: true }).click()
    await page.waitForURL(filteredUrl); await result.and(page.locator(':focus')).waitFor()
    await rail.getByRole('button', { name: 'Remove area: UI' }).click()
    await heading.getByText('3 results', { exact: true }).waitFor()
    await rail.getByRole('button', { name: 'Clear', exact: true }).click()
    assert.ok(new URL(page.url()).searchParams.get('label_ids'))
    assert.equal(new URL(page.url()).searchParams.get('priority'), null)
    await page.close()
    console.log('PASS: candidate search does not apply; server ANY/ALL before pagination, per-pair removal, scoped clear and return focus.')
  }
  await verifyLabelQuery()

  async function verifyUnestimated() {
    const title = '报表能力交付'
    const expected = ['标记金额差异', '核验导出数据']
    const context = async (viewport) => {
      const page = await browser.newPage({ locale: 'zh-CN', viewport, reducedMotion: 'reduce' })
      page.setDefaultTimeout(9000)
      await page.routeWebSocket('**/socket/**', () => {})
      await page.route('**/config.json', route => route.fulfill({ json: { apiToken: 'test-actor-token', resourceLinkAllowedHosts: [] } }))
      return page
    }
    const shot = (page, name) => dir && page.screenshot({ path: join(dir, `rinto-125-v14-${name}.png`) })
    const checkList = async (page) => {
      const article = page.getByRole('article')
      await article.getByRole('heading', { name: '未估叶子', level: 3, exact: true }).waitFor()
      for (const name of expected) await article.getByRole('button', { name, exact: true }).waitFor()
      assert.equal(await article.getByRole('button', { name: /导出可读报表|旧格式兼容|异常数据处理/ }).count(), 0)
    }

    const mobile = await context({ width: 390, height: 844 })
    await mobile.goto(base)
    const row = mobile.locator(`[data-requirement-link="${report}"]:not([data-requirement-destination])`)
    await row.waitFor()
    const rowContent = row.locator('..')
    await rowContent.getByText('实际 / 已知预估小计（分）', { exact: true }).waitFor()
    await row.click()
    const article = mobile.getByRole('article')
    await article.getByRole('heading', { level: 1 }).waitFor()
    const toggle = mobile.getByRole('button', { name: '显示上下文面板' })
    await toggle.click()
    const menu = mobile.locator('#workbench-context')
    const hint = menu.getByText('超已知预估 22 分', { exact: true })
    await hint.waitFor()
    await menu.getByText('估时', { exact: true }).waitFor()
    await menu.getByText('(40/80/150)', { exact: true }).waitFor()
    const gap = menu.getByRole('button', { name: '未估叶子：2', exact: true })
    const children = menu.getByRole('button', { name: /子需求.*0 \/ 4/ })
    await Promise.all([gap.waitFor(), children.waitFor()])
    assert.equal(await menu.locator('[title^="难度："]').count(), 0)
    for (const locator of [hint, children, gap]) {
      const box = await locator.boundingBox()
      assert.ok(box && box.y >= 0 && box.y + box.height < 844, 'summary actions must be visible in the first viewport')
    }
    await shot(mobile, 'mobile-parent-summary')
    await gap.click()
    await checkList(mobile)
    await shot(mobile, 'mobile-parent-unestimated')
    await toggle.click()
    await children.click()
    for (const name of ['导出可读报表', '核验导出数据', '异常数据处理', '旧格式兼容']) {
      await article.getByRole('link', { name: new RegExp(name) }).waitFor()
    }
    assert.equal(await article.getByRole('link', { name: /标记金额差异/ }).count(), 0, 'the all-children view lists direct children')
    await article.getByRole('link', { name: /导出可读报表/ }).click()
    await mobile.waitForURL(`**/requirements/${known}`)
    await mobile.getByRole('navigation').getByText('导出可读报表', { exact: true }).waitFor()
    await toggle.click()
    const points = menu.locator('[title="难度：5"]')
    assert.equal((await points.innerText()).trim().split(/\s+/).at(-1), '5')
    const priority = points.locator('..').getByText(/^P\d$/)
    await assertSameLine([priority, points])
    await shot(mobile, 'mobile-child-drawer')
    await mobile.getByRole('button', { name: '隐藏上下文面板' }).click()
    assert.equal(await mobile.locator('#workbench-context').isVisible(), false)
    await mobile.close()

    const desktop = await context({ width: 1360, height: 900 })
    await desktop.goto(base)
    const target = desktop.getByRole('link', { name: `查看「${title}」的 2 个未估叶子`, exact: true })
    const parentLink = desktop.getByRole('link', { name: new RegExp(`^${title}`) })
    assert.equal(await parentLink.getByRole('link').count(), 0, 'the shortcut is not nested inside the title link')
    await target.click()
    await desktop.waitForURL((url) => url.pathname.endsWith(`/${report}`) && url.searchParams.get('view') === 'unestimated')
    const listCrumb = desktop.getByRole('navigation', { name: '工作台路径' }).getByRole('button', { name: '需求', exact: true })
    await checkList(desktop)
    await listCrumb.click()
    await desktop.waitForURL(base)
    assert.ok(await target.evaluate((node) => node === document.activeElement), 'return focus to the actual shortcut')
    await desktop.keyboard.press('Enter')
    await checkList(desktop)
    await shot(desktop, 'desktop-list-unestimated')
    await listCrumb.click()
    await desktop.waitForURL(base)
    await parentLink.click()
    await desktop.getByRole('button', { name: '管理需求', exact: true }).click()
    await desktop.getByText('按日期范围导出报表，保持字段与源数据一致。', { exact: true }).waitFor()
    assert.equal(new URL(desktop.url()).searchParams.get('view'), null)
    await desktop.close()
    console.log('PASS v14 refinements: mobile first-screen budget / direct children / difficulty; list gap shortcut by click and Enter; both entries show only the two open unestimated leaves.')
  }

  await verifyUnestimated()

  const api = async (path, body) => {
    const response = await fetch(`${target}/api/v1${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer test-actor-token', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
    })
    assert.equal(response.status, 200, path)
    return (await response.json()).data
  }
  async function mcpTracking(id) {
    const version = '2026-07-28'
    const method = 'resources/read'
    const uri = `rinto://requirement/${id}`
    const response = await fetch(`http://localhost:${port}/mcp`, { method: 'POST', headers: {
      Authorization: `Bearer ${process.env.FIXTURE_READ_TOKEN}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': version, 'Mcp-Method': method, 'Mcp-Name': uri,
    }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { uri,
      _meta: { 'io.modelcontextprotocol/protocolVersion': version, 'io.modelcontextprotocol/clientCapabilities': {} } } }) })
    assert.equal(response.status, 200)
    const { error, result } = await response.json()
    assert.ifError(error)
    const [content] = result.contents
    assert.equal(content.uri, uri)
    assert.equal(content.mimeType, 'application/json')
    return JSON.parse(content.text).tracking
  }
  for (const fixture of JSON.parse(scenariosJson)) {
    const overviewPath = `/requirements/${fixture.parent}`
    const minutes = fixture.estimated ? 100 : 40
    const readComparison = async (completed) => {
      const [tracking, detail, rows, mcp] = await Promise.all([
        api(`${overviewPath}/tracking`), api(overviewPath), api('/requirements?parent_id=all'), mcpTracking(fixture.parent),
      ])
      assert.equal(detail.status, 'backlog')
      for (const value of [detail.tracking, rows.find(row => row.id === fixture.parent).tracking, mcp]) assert.deepEqual(value, tracking)
      assert.equal(tracking.kind, 'aggregate')
      assert.equal(tracking.effective_minutes, 60)
      assert.equal(tracking.missing_estimates, fixture.estimated ? 0 : 1)
      assert.equal(tracking.total_leaves, 2)
      assert.equal(tracking.completed_leaves, completed)
      assert.deepEqual(tracking.estimate, { optimistic: minutes, likely: minutes, pessimistic: minutes, expected: minutes })
      return tracking
    }
    const views = await Promise.all([[1360, 900], [390, 844]].map(async ([width, height]) => {
      const page = await browser.newPage({ viewport: { width, height }, locale: 'zh-CN', reducedMotion: 'reduce' })
      page.setDefaultTimeout(9000)
      await page.routeWebSocket('**/socket/**', () => {})
      await page.route('**/config.json', route => route.fulfill({ json: { apiToken: 'test-actor-token', resourceLinkAllowedHosts: [] } }))
      return { page, width }
    }))
    const visit = async ({ page, width }, completed) => {
      const marker = page.locator(`[data-requirement-link="${fixture.parent}"]:not([data-requirement-destination])`)
      await page.goto(base)
      await marker.waitFor()
      const listRow = marker.locator('..')
      await listRow.getByText(`60 / ${minutes}`, { exact: false }).last().waitFor()
      if (!fixture.estimated) {
        await listRow.getByText(width === 390 ? '实际 / 已知预估小计（分）' : '· 已知预估小计', { exact: true }).waitFor()
      }
      await marker.click()
      await page.getByRole('article').getByRole('heading', { level: 1 }).waitFor()
      if (width === 390) await page.getByRole('button', { name: '显示上下文面板' }).click()
      const summary = page.locator('#workbench-context')
      await summary.getByText(`60 / ${minutes}`, { exact: false }).last().waitFor()
      const directRatio = fixture.layout === 'direct' ? `${completed} / 2` : '0 / 2'
      await summary.getByRole('button', { name: new RegExp(`子需求.*${directRatio}`) }).waitFor()
      const estimateLabel = summary.getByText('估时', { exact: true })
      const estimateRow = estimateLabel.locator('..')
      await assertSameLine([estimateLabel, estimateRow.getByText(`(${minutes}/${minutes}/${minutes})`, { exact: true })])
      assert.ok(await estimateRow.evaluate(node => node.scrollWidth <= node.clientWidth), 'the complete estimate fits the summary')
      assert.equal(await estimateRow.getByRole('button').count(), 0, 'gap actions belong outside the estimate line')
      if (!fixture.estimated) await summary.getByText('已知预估小计', { exact: true }).waitFor()
      assert.equal(await summary.locator('[data-slot="requirement-budget-bar"]').isVisible(), true)
      if (fixture.estimated) {
        assert.equal(await summary.getByText(/超.*预估/).count(), 0)
      } else {
        await summary.getByText('超已知预估 20 分', { exact: true }).waitFor()
        const gap = summary.getByRole('button', { name: '未估叶子：1', exact: true })
        await gap.click()
        const result = page.getByRole('article').getByRole('button', { name: 'A · 已用 60 分', exact: true })
        await result.waitFor()
        if (completed) await result.locator('..').getByText('已完成', { exact: true }).waitFor()
        assert.equal(await page.getByRole('article').getByRole('button', { name: 'B · 预估 40 分', exact: true }).count(), 0)
      }
      if (dir) await page.screenshot({ path: join(dir, `rinto-125-v018-${fixture.layout}-${fixture.estimated ? 'full' : 'partial'}-${width}-${completed ? 'after' : 'before'}.png`) })
      if (!fixture.estimated) {
        await page.getByRole('article').getByRole('button', { name: 'A · 已用 60 分', exact: true }).click()
        await page.waitForURL(`**/requirements/${fixture.a}`)
        await page.getByRole('navigation').getByText('A · 已用 60 分', { exact: true }).waitFor()
      }
    }
    const before = await readComparison(0)
    for (const view of views) await visit(view, 0)
    await api(`/requirements/${fixture.a}/transitions`, { command_id: crypto.randomUUID(), expected_sequence: 3, to_status: 'done' })
    const after = await readComparison(1)
    assert.equal(after.as_of, before.as_of, 'the observation cutoff must not advance')
    for (const view of views) { await visit(view, 1); await view.page.close() }
    console.log(`PASS v0.18: ${fixture.name} 60 / ${minutes} before and after A completes, progress 0/2 → 1/2${fixture.estimated ? '' : ', A remains in both missing lists'}.`)
  }

  const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(9000)
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/config.json', route => route.fulfill({ json: { apiToken: 'test-actor-token', resourceLinkAllowedHosts: [] } }))
  await page.goto(new URL(`r/requirement/${parent}`, base).href)
  await page.waitForURL(`**/requirements/${parent}`)
  const rail = page.locator('#workbench-context')
  await rail.getByRole('button', { name: /Sub-requirements.*0 \/ 1/ }).click()
  await page.getByRole('article').getByRole('link', { name: /Workbook branch/ }).click()
  await page.waitForURL(`**/requirements/${branch}`)
  await rail.getByRole('button', { name: /Sub-requirements.*0 \/ 1/ }).click()
  await page.getByRole('article').getByRole('link', { name: /Workbook delivery leaf/ }).click()
  await page.waitForURL(`**/requirements/${leaf}`)
  await rail.getByRole('button', { name: 'Manage requirement', exact: true }).click()
  await page.getByRole('button', { name: 'Edit description', exact: true }).click()
  await page.getByRole('textbox', { name: 'Description', exact: true }).fill('Updated through the v14 page and persisted.')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('Updated through the v14 page and persisted.', { exact: true }).waitFor()
  await rail.getByRole('button', { name: 'Manage requirement', exact: true }).click()
  await page.getByRole('article').getByRole('button', { name: 'Change status: Backlog', exact: true }).click()
  await page.getByRole('menuitem', { name: 'In Design', exact: true }).click()
  const transitionDialog = page.getByRole('dialog', { name: 'Change requirement status' })
  await transitionDialog.getByRole('button', { name: 'Confirm' }).click()
  await transitionDialog.getByText(/recorded as #2/).waitFor()
  await transitionDialog.locator('form').getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('article').getByRole('button', { name: 'Change status: In Design', exact: true }).waitFor()
  await page.getByText('Status log', { exact: true }).click()
  await page.getByText('#2', { exact: true }).waitFor()
  await rail.getByRole('button', { name: 'Manage requirement', exact: true }).click()
  // Hold the original envelope at the browser boundary until a real Phoenix
  // log read misses it. Only the fixture forwards it; the UI must not reissue.
  const path = `/requirements/${leaf}`
  const outgoing = []
  await page.route(`**/api/v1${path}/transitions`, route => {
    outgoing.push(route.request().postDataJSON())
    return route.abort()
  })
  await page.getByRole('button', { name: 'Change status: In Design', exact: true }).click()
  await page.getByRole('menuitem', { name: 'To Do', exact: true }).click()
  await transitionDialog.getByLabel(/Minutes for this segment/).fill('25')
  await transitionDialog.getByRole('button', { name: 'Confirm' }).click()
  await transitionDialog.getByText('The transition has not been confirmed.', { exact: true }).waitFor()
  const inspect = transitionDialog.getByRole('button', { name: 'View latest log' })
  await inspect.click()
  await transitionDialog.getByText('#2', { exact: true }).waitFor()
  const before = await api(path + '/status-log')
  assert.deepEqual([before.status, before.status_sequence, before.entries.length], ['in_design', 2, 2])
  assert.equal(outgoing.length, 1)
  assert.equal(before.entries.some(entry => entry.command_id === outgoing[0].command_id), false)
  await transitionDialog.locator('form').getByRole('button', { name: 'Close', exact: true }).click()
  const resume = page.getByRole('button', { name: 'View unconfirmed submission' })
  await resume.waitFor()
  await rail.getByRole('button', { name: 'Status log', exact: true }).click()
  await page.getByText('#2', { exact: true }).waitFor()
  await rail.getByRole('button', { name: 'Manage requirement', exact: true }).click()
  await resume.waitFor()
  assert.equal(await page.getByRole('button', { name: /Change status:/ }).count(), 0)
  await resume.click()
  await inspect.click()
  await transitionDialog.getByText('#2', { exact: true }).waitFor()
  assert.equal(await transitionDialog.getByLabel(/Minutes for this segment/).inputValue(), '25')
  assert.equal(await transitionDialog.getByLabel(/Minutes for this segment/).isDisabled(), true)
  assert.equal(outgoing.length, 1)
  const receipt = await api(path + '/transitions', outgoing[0])
  assert.equal(receipt.sequence, 3)
  assert.equal(receipt.command_id, outgoing[0].command_id)
  await inspect.click()
  await transitionDialog.getByText(/Transition to To Do recorded as #3/).waitFor()
  await transitionDialog.getByText('#3', { exact: true }).waitFor()
  assert.equal(await transitionDialog.getByRole('button', { name: 'Retry original submission' }).count(), 0)
  await transitionDialog.locator('form').getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Change status: To Do', exact: true }).waitFor()
  assert.equal(outgoing.length, 1)
  const after = await api(path + '/status-log')
  assert.deepEqual([after.status_sequence, after.entries.length, after.effective_minutes], [3, 3, 25])
  assert.equal(after.entries[2].command_id, outgoing[0].command_id)
  console.log('PASS: manage → history → manage after #2 miss; delayed original matched by ID; one browser POST, #3 / 3 entries / 25m.')
  await page.getByRole('button', { name: 'Link document', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Select a document', exact: true }).click()
  await page.getByRole('menuitemradio', { name: /Unassigned fixture/ }).click()
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click()
  await rail.getByRole('button', { name: /Unassigned fixture/ }).waitFor()
  assert.ok((await api(`/requirements/${leaf}`)).documents.some(doc => doc.latest_revision.title === 'Unassigned fixture' && doc.requirement_id === leaf))
  await page.getByRole('button', { name: 'Import document', exact: true }).click()
  await dialog.locator('input[type=file]').setInputFiles({ name: 'import.md', mimeType: 'text/markdown', buffer: Buffer.from('# Imported fixture\n\nA new body.') })
  const imported = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/documents' && r.request().method() === 'POST')
  await dialog.getByRole('button', { name: 'Import', exact: true }).click()
  const response = await imported
  assert.equal(response.status(), 201)
  assert.equal((await response.json()).data.requirement_id, leaf)
  await page.goto(new URL(`requirements/${archived}`, base).href)
  await page.getByRole('heading', { name: 'Archived audit fixture' }).waitFor()
  await page.getByText('This requirement is archived and is read-only.', { exact: true }).waitFor()
  await rail.getByRole('button', { name: 'Manage requirement', exact: true }).click()
  assert.equal(await page.getByRole('button', { name: /Edit title|Edit description|Change status:|Import document|Link document/ }).count(), 0)
  console.log('PASS: stable link, child view, metadata edit, transition and archived read-only guard verified over Phoenix HTTP.')
} finally {
  await browser?.close()
  await server.close()
}
