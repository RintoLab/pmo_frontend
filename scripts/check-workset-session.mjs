// pnpm build && node scripts/check-workset-session.mjs
// Real AppShell, browser navigation and storage; HTTP faults and remote sessions are fixtures.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const book = '/worksets/session'
const path = `${book}/documents/a`
const timestamp = '2026-12-01T00:00:00Z'
const first = { id: 'a', workset_id: 'session', title: 'Notes', version: 1, markdown: 'One', updated_at: timestamp, inserted_at: timestamp }
const other = { ...first, id: 'b', markdown: 'Other document' }
let current = first
const history = []
function snapshot() {
  history.unshift({ id: `r${current.version}`, document_id: current.id, title: current.title, markdown: current.markdown, version: current.version, inserted_at: timestamp })
}
function advance(markdown, title = current.title) {
  current = { ...current, markdown, title, version: current.version + 1 }
  snapshot()
}
snapshot()
advance('Two')
advance('# Notes\n\nThree')
let archived = false
let failBook = false
let failList = false
let failSnapshot = false
let failDetail = false
let loseResponse = false
let slowRead
let listCount = 0
const writes = []
const errors = []
let browser, page
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  page = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 800 } })
  page.setDefaultTimeout(6000)
  page.on('pageerror', err => errors.push(err.message))
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/*', async route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/config.json') return route.fulfill({ json: { resourceLinkAllowedHosts: [] } })
    if (!url.pathname.startsWith('/api/v1/')) return route.continue()
    const endpoint = url.pathname.slice('/api/v1'.length)
    const send = data => route.fulfill({ json: { data } })
    const fail = (status, code) => route.fulfill({ status, json: { error: code, message: code } })
    const detail = () => ({ id: 'session', title: 'Test book', description: 'Overview body', status: 'completed', archived_at: archived ? timestamp : null,
      documents: [current, other].map(({ markdown, ...rest }) => rest) })
    if (endpoint === book) return failBook ? fail(503, 'Directory unavailable') : send(detail())
    if (endpoint === `${book}/prototypes`) return send([])
    if (endpoint === `${book}/restore`) { archived = false; return send(detail()) }
    if (endpoint === `${book}/documents/b`) return send(other)
    if (endpoint === `${book}/documents/b/revisions`) return send([{ id: 'b1', document_id: 'b', title: other.title, version: 1, inserted_at: timestamp }])
    if (endpoint === path && req.method() === 'PATCH') {
      const input = req.postDataJSON()
      writes.push(input)
      if (archived) return fail(409, 'review_archived')
      if (input.base_version !== current.version) return fail(409, 'stale_review_document')
      if (input.title !== current.title || input.markdown !== current.markdown) advance(input.markdown, input.title)
      if (loseResponse) return route.abort()
      return send(current)
    }
    if (endpoint === path) {
      if (slowRead) await slowRead
      return failDetail ? fail(503, 'Detail unavailable') : send(current)
    }
    if (endpoint === `${path}/revisions`) {
      listCount++
      return failList ? fail(503, 'List unavailable') : send(history.map(({ markdown, ...rest }) => rest))
    }
    if (endpoint.startsWith(`${path}/revisions/`)) {
      if (failSnapshot) return fail(503, 'Snapshot unavailable')
      return send(history.find(r => endpoint.endsWith(`/${r.id}`)))
    }
    if (req.method() !== 'GET' || endpoint.includes('/annotations')) errors.push(`${req.method()} ${endpoint}`)
    return send([])
  })
  const button = name => page.getByRole('button', { name, exact: typeof name === 'string' })
  const menu = page.getByRole('navigation', { name: 'Draft book contents' })
  const go = id => menu.locator(`a[href$="/${id}"]`).click()
  const main = page.getByRole('main')
  const version = n => menu.getByRole('button', { name: new RegExp(`Version ${n} `) })
  const choice = n => page.getByRole('menuitemradio', { name: new RegExp(`Version ${n}`) })
  const input = page.getByLabel('Markdown content', { exact: true })
  const save = () => button('Save').click()
  const restore = async () => {
    await go('session')
    await button('Draft book actions').click()
    await button('Restore draft book').click()
    await menu.getByText('Archived · Read only').waitFor({ state: 'hidden' })
    await go('a')
  }
  await page.goto(origin + path)
  await main.getByText('Three').waitFor()
  assert.equal(listCount, 0)
  assert.equal(await button('Refresh').count(), 0)
  await button(/^Reading( settings)?$/).waitFor()
  failList = true
  await version(3).click()
  await page.getByText('List unavailable').waitFor()
  await main.getByText('Three').waitFor()
  failList = false
  advance('Four', 'New title')
  await button('Retry').click()
  await choice(4).waitFor()
  assert.equal(await choice(3).getAttribute('aria-checked'), 'true')
  failSnapshot = true
  await choice(1).click()
  await page.getByText(/Snapshot unavailable/).waitFor()
  assert.equal(await choice(3).getAttribute('aria-checked'), 'true')
  await main.getByText('Three').waitFor()
  failSnapshot = false
  await button('Retry').click()
  await main.getByText('One').waitFor()
  assert(await button('Edit from this version').isDisabled())
  await version(1).click()
  await choice(4).click()
  await main.getByText('Four').waitFor()
  await version(4).click()
  await choice(1).click()
  await main.getByText('One').waitFor()
  await go('a')
  await main.getByText('One').waitFor()
  assert.equal(writes.length, 0)
  await button('Edit from this version').click()
  await main.getByText(/From version 1, editing against version 4/).waitFor()
  assert.equal(await button(/^Reading( settings)?$/).count(), 0)
  await button('Preview').click()
  await main.getByText('One').waitFor()
  failBook = true
  await save()
  await page.getByText('Directory unavailable').waitFor()
  await version(5).waitFor()
  assert.deepEqual(writes, [{ title: 'Notes', markdown: 'One', base_version: 4 }])
  assert.equal(await menu.locator(`a[href="${path}"]`).count(), 1)
  failBook = false
  await button('Retry').click()
  await page.getByText('Directory unavailable').waitFor({ state: 'hidden' })
  assert.equal(writes.length, 1)

  // New-document intent exits without dropping unrelated query parameters.
  await page.goto(origin + path + '?edit=true&return=sample#top')
  await button('Cancel').click()
  await page.waitForURL(origin + path + '?return=sample#top')
  await page.reload()
  await button('Edit').click()
  await input.fill('Unsaved')
  advance('Six')
  await page.reload()
  await button('Read latest content').waitFor()
  assert.equal(await input.inputValue(), 'Unsaved')
  failDetail = true
  await button('Read latest content').click()
  await page.getByText('Detail unavailable').waitFor()
  const merge = button('Save reconciled content')
  assert(await merge.isDisabled())
  failDetail = false
  await button('Read latest content').click()
  await main.getByText('Six').waitFor()
  advance('Seven')
  await merge.click()
  await main.getByText('Six').waitFor({ state: 'hidden' })
  assert(await merge.isDisabled())
  assert.equal(await input.inputValue(), 'Unsaved')
  await button('Read latest content').click()
  await main.getByText('Seven').waitFor()
  await input.fill('Merged')
  await merge.click()
  await version(8).waitFor()
  assert.deepEqual(writes.map(w => w.base_version), [4, 6, 7])

  // A same-title late response must not replace another route's body or actions.
  await go('b')
  await main.getByText('Other document').waitFor()
  let release
  slowRead = new Promise(resolve => { release = resolve })
  const started = page.waitForRequest('**/documents/a')
  await go('a')
  await started
  await go('b')
  await main.getByText('Other document').waitFor()
  release()
  slowRead = null
  await version(1).click()
  await page.getByText('No earlier versions.').waitFor()
  await page.keyboard.press('Escape')
  await go('a')
  await version(8).waitFor()

  const draftKey = 'rinto:workset-document-draft:a'
  const large = 'B'.repeat(12000)
  for (const reload of [false, true]) {
    await button('Edit').click()
    await input.fill('A')
    await page.evaluate(() => {
      for (let n = 1024 * 1024; n >= 1024; n /= 2) {
        try { for (let i = 0; i < 20; i++) sessionStorage.setItem(`fill:${n}:${i}`, 'x'.repeat(n)) }
        catch (error) { if (error.name !== 'QuotaExceededError') throw error }
      }
    })
    await input.fill(large)
    await main.getByText(/cannot store this draft/).waitFor()
    assert.equal(await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)).markdown, draftKey), 'A')
    await go('b')
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    assert.equal(await input.inputValue(), large)
    archived = true
    failBook = true
    await save()
    await menu.getByText('Archived · Read only').waitFor()
    await page.getByText('Directory unavailable').waitFor()
    await main.getByText('Merged').waitFor()
    assert.equal(await input.count(), 0)
    const afterRefusal = writes.length
    failBook = false
    if (reload) {
      const dialogs = []
      page.once('dialog', async d => { dialogs.push(d.type()); await d.accept() })
      await page.reload()
      await menu.getByText('Archived · Read only').waitFor()
      assert.deepEqual(dialogs, [])
    } else {
      await button('Retry').click()
      await go('b')
      await main.getByText('Other document').waitFor()
    }
    await restore()
    assert.equal(await input.inputValue(), reload ? 'A' : large)
    assert.equal(writes.length, afterRefusal)
    await page.evaluate(() => { for (const key of Object.keys(sessionStorage)) if (key.startsWith('fill:')) sessionStorage.removeItem(key) })
    await button('Cancel').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
    await version(8).waitFor()
  }
  await button('Edit').click()
  await input.fill('One uncertain write')
  loseResponse = true
  await save()
  await button('Read latest content').waitFor()
  await button('Read latest content').click()
  await main.getByText('One uncertain write', { exact: true }).first().waitFor()
  assert.equal(writes.length, 6)
  assert.deepEqual(errors, [])
  console.log('PASS: AppShell history, recovery, merge, quota + archive + restore, actual reload, delayed reads and lost write response (mock HTTP)')
} catch (error) {
  if (page) console.error((await page.locator('body').innerText()).slice(0, 1200))
  throw error
} finally {
  await browser?.close()
  await server.close()
}
