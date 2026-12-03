// Run after pnpm build against a fresh, disposable deploy/dev backend (never a shared instance).
// Set PMO_DEV_INSTANCE, PMO_DEV_TOKEN and PMO_TEST_API=http://127.0.0.1:<mapped API port>.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const { PMO_TEST_API: target, PMO_DEV_INSTANCE: instance, PMO_DEV_TOKEN: token } = process.env
assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(target) && instance && token, 'Disposable loopback backend required')
const headers = { Authorization: `Bearer ${token}` }
const me = async () => {
  const res = await fetch(`${target}/api/v1/actors/me`, { headers, redirect: 'error' })
  assert.equal(res.status, 200)
  return (await res.json()).data
}
const original = await me()
assert.equal(original.name, `sandbox-${instance}`)
assert.equal(original.source, 'human')
assert.equal(original.avatar_url, null)
const portrait = 'https://avatars.example.test/owner.svg'
const server = await preview({ configFile: false, preview: {
  host: '127.0.0.1', port: 0, proxy: { '/api/v1/': { target, headers } },
} })
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ locale: 'en-US' })
  page.setDefaultTimeout(8000)
  await page.route('**/config.json', route => route.fulfill({ json: { resourceLinkAllowedHosts: [] } }))
  await page.route('https://avatars.example.test/**', route => {
    assert.equal(route.request().headers().referer, undefined)
    return route.request().url() === portrait
      ? route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle r="12"/></svg>' })
      : route.fulfill({ status: 404, body: '' })
  })
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/settings/profile`)
  const form = page.locator('form')
  const name = form.getByLabel('Display name')
  const bio = form.getByRole('textbox', { name: /^Bio/ })
  const url = form.getByLabel(/^Avatar URL/)
  const fallback = form.locator('svg.lucide-user')
  const save = async status => {
    const response = page.waitForResponse(res => res.url().endsWith(`/actors/${original.id}`) && res.request().method() === 'PATCH')
    await form.getByRole('button', { name: 'Save', exact: true }).click()
    assert.equal((await response).status(), status)
    await form.locator('input[type=url]:enabled').waitFor()
  }
  await fallback.waitFor()
  await name.fill('Sandbox owner')
  await bio.fill('Edited with the avatar')
  await url.fill(portrait)
  await save(200)
  await page.reload()
  await form.locator(`img[src="${portrait}"]`).waitFor()
  assert.equal(await name.inputValue(), 'Sandbox owner')
  assert.equal(await bio.inputValue(), 'Edited with the avatar')
  assert.equal(await url.inputValue(), portrait)
  assert.equal((await me()).avatar_url, portrait)

  await url.fill('ftp://example.test/invalid')
  await save(422)
  await form.getByText('must be an absolute HTTP or HTTPS URL without credentials', { exact: true }).waitFor()
  assert.equal((await me()).avatar_url, portrait)
  assert.equal(await url.inputValue(), 'ftp://example.test/invalid')
  await url.fill('https://avatars.example.test/broken')
  await save(200)
  await fallback.waitFor()
  await url.fill('')
  await save(200)
  await page.reload()
  await fallback.waitFor()
  assert.equal(await url.inputValue(), '')
  assert.equal((await me()).avatar_url, null)
  console.log('Profile verified against sandbox API: name, bio, save, reload, 422, broken image and clear.')
} finally {
  await browser?.close()
  await server.close()
  const { name, description, avatar_url } = original
  const restored = await fetch(`${target}/api/v1/actors/${original.id}`, {
    method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json' }, redirect: 'error',
    body: JSON.stringify({ name, description, avatar_url }),
  })
  assert.equal(restored.status, 200)
}
