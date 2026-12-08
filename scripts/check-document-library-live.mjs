// Run from the frontend root against a fresh, disposable local Phoenix + PostgreSQL instance.
// Apply backend migrations and run mix rinto.actors.setup_human before starting Phoenix; run pnpm build here.
// Set RINTO216_ISOLATED_DB=yes, RINTO216_BACKEND=http://127.0.0.1:<port>, and RINTO_TOKEN.
// Optional: RINTO216_SCREENSHOTS and CHROME_PATH. This test writes and publishes disposable data.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const backend = new URL(process.env.RINTO216_BACKEND ?? 'http://127.0.0.1:4216')
assert.equal(backend.origin, `http://127.0.0.1:${backend.port}`, 'Use only an isolated loopback backend')
assert.equal(backend.href, `${backend.origin}/`)
assert.equal(process.env.RINTO216_ISOLATED_DB, 'yes', 'Disposable database required')
const apiToken = process.env.RINTO_TOKEN
assert.ok(apiToken)
const screenshots = process.env.RINTO216_SCREENSHOTS

async function rest(method, path, body, status = 200, token = apiToken) {
  const res = await fetch(new URL(`/api/v1${path}`, backend), {
    method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
  })
  const raw = await res.text()
  assert.equal(res.status, status, `${method} ${path}: ${raw.slice(0, 400)}`)
  return raw ? JSON.parse(raw) : null
}

const libraryPath = '/documents/library'
const candidatePath = '/documents/label-candidates'
const kinds = [['general', '普通'], ['rfc', 'RFC'], ['spec', '规格'], ['plan', '计划'], ['task', '任务']]
const titles = ['工作区访问说明', '协作交接手册', '接口归档规范', '项目周计划', '任务跟进记录', '版本维护说明']
const markdown = ['这份手册记录协作成员如何准备和核对交接。', ...['适用范围', '交接内容', '确认与归档', '异常处理'].flatMap((name) => [
  `## ${name}`, '请记录已确认的决定、待处理的风险和后续负责人，并检查相关文档是否保留最新版本。\n\n'.repeat(5),
])].join('\n\n')
const create = async (title, kind, opts = {}) => (await rest('POST', '/documents', {
  title, kind, ...opts,
}, 201)).data
const label = value => rest('POST', '/labels', { name: '用途', value })
const bind = async (doc, entry) => {
  const { data } = await rest('PUT', `/documents/${doc.id}/labels/${entry.id}`, {})
  assert.equal(data.id, entry.id)
}

