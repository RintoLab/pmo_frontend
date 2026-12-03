// Requires a disposable, authenticated backend on loopback and pnpm build. See deploy/sketchbook/README.md.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { createPreviewServer } from '../deploy/sketchbook/server.mjs'

const target = process.env.API_PROXY_TARGET
assert.match(target ?? '', /^http:\/\/127\.0\.0\.1:\d+$/, 'Use a disposable loopback backend only')
assert.ok(process.env.API_TOKEN, 'Sandbox actor token required')
const port = Number(process.env.WEB_PORT ?? 48173)
const origin = `http://127.0.0.1:${port}`
const runner = createPreviewServer(origin)
const headers = []
runner.on('request', req => headers.push(req.headers))
let web, browser
try {
  runner.listen(0, '127.0.0.1')
  await once(runner, 'listening')
  process.env.SKETCHBOOK_PREVIEW_ORIGIN = `http://localhost:${runner.address().port}`
  web = await preview({ mode: 'test', preview: { port, strictPort: true, host: '127.0.0.1' } })
  const api = async (path, input) => {
    const res = await fetch(`${target}/api/v1${path}`, { method: input ? 'POST' : 'GET', redirect: 'error',
      headers: { Authorization: `Bearer ${process.env.API_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(input) })
    assert.ok(res.ok, `${path}: ${res.status}`)
    return (await res.json()).data
  }
  const markdown = await readFile(new URL('./fixtures/workset-preview-demo.md', import.meta.url), 'utf8')
  const book = await api('/worksets', { title: 'Sketchbook acceptance', description: 'Local disposable fixture' })
  const doc = await api(`/worksets/${book.id}/documents`, { title: '今日工作台', markdown })
  const path = `/worksets/${book.id}/documents/${doc.id}`
  assert.equal((await api(path)).markdown, markdown)

  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ locale: 'en-US' })
  page.setDefaultTimeout(12000)
  await page.context().addCookies([{ name: 'test_session', value: 'pmo-only', url: origin, httpOnly: true }])
  await page.addInitScript(previewOrigin => {
    if (location.origin === previewOrigin) addEventListener('message', e => { window.testPreviewMessage = e.data }, { once: true })
  }, process.env.SKETCHBOOK_PREVIEW_ORIGIN)
  await page.goto(origin + path)
  const sketchbook = page.getByRole('region', { name: 'Sketchbook' })
  const evidence = process.env.SKETCHBOOK_EVIDENCE_DIR
  if (evidence) await mkdir(evidence, { recursive: true })
  const snapshot = name => evidence && sketchbook.screenshot({ path: join(evidence, `${name}.png`) })
  const a = sketchbook.getByRole('button', { name: 'A · 清单视图' })
  const b = sketchbook.getByRole('button', { name: 'B · 看板视图' })
  await a.waitFor()
  assert.equal(headers.length, 0, 'Opening a book must not contact the runner')
  const frame = sketchbook.frameLocator('iframe').frameLocator('iframe')
  const task = frame.getByRole('button', { name: '核对文案' })
  await a.click()
  await frame.getByText('已完成 0 / 2').waitFor()
  await task.click()
  await frame.getByText('已完成 1 / 2').waitFor()
  await snapshot('A-1')
  const message = await page.frame({ url: process.env.SKETCHBOOK_PREVIEW_ORIGIN + '/' }).evaluate(() => window.testPreviewMessage)
  assert.deepEqual(message, { type: 'sketchbook:render', html: markdown.split('```html title="A · 清单视图"\n')[1].split('\n```')[0] })
  assert.equal(await task.evaluate(() => window.origin), 'null')
  const denied = await task.evaluate(async (_, origin) => {
    const blocked = f => { try { f(); return false } catch { return true } }
    return [blocked(() => document.cookie), blocked(() => top.document), blocked(() => localStorage.length),
      await fetch(origin + '/config.json').then(() => false, () => true)]
  }, origin)
  assert.deepEqual(denied, [true, true, true, true])
  const first = page.frames().find(f => f.url() === 'about:srcdoc')
  assert.ok(first)
  await b.click()
  await frame.locator('#todo').getByText('核对文案').click()
  await frame.locator('#done').getByText('核对文案').waitFor()
  assert.ok(first.isDetached())
  await snapshot('B-done')
  await a.click()
  await frame.getByText('已完成 0 / 2').waitFor()
  await snapshot('A-reset')
  assert.equal(page.url(), origin + path)
  // A renders before its mounted acknowledgement is accepted. Keep it open past the 10 s watchdog.
  await page.waitForTimeout(11_000)
  assert.equal(await sketchbook.getByRole('alert').count(), 0, 'A healthy preview must not time out')
  assert.equal(await sketchbook.locator('iframe').count(), 1, 'The acknowledged preview must stay mounted')
  await sketchbook.getByRole('button', { name: 'Close' }).click()
  assert.equal(await sketchbook.locator('iframe').count(), 0)
  assert.equal(headers.length, 3)
  assert.ok(headers.every(h => !h.cookie && !h.authorization && !h.referer))

  // The very same manuscript in the ordinary document library stays static.
  const ordinary = await api('/documents', { title: 'Ordinary Markdown', markdown })
  await page.goto(`${origin}/documents/${ordinary.id}`)
  const staticFrame = page.frameLocator('iframe[sandbox=""]').first()
  await staticFrame.getByText('核对文案').click()
  await staticFrame.getByText('已完成 0 / 2').waitFor()
  assert.equal(await sketchbook.count(), 0)
  assert.equal(headers.length, 3)

  await page.route('**/config.json', async route => {
    const response = await route.fetch()
    const data = await response.json()
    delete data.sketchbookOrigin
    await route.fulfill({ json: data })
  })
  await page.goto(origin + path)
  await sketchbook.getByText(/Interactive preview is unavailable/).waitFor()
  assert.ok(await a.isDisabled())
  assert.equal(await sketchbook.locator('iframe').count(), 0)
  console.log(`Passed: persisted ${path}, A 0→1, B moves card, A resets, close destroys frame; opaque origin, no PMO credentials, static Markdown and unconfigured site.`)
} finally {
  await browser?.close()
  await web?.close()
  if (runner.listening) await new Promise(resolve => runner.close(resolve))
}
