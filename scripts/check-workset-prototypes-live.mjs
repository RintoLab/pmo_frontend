// Run after pnpm build against a disposable RINTO-112 backend (see README).
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const { PROTOTYPE_SANDBOX, API_PROXY_TARGET, API_TOKEN, FRAME_PORT = '5173', WORKSET_SCREENSHOTS } = process.env
assert(PROTOTYPE_SANDBOX === '1' && /^http:\/\/localhost:\d+$/.test(API_PROXY_TARGET) && API_TOKEN,
  'Select a disposable localhost backend and its sandbox token')
const origin = `http://localhost:${Number(FRAME_PORT)}`
async function seed(path, data) {
  const response = await fetch(`${API_PROXY_TARGET}/api/v1/worksets${path}`, { method: 'POST', redirect: 'error',
    headers: { Authorization: `Bearer ${API_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
  assert.equal(response.status, 201, `Seed: HTTP ${response.status}`)
  return (await response.json()).data
}
const book = await seed('', { title: '设计稿审阅', description: '周末放映室浏览器验收' })
await seed(`/${book.id}/documents`, { title: 'Review notes', markdown: '# Ordinary Markdown\n\nReviewer notes.' })
const server = await preview({ preview: { host: '127.0.0.1', port: Number(FRAME_PORT), strictPort: true } })
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1400, height: 960 } })
  page.setDefaultTimeout(12000)
  const context = page.context()
  await context.addCookies([{ name: 'sandbox_host_cookie', value: 'host-only', url: origin }])
  const requests = [], grants = [], errors = []
  let openedPages = 0
  context.on('page', () => openedPages++)
  page.on('pageerror', error => errors.push(error.name))
  page.on('request', request => {
    if (new URL(request.url()).hostname === '127.0.0.1') requests.push(request)
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/preview')) grants.push(request)
  })
  const main = page.getByRole('main')
  const dialog = page.getByRole('dialog')
  const frame = main.frameLocator('iframe')
  const upload = page.getByRole('button', { name: 'New prototype' })
  const checkDetached = async handle => assert.equal(await handle.evaluate(node => node.isConnected), false)
  const capture = async name => { if (WORKSET_SCREENSHOTS) await page.screenshot({ path: resolve(WORKSET_SCREENSHOTS, name + '.png') }) }

  await page.goto(`${origin}/draft-books/${book.id}`)
  await upload.click()
  await dialog.getByLabel('Prototype title').fill('周末放映室')
  await dialog.getByLabel('Select an entire folder').check()
  await dialog.locator('input[type=file]').setInputFiles(resolve('scripts/fixtures/weekend-cinema'))
  assert.equal(await dialog.getByLabel('HTML entry path', { exact: false }).inputValue(), 'index.html')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await frame.getByRole('heading', { name: '本周排片' }).waitFor()
  const first = await main.locator('iframe').elementHandle()
  const selectedUrl = page.url()
  assert.match(selectedUrl, /\/prototypes\/[^/]+$/)
  assert.equal(await main.locator('iframe').getAttribute('sandbox'), 'allow-scripts')
  assert.equal(await main.locator('iframe').getAttribute('referrerpolicy'), 'no-referrer')
  assert(await frame.getByRole('img', { name: '入场券' }).evaluate(async img => { await img.decode(); return img.naturalWidth > 0 }))
  assert.equal(await frame.locator('header').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(33, 61, 71)')
  await frame.getByRole('button', { name: '加入片单' }).click()
  await frame.getByText('片单：1', { exact: true }).waitFor()
  const panelToggle = page.locator('header.workbench-topbar button[aria-controls="workbench-context"]')
  await panelToggle.click()
  await page.setViewportSize({ width: 900, height: 672 })
  await panelToggle.click()
  await page.getByRole('link', { name: '周末放映室', exact: true }).click()
  await frame.getByText('片单：1', { exact: true }).waitFor()
  assert(await first.evaluate(node => node.isConnected))
  await capture('cinema-schedule')
  await frame.getByRole('link', { name: /看放映指南/ }).click()
  await frame.getByRole('heading', { name: '放映指南' }).waitFor()
  assert.equal(page.url(), selectedUrl)
  await capture('cinema-guide')

  const refresh = page.getByRole('button', { name: 'Refresh preview: 周末放映室' })
  const before = grants.length
  await refresh.click()
  await frame.getByText('片单：0', { exact: true }).waitFor()
  assert.equal(grants.length, before + 1)
  assert.equal(page.url(), selectedUrl)
  await checkDetached(first)
  const refreshed = await main.locator('iframe').elementHandle()

  // A separate submission can start without its entry and become ready via append.
  await page.getByRole('button', { name: 'Prototype actions' }).click()
  await page.getByRole('menuitem', { name: 'New prototype' }).click()
  await dialog.getByLabel('Prototype title').fill('Single-page design')
  await dialog.locator('input[type=file]').setInputFiles({ name: 'base.css', mimeType: 'text/css', buffer: Buffer.from('body{color:navy}') })
  await dialog.getByLabel('HTML entry path').fill('pages/start.htm')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await main.getByText(/Entry file pages\/start.htm is missing/).waitFor()
  await checkDetached(refreshed)
  assert.equal(await refresh.count(), 0)
  assert.equal(await main.locator('iframe').count(), 0)
  const repair = main.getByRole('button', { name: 'Add files' })
  const saveFiles = dialog.getByRole('button', { name: 'Save', exact: true })
  const grantsBeforeRepair = grants.length
  const expectRepairFocus = async () => {
    await dialog.waitFor({ state: 'detached' })
    await repair.and(page.locator(':focus-visible')).waitFor()
    assert.equal(await repair.evaluate(el => getComputedStyle(el).outlineStyle), 'solid')
    assert.equal(grants.length, grantsBeforeRepair)
  }
  await repair.press('Enter')
  await dialog.waitFor()
  await page.keyboard.press('Escape')
  await expectRepairFocus()
  // A successful upload without the entry must leave the in-place action usable.
  await repair.press('Enter')
  await dialog.locator('input[type=file]').setInputFiles({ name: 'theme.css', mimeType: 'text/css', buffer: Buffer.from('body{}') })
  await saveFiles.press('Enter')
  await expectRepairFocus()
  await capture('repair-still-missing')
  await repair.press('Enter')
  await dialog.getByLabel('Destination subfolder').fill('pages')
  await dialog.locator('input[type=file]').setInputFiles({ name: 'start.htm', mimeType: 'text/html', buffer: Buffer.from('<h1>Single ready</h1><button>Continue</button>') })
  await saveFiles.press('Enter')
  await dialog.waitFor({ state: 'detached' })
  await frame.getByRole('heading', { name: 'Single ready' }).waitFor()
  const repaired = main.getByRole('heading', { name: 'Single-page design', exact: true })
  await repaired.and(page.locator(':focus')).waitFor()
  assert.equal(await repaired.evaluate(el => getComputedStyle(el.closest('section')).outlineStyle), 'solid')
  await capture('repair-heading')
  await page.keyboard.press('Tab')
  await frame.getByRole('button', { name: 'Continue' }).and(frame.locator(':focus')).waitFor()
  assert.equal(grants.length, grantsBeforeRepair + 1)
  await capture('repair-next-tab')
  const second = await main.locator('iframe').elementHandle()
  const cinema = page.getByRole('link', { name: '周末放映室', exact: true })
  await cinema.click()
  await frame.getByText('片单：0', { exact: true }).waitFor()
  await checkDetached(second)
  const reopened = await main.locator('iframe').elementHandle()
  await page.getByRole('navigation', { name: 'Workbench path' }).getByRole('link', { name: book.title }).click()
  await main.getByRole('heading', { name: 'Overview' }).waitFor()
  await checkDetached(reopened)
  await cinema.click()
  await frame.getByRole('heading', { name: '本周排片' }).waitFor()
  await page.getByRole('link', { name: 'Review notes', exact: true }).click()
  await main.getByRole('heading', { name: 'Ordinary Markdown' }).waitFor()
  assert.equal(await main.locator('iframe').count(), 0)
  // A single HTML file needs no Markdown, folder or manual entry selection.
  await upload.click()
  await dialog.getByLabel('Prototype title').fill('Standalone')
  await dialog.locator('input[type=file]').setInputFiles({ name: 'film.html', mimeType: 'text/html', buffer: Buffer.from('<h1>Standalone film</h1>') })
  assert.equal(await dialog.getByLabel('HTML entry path').inputValue(), 'film.html')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await frame.getByRole('heading', { name: 'Standalone film' }).waitFor()
  await page.getByRole('link', { name: 'Overview', exact: true }).click()
  // Only the first read after the real DELETE is fault-injected. Preview
  // grants and the retry still use the archived book on the sandbox backend.
  const detail = `${origin}/api/v1/worksets/${book.id}`
  let releaseRead
  const stalled = new Promise(resolve => { releaseRead = resolve })
  let writesWhileArchived = 0
  page.on('request', request => {
    if (request.method() === 'POST' && /\/prototypes(?:\/[^/]+\/files)?$/.test(new URL(request.url()).pathname)) writesWhileArchived++
  })
  await page.getByRole('button', { name: 'Draft book actions' }).click()
  await page.getByRole('button', { name: 'Archive draft book' }).click()
  const archived = page.waitForResponse(response => response.url() === detail && response.request().method() === 'DELETE')
  await page.route(detail, async route => {
    if (route.request().method() !== 'GET') return route.continue()
    await stalled
    await route.fulfill({ status: 503, json: { error: 'read_unavailable', message: 'Book read unavailable' } })
  })
  const reading = page.waitForRequest(request => request.url() === detail && request.method() === 'GET')
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click()
  assert.equal((await archived).status(), 204)
  await reading
  await page.getByRole('navigation', { name: 'Draft book contents' }).getByText('Archived · Read only').waitFor()
  assert(await upload.isDisabled())
  await cinema.click()
  await frame.getByRole('heading', { name: '本周排片' }).waitFor()
  assert(await upload.isDisabled())
  releaseRead()
  await main.getByText(/Book read unavailable/).waitFor()
  assert(await upload.isDisabled())
  assert.equal(await page.getByRole('button', { name: 'Prototype actions' }).count(), 0)
  const archivedGrants = grants.length
  await refresh.click()
  await frame.getByRole('heading', { name: '本周排片' }).waitFor()
  assert.equal(grants.length, archivedGrants + 1)
  await page.unroute(detail)
  const recovered = page.waitForResponse(detail)
  await main.getByRole('button', { name: 'Retry' }).click()
  assert.equal((await recovered).status(), 200)
  await main.getByText(/Book read unavailable/).waitFor({ state: 'hidden' })
  await page.getByRole('navigation', { name: 'Draft book contents' }).getByText('Archived · Read only').waitFor()
  assert(await upload.isDisabled())
  assert.equal(writesWhileArchived, 0)
  assert.equal(openedPages, 0)
  assert.deepEqual(errors, [])
  assert(grants.length >= 4 && requests.length >= 5)
  const apiHeaders = await grants[0].allHeaders()
  assert(apiHeaders.authorization && apiHeaders.cookie?.includes('sandbox_host_cookie'), 'Missing PMO credential control')
  for (const req of requests) {
    const headers = await req.allHeaders()
    assert(!headers.authorization && !headers.cookie && !headers.referer, 'Unexpected preview credentials or referrer')
  }
  console.log(`PASS: directory upload, JS count, image/CSS, in-pane navigation, draft append, keyboard repair and next Tab, independent entries, disposal/reset, Markdown, standalone HTML, archived read-only (delayed/503 read, real retry, zero writes); ${grants.length} grants, ${requests.length} isolated requests, ${openedPages} popups.`)
} finally {
  await browser?.close()
  await server.close()
}