let browser, page, server
const browserErrors = []
try {
  for (const path of [libraryPath, candidatePath]) {
    await rest('GET', path, null, 401, '')
    await rest('GET', path, null, 401, 'invalid-local-token')
  }
  assert.deepEqual(await rest('GET', libraryPath), { data: [], total: 0 }, 'Must start with a fresh library')
  const [collab, standard, archiveOnly, unused] = await Promise.all(['协作', '规范', '仅归档', '未绑定'].map(label))
  const records = []
  for (let i = 1; i <= 25; i++) {
    const title = `V5 ${String(i).padStart(2, '0')} · ${titles[(i - 1) % titles.length]}`
    const kind = kinds[(i - 1) % kinds.length][0]
    const doc = await create(title, kind, i === 2 ? { markdown } : {})
    records.push({ ...doc, title })
  }
  const [first, formal, third] = records
  const sourcePath = `/documents/${formal.id}`
  for (const doc of [formal, records[4], records[18]]) await rest('POST', `/documents/${doc.id}/formalize`, {})
  for (const doc of [records[4], records[18]]) await rest('POST', `/documents/${doc.id}/pin`, {})
  for (const [doc, entry] of [[first, collab], [formal, collab], [formal, standard], [third, standard]]) await bind(doc, entry)
  const archived = await create('V5 归档文档（不进入库）', 'general')
  await bind(archived, archiveOnly)
  await rest('DELETE', `/documents/${archived.id}`, null, 204)
  const requirement = (await rest('POST', '/requirements', { project_slug: 'personal', title: '文档库验收需求' }, 201)).data
  const artifact = await create('V5 需求所属文档（不进入库）', 'spec', { requirement_id: requirement.id })
  await rest('PUT', `/documents/${artifact.id}/labels/${standard.id}`, {}, 404)
  for (const path of [`/documents/${archived.id}/labels`, `/documents/${artifact.id}/labels`]) await rest('GET', path, null, 404)
  const { data: candidates } = await rest('GET', candidatePath)
  assert.deepEqual(candidates.map(x => x.id).sort(), [collab.id, standard.id].sort())
  assert.deepEqual(await rest('GET', `${libraryPath}?label_ids=${unused.id}`), { data: [], total: 0 })
  const proposalTitle = `${formal.title}（修订）`
  await rest('PUT', `${sourcePath}/content`, { base_revision_id: formal.latest_revision.id, title: proposalTitle }, 200)
  const { data: proposals } = await rest('GET', `${sourcePath}/proposals`)
  assert.equal(proposals.length, 1)
  await rest('POST', `${sourcePath}/annotations`, { content: '交接意见：请在确认栏填写负责人。',
    revision_id: formal.latest_revision.id }, 201)
  console.log('Seeded 25 independent documents and 4 real PUT bindings; candidate and access checks passed.')

  server = await preview({ configFile: false,
    plugins: [{ name: 'sandbox-browser-config', configurePreviewServer(vite) {
      vite.middlewares.use('/config.json', (_, res) => {
        res.setHeader('Content-Type', 'application/json')
        res.setHeader('Cache-Control', 'no-store')
        res.end(JSON.stringify({ resourceLinkAllowedHosts: [], apiToken }))
      })
    } }],
    preview: { host: '127.0.0.1', port: 0, proxy: { '/api': backend.origin, '/socket': { target: backend.origin, ws: true } } },
  })
  if (screenshots) await mkdir(screenshots, { recursive: true })
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  page = await browser.newPage({ viewport: { width: 1180, height: 670 }, deviceScaleFactor: 1.25, locale: 'zh-CN', colorScheme: 'light', reducedMotion: 'reduce' })
  page.setDefaultTimeout(15_000)
  const errors = [], reads = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') browserErrors.push(message.text()) })
  page.on('request', req => {
    const url = new URL(req.url())
    if (url.pathname === `/api/v1${libraryPath}`) reads.push(Object.fromEntries(url.searchParams))
  })
  await page.addInitScript(() => { localStorage.setItem('pmo-locale', 'zh-CN'); localStorage.setItem('pmo-theme', 'parchment') })
  const goto = path => page.goto(new URL(path, server.resolvedUrls.local[0]).href)
  const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
  const text = (value, root = page) => root.getByText(value, { exact: true }).waitFor()
  const scope = page.locator('#workbench-context')
  const list = page.getByRole('region', { name: '文档列表' })
  const headingTitles = list.locator(':scope > ul > li > h3')
  const drawerShow = button('显示上下文面板')
  const drawerHide = button('隐藏上下文面板')
  const nav = page.getByRole('navigation', { name: '文档导航' })
  const toc = page.getByRole('navigation', { name: '章节目录' })
  const crumb = page.getByRole('navigation', { name: '工作台路径' }).getByRole('link', { name: '文档', exact: true })
  const capture = async (name) => {
    if (screenshots) await page.screenshot({ path: join(screenshots, `${name}.png`), animations: 'disabled' })
  }
  async function select(field, value) {
    const menu = page.locator('[data-slot="dropdown-menu-content"]')
    await menu.waitFor({ state: 'detached' })
    await button(field, scope).press('Enter')
    await menu.getByRole('menuitemradio', { name: value, exact: true }).press('Enter')
    await menu.waitFor({ state: 'detached' })
  }
  async function addLabel(value) {
    await button('添加标签', scope).click()
    await select('选择键', '用途')
    await button('选择值', scope).click()
    assert.equal(await button('仅归档').count(), 0)
    assert.equal(await button('未绑定').count(), 0)
    await button(value).click()
  }
  async function expectList(total, docs) {
    await text(`共 ${total} 篇`, list)
    if (docs) {
      if (docs.length) await text(docs[0].title, list)
      assert.deepEqual(await headingTitles.allTextContents(), docs.map(doc => doc.title))
    }
  }

  await goto('/documents')
  await expectList(25)
  const pinned = [records[4], records[18]]
  const restOfList = records.filter(doc => !pinned.includes(doc))
  const orders = [
    ['最新修订时间：新到旧', 'revision_desc', [...pinned].reverse().concat([...restOfList].reverse())],
    ['最新修订时间：旧到新', 'revision_asc', pinned.concat(restOfList)],
    ['名称：升序', 'title_asc', pinned.concat(restOfList)],
    ['名称：降序', 'title_desc', [...pinned].reverse().concat([...restOfList].reverse())],
  ]
  for (const [name, sort, expected] of orders) {
    if (sort !== 'revision_desc') await select('排序', name)
    await expectList(25, expected.slice(0, 20))
    await button('下一页').click()
    await text('第 2 / 2 页')
    await expectList(25, expected.slice(20))
    assert.equal(reads.at(-1).offset, '20')
    assert.equal(reads.at(-1).sort, sort)
  }
  await select('排序', '名称：升序')
  for (const [kind, labelName] of kinds) {
    await select('文档类型', labelName)
    await expectList(5, pinned.concat(restOfList).filter(doc => doc.kind === kind))
  }
  await select('文档类型', '全部类型')
  await button('非正式', scope).click()
  await expectList(22)
  await button('正式', scope).click()
  await expectList(3, pinned.concat(formal))
  await button('清空', scope).click()
  await expectList(25)
  console.log('All sort orders preserve pin priority across pages and total=25; all five kinds and phase controls passed.')

  await addLabel('协作')
  await expectList(2, [first, formal])
  await addLabel('规范')
  await expectList(3, [first, formal, third])
  assert.equal(await button('ANY', scope).getAttribute('aria-pressed'), 'true')
  await list.locator('[aria-busy="true"]').first().waitFor({ state: 'hidden' })
  await capture('rinto-216-list-desktop-any')
  await button('ALL', scope).click()
  await expectList(1, [formal])
  await button(/^移除 .*规范/, scope).click()
  await expectList(2, [first, formal])
  await addLabel('规范')
  await button('ALL', scope).click()
  await expectList(1, [formal])
  const matchesList = url => new URL(url).pathname === `/api/v1${libraryPath}`
  // The previous filter has the same rows and total. Ensure this query really loaded before holding the next GET.
  await Promise.all([
    page.waitForResponse(response => response.ok() && matchesList(response.url()) && new URL(response.url()).searchParams.get('pin') === 'false'),
    button('未置顶', scope).click(),
  ])
  await expectList(1, [formal])
  const pin = button(`置顶「${formal.title}」`)
  const beforeRefresh = await headingTitles.first().boundingBox()
  const pinRefresh = Promise.withResolvers()
  // Keep the post-pin list read pending without replacing the real API response.
  await page.route(matchesList, async route => {
    await pinRefresh.promise
    await route.continue()
  }, { times: 1 })
  try {
    await pin.click()
    await list.and(page.locator('[aria-busy="true"]')).waitFor()
    await expectList(1, [formal])
    assert.equal(await pin.isDisabled(), true)
    assert.deepEqual(await headingTitles.first().boundingBox(), beforeRefresh)
    await capture('rinto-216-pin-refresh-pending')
  } finally { pinRefresh.resolve() }
  await expectList(0, [])
  await text('没有匹配的文档')
  await capture('rinto-216-pin-refresh-result')
  await button('已置顶', scope).click()
  await expectList(1, [formal])
  await button(`取消置顶「${formal.title}」`).click()
  await expectList(0, [])
  await button('清空', scope).click()
  await expectList(1, [formal])
  assert.equal(await button('ALL', scope).getAttribute('aria-pressed'), 'true')
  assert.equal(reads.at(-1).sort, 'title_asc')

  const old = new URLSearchParams({ project: 'no-such-project', status: 'formal', q: 'v5 02', pin: 'false', kind: 'rfc',
    label_ids: `${collab.id},${standard.id}`, label_match: 'all', sort: 'title_asc' })
  await goto(`/documents?${old}`)
  await expectList(1, [formal])
  assert.equal(reads.at(-1).project, undefined)
  assert.equal(reads.at(-1).name, 'v5 02')
  old.delete('project')
  const expectedSearch = `?${old}`
  assert.equal(new URL(page.url()).search, expectedSearch)
  await page.getByRole('link', { name: new RegExp(`^${formal.title}`) }).click()
  await page.waitForURL(`**${sourcePath}`)
  await crumb.click()
  await expectList(1, [formal])
  assert.equal(new URL(page.url()).search, expectedSearch)
  await goto('/documents?project=personal&q=V5&sort=title_desc&page=2')
  await text('第 2 / 2 页')
  const onPageTwo = headingTitles.first().getByRole('link')
  await onPageTwo.click()
  await crumb.click()
  await text('第 2 / 2 页')
  assert.equal(new URL(page.url()).search, '?q=V5&sort=title_desc&page=2')
  console.log('ANY/ALL, remove/restore label, Clear scope, pin retention and updated membership, and canonical list return (including page 2) passed.')

  // Simulate one transport interruption, not a fake application/API response.
  await page.route(matchesList, route => route.abort())
  await button('上一页').click()
  await button('重试').waitFor()
  assert.equal(await page.getByText('没有匹配的文档').count(), 0)
  await page.unroute(matchesList)
  await button('重试').click()
  await expectList(25, orders[3][2].slice(0, 20))
  await button('导入文档').click()
  const importDialog = page.getByRole('dialog', { name: '导入文档' })
  await importDialog.waitFor()
  await button('取消', importDialog).click()
  await button('下一页').click()
  await text('第 2 / 2 页')
  const archiveCard = list.locator(':scope > ul > li').filter({ hasText: first.title })
  await button('归档', archiveCard).click()
  await button('归档', page.getByRole('dialog', { name: '归档文档' })).click()
  await expectList(24)
  assert.ok((await rest('GET', `/documents/${first.id}`)).data.archived_at)
  const projectReads = []
  const trackProjectRead = request => {
    if (new URL(request.url()).pathname === '/api/v1/projects') projectReads.push(request.url())
  }
  page.on('request', trackProjectRead)
  await button('导入文档').click()
  const importBody = '# 导入验收\n\n这段内容通过浏览器上传。'
  await importDialog.locator('input[type="file"]').setInputFiles({
    name: 'import-proof.md', mimeType: 'text/markdown', buffer: Buffer.from(importBody),
  })
  assert.equal(await importDialog.getByText('所属项目', { exact: true }).count(), 0)
  const [created] = await Promise.all([
    page.waitForResponse(res => res.request().method() === 'POST' && new URL(res.url()).pathname === '/api/v1/documents'),
    button('导入', importDialog).click(),
  ])
  page.off('request', trackProjectRead)
  assert.deepEqual(projectReads, [])
  assert.equal(created.status(), 201)
  const submitted = created.request().postDataJSON()
  assert.equal(Object.hasOwn(submitted, 'project_id'), false)
  assert.equal(Object.hasOwn(submitted, 'requirement_id'), false)
  await page.getByRole('region', { name: '文档正文' }).getByText('这段内容通过浏览器上传。', { exact: true }).waitFor()
  const importedPath = new URL(page.url()).pathname
  const imported = (await rest('GET', importedPath)).data
  assert.equal(imported.id, (await created.json()).data.id)
  assert.equal(imported.latest_revision.title, submitted.title)
  assert.equal(imported.requirement_id, null)
  for (const token of ['', 'invalid-local-token']) {
    await rest('POST', '/documents', submitted, 401, token)
    await rest('GET', importedPath, null, 401, token)
  }
  // The API may file it under the default project; the UI never supplied or looked up that project.
  const defaultProject = (await rest('GET', '/projects')).data.find(row => row.slug === 'personal')
  assert.equal(imported.project_id, defaultProject.id)
  await crumb.click()
  await text('第 2 / 2 页')
  await expectList(24) // Imported title does not match the existing V5 name search.
  console.log('Transport retry returns to the real API; Markdown import and card archive persist.')

  await page.setViewportSize({ width: 390, height: 844 })
  await goto(`/documents${expectedSearch}`)
  await expectList(1, [formal])
  await drawerShow.press('Enter')
  const layoutOrder = [scope.getByRole('group', { name: '阶段' }), scope.getByRole('group', { name: '置顶' }),
    scope.getByRole('searchbox', { name: '按名称筛选' }), button('文档类型', scope),
    scope.getByRole('region', { name: '标签筛选' }), button('排序', scope)]
  const ys = []
  for (const control of layoutOrder) ys.push((await control.boundingBox()).y)
  assert.ok(ys.every((y, i) => i === 0 || ys[i - 1] < y))
  await capture('rinto-216-list-mobile-drawer')
  await page.keyboard.press('Escape')
  await drawerHide.waitFor({ state: 'hidden' })
  assert.equal(await drawerShow.evaluate(el => el === document.activeElement), true)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await page.getByRole('link', { name: new RegExp(`^${formal.title}`) }).click()
  await page.waitForURL(`**${sourcePath}`)
  await page.getByRole('region', { name: '文档正文' }).getByRole('heading', { name: formal.title, exact: true }).waitFor()
  await drawerShow.press('Enter')
  await button('交接内容', toc).press('Enter')
  await drawerShow.waitFor()
  assert.equal(await drawerShow.evaluate(el => el === document.activeElement), true)
  await drawerShow.press('Enter')
  assert.equal(await button('正文', nav).getAttribute('aria-current'), 'page')
  assert.equal(await button('交接内容', toc).getAttribute('aria-current'), 'location')
  await page.mouse.move(385, 10)
  await capture('rinto-216-reader-mobile')
  const annotations = button(/^批注/, nav)
  await annotations.press('Enter')
  await text('交接意见：请在确认栏填写负责人。')
  await drawerShow.press('Enter')
  assert.equal(await annotations.getAttribute('aria-expanded'), 'true')
  assert.equal(await button('正文', nav).getAttribute('aria-current'), 'page')
  const changes = button(/^变更/, nav)
  await changes.press('Enter')
  await page.waitForURL(`**${sourcePath}/review`)
  const review = page.getByRole('region', { name: '审阅并发布' })
  await review.getByRole('heading', { name: '审阅并发布' }).waitFor()
  assert.equal(await toc.count(), 0)
  await review.getByText('查看差异', { exact: true }).click()
  await review.locator('ins').getByText('（修订）', { exact: true }).waitFor()
  await review.getByRole('checkbox').check()
  await drawerShow.press('Enter')
  assert.equal(await changes.getAttribute('aria-current'), 'page')
  await capture('rinto-216-review-mobile')
  await changes.press('Enter')
  assert.equal(await review.getByRole('checkbox').isChecked(), true)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await page.setViewportSize({ width: 1440, height: 800 })
  const annotationRail = page.getByRole('complementary', { name: '批注侧栏' })
  assert.ok((await annotationRail.boundingBox()).x > (await review.boundingBox()).x)
  await page.mouse.move(1000, 32)
  await capture('rinto-216-review-desktop')
  const committed = page.waitForResponse(res => new URL(res.url()).pathname === `/api/v1${sourcePath}/commit`)
  await button('发布所选（1）', review).click()
  const response = await committed
  assert.equal(response.status(), 201)
  assert.deepEqual((await response.json()).meta.accepted_proposal_ids, [proposals[0].id])
  assert.equal((await rest('GET', sourcePath)).data.latest_revision.title, proposalTitle)
  await button('正文', nav).click()
  await crumb.click()
  await expectList(1)
  assert.equal(new URL(page.url()).search, expectedSearch)
  assert.deepEqual(errors, [])
  console.log('390px filter, reader and review drawers, independent annotation rail, real diff and explicit publication, and return state passed.')
} catch (error) {
  if (browserErrors.length) console.error('Browser errors:', browserErrors.slice(-6))
  if (page && screenshots) await page.screenshot({ path: join(screenshots, 'integration-failure.png') }).catch(() => {})
  throw error
} finally {
  await browser?.close()
  await server?.close()
}
