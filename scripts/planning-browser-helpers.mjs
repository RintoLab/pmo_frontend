import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { once } from 'node:events'
import { chromium } from 'playwright-core'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createServer } from 'vite'

export async function planningServer(cache, proxyTarget) {
  // Vite treats port 0 as its default port. Bind an actual ephemeral listener, including Vite's development socket.
  const http = createHttpServer()
  const vite = await createServer({ configFile: false, cacheDir: `node_modules/.vite-${cache}`,
    plugins: [react(), tailwindcss()], resolve: { alias: { '@': resolve('src') } },
    server: { middlewareMode: true, hmr: false, ws: { server: http }, watch: null,
      ...(proxyTarget ? { proxy: { '/api': { target: proxyTarget, changeOrigin: true } } } : {}) } })
  http.on('request', vite.middlewares)
  return {
    async listen() { await once(http.listen(0, '127.0.0.1'), 'listening') },
    get url() { return `http://127.0.0.1:${http.address().port}/` },
    async close() {
      try {
        if (http.listening) await new Promise((resolve, reject) => http.close(error => error ? reject(error) : resolve()))
      } finally {
        await vite.close()
      }
    },
  }
}

export function launchChrome() {
  const executablePath = process.env.CHROME_PATH ?? [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium',
  ].find(existsSync)
  return chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' })
}

export async function makePage(browser, { width = 1440, height = 920, token = 'test-actor-token', timezoneId = 'UTC' } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, locale: 'en-US', timezoneId, reducedMotion: 'reduce' })
  page.setDefaultTimeout(20000)
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/config.json', route => route.fulfill({ json: { apiToken: token, resourceLinkAllowedHosts: [] } }))
  return page
}

export const button = (scope, name) => scope.getByRole('button', { name, exact: true })
export const railFor = page => page.locator('#workbench-context')
export const boardFor = page => page.locator('.planning-week-scroll')
export const pending = (page, id) => railFor(page).locator(`[data-requirement-id="${id}"]`)
export const dayFor = (page, day) => boardFor(page).locator(`[data-plan-date="${day}"]`)
export const scheduled = (scope, id) => scope.locator(`[data-scheduled-requirement-id="${id}"]`)

export async function screenshot(page, name) {
  const dir = process.env.PLANNING_SHOTS
  if (!dir) return
  await mkdir(dir, { recursive: true })
  await page.screenshot({ path: join(dir, `${name}.png`), animations: 'disabled' })
}

export function resultOf(page, id, method) {
  return page.waitForResponse(response => response.url().endsWith(`/requirements/${id}/schedule`) && response.request().method() === method)
}

export async function chooseDate(page, scope, label, day) {
  await button(scope, label).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Earliest start date').fill(day)
  await button(dialog, 'Confirm').click()
}
