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
const viewports = [[1440, 900], [641, 844], [640, 844], [390, 844], [1440, 900]]
let browser

try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US', colorScheme: 'light' })
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/config.json') return route.fulfill({ json: { resourceLinkAllowedHosts: [] } })
    if (url.pathname.startsWith('/api/v1/')) return route.fulfill({ json: { data: [] } })
    return route.continue()
  })
  await page.goto(`${origin}/settings/profile`)
  await page.getByRole('heading', { name: 'Profile', exact: true }).waitFor()
  const home = page.locator('.workbench-activity').getByRole('link', { name: 'Home', exact: true })
  const badge = home.getByText('PM', { exact: true })
  const title = page.locator('.workbench-short-path:visible').getByText('Settings', { exact: true })
  const topbar = page.locator('.workbench-topbar').filter({ has: title })
  const bounds = async locator => {
    const box = await locator.boundingBox()
    assert.ok(box, `Expected ${locator} to be visible`)
    return box
  }
  const measurements = []

  if (screenshotDir) await mkdir(screenshotDir, { recursive: true })
  for (const [width, height] of viewports) {
    await page.setViewportSize({ width, height })
    const [left, right, pm, settings] = await Promise.all([home, topbar, badge, title].map(bounds))
    measurements.push({ width, height, rowHeight: right.height,
      leftBottom: left.y + left.height, rightBottom: right.y + right.height,
      pmCenter: pm.y + pm.height / 2, settingsCenter: settings.y + settings.height / 2 })
    if (screenshotDir && (width === 390 || width === 1440)) {
      await page.screenshot({ path: join(screenshotDir, `settings-topbar-${width}.png`), animations: 'disabled' })
    }
  }

  console.table(measurements)
  for (const { width, rowHeight, leftBottom, rightBottom, pmCenter, settingsCenter } of measurements) {
    assert.equal(leftBottom, rightBottom, `${width}px: left and right dividers must align`)
    assert.equal(pmCenter, settingsCenter, `${width}px: PM and Settings must have the same vertical center`)
    assert.equal(rowHeight, width <= 640 ? 44 : 36, `${width}px: top bar must retain its responsive height`)
  }
  console.log('Settings top bars stay aligned across a wide–narrow–wide resize.')
} finally {
  await browser?.close()
  await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()))
}
