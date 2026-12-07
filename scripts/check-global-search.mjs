// Run: node scripts/check-global-search.mjs (Playwright Chromium installed)
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({ mode: 'test', server: { host: '127.0.0.1', port: 0 } })
let browser
try {
  await server.listen()
  browser = await chromium.launch()
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  const origin = server.resolvedUrls.local[0].replace(/\/$/, '')
  const id = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c10'
  const uri = `rinto://document/${id}`
  await page.addInitScript(() => localStorage.setItem('pmo-locale', 'en-US'))
  await page.route('**/config.json', route => route.fulfill({ json: { apiToken: 'test', resourceLinkAllowedHosts: [new URL(origin).hostname] } }))
  await page.route('**/api/v1/**', route => route.fulfill({ status: 404, json: {} }))
  await page.route('**/api/v1/search?**', route => {
    const q = new URL(route.request().url()).searchParams
    assert.equal(q.get('q'), 'hello'); assert.equal(q.get('type'), 'document')
    return route.fulfill({ json: { data: [{ uri, title: 'Found document' }] } })
  })
  await page.route('**/references/resolve', route => {
    assert.deepEqual(route.request().postDataJSON(), { uris: [uri] })
    return route.fulfill({ json: { data: [{ uri, type: 'document', state: 'ok' }] } })
  })
  await page.route(`**/references/target/document/${id}`, route => route.fulfill({ json: { target_path: `/documents/${id}` } }))
  await page.goto(`${origin}/worksets`)
  await page.locator('#workset-keyword').waitFor({ state: 'attached' })
  await page.keyboard.press('Meta+k')
  const dialog = page.getByRole('dialog', { name: 'Global search' })
  const input = dialog.getByRole('textbox')
  await input.fill('hello'); await input.press('Enter')
  await dialog.getByRole('button', { name: 'Found document' }).click()
  await page.waitForURL(`**/documents/${id}`)
  await page.keyboard.press('Control+k')
  await dialog.getByLabel(/Global shortcut/).selectOption('Shift+K')
  await page.goto(`${origin}/settings/profile`)
  await page.locator('#root main').first().waitFor({ state: 'attached' })
  await page.keyboard.press('Control+Shift+k')
  await input.fill(`https://foreign.example/r/document/${id}`); await input.press('Enter')
  await dialog.getByText(/Cannot open this address/).waitFor()
  await input.fill(`${origin}/r/document/${id}`); await input.press('Enter')
  await page.waitForURL(`**/documents/${id}`)
  console.log('Global search navigation, resolution and persisted shortcut passed.')
} finally { await browser?.close(); await server.close() }
