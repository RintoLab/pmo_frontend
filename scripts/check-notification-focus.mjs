// After pnpm build: node scripts/check-notification-focus.mjs
// Hold the read after a successful write so a fast fixture can't mask a lost focus return.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import management from './notification-integration/management.json' with { type: 'json' }

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const { SCREENSHOT_DIR, CHROME_PATH } = process.env
const errors = []
let browser
try {
  browser = await chromium.launch({ executablePath: CHROME_PATH })
  for (const [locale, width] of [['zh-CN', 1440], ['zh-CN', 390], ['en-US', 320]]) {
    const page = await browser.newPage({ locale, viewport: { width, height: width === 1440 ? 1000 : 844 } })
    page.setDefaultTimeout(4000)
    page.on('pageerror', e => errors.push(e.message))
    const zh = locale === 'zh-CN'
    const rules = []
    const writes = []
    let hold, failRead = false
    await page.route('**/*', async route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== origin) return route.abort()
      const send = (json, status = 200) => route.fulfill({ json, status })
      if (url.pathname === '/config.json') return send({ resourceLinkAllowedHosts: [] })
      if (!url.pathname.startsWith('/api/')) return route.continue()
      const path = url.pathname.replace('/api/v1', '')
      if (path === '/notifications/events') return send(management.catalog)
      if (path === '/notifications/targets') return send(management.targets)
      if (path === '/notifications/inbound-webhooks') return send(management.sources)
      if (path === '/notify/bots') return send({ bots: [] })
      if (path === '/notifications/rules' && request.method() === 'GET') {
        if (hold) await hold.promise
        if (failRead) {
          failRead = false
          return send(management.errors.unavailable, 503)
        }
        return send({ rules })
      }
      if (path === '/notifications/rules' || path === '/notifications/rules/focus') {
        const body = request.postDataJSON()
        writes.push(request.method())
        rules[0] = {
          ...body, id: 'focus', events: [], retired_inputs: [], latest: null,
          inputs: body.inputs.map(input => ({ ...input, source: 'external/gitea' })),
        }
        return send(rules[0], request.method() === 'POST' ? 201 : 200)
      }
      return send({ data: [] })
    })
    const main = page.getByRole('main')
    const dialog = page.getByRole('dialog')
    const header = main.locator('[tabindex="-1"]').filter({ has: page.getByRole('heading', { level: 1 }) })
    const button = name => page.getByRole('button', { name, exact: true })
    const create = button(zh ? '新建规则' : 'New rule')
    const edit = button(`${zh ? '编辑规则' : 'Edit rule'} · Focus`)
    const save = button(zh ? '保存规则' : 'Save rule')
    const search = main.getByRole('searchbox', { name: /搜索规则|Search rules/ })
    const focused = async (control, step) => {
      await control.and(page.locator(':focus')).waitFor()
      assert(await control.evaluate(el => {
        const box = el.getBoundingClientRect()
        return box.top >= 0 && box.bottom <= innerHeight && el.scrollWidth <= el.clientWidth + 1
      }), `${width} ${step}: clipped focus`)
      if (['created', 'edited', 'reread'].includes(step)) {
        assert(await control.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle === 'solid'),
          `${width} ${step}: expected a keyboard focus ring`)
      }
      if (SCREENSHOT_DIR) {
        mkdirSync(SCREENSHOT_DIR, { recursive: true })
        await page.screenshot({ path: join(SCREENSHOT_DIR, `${width}-${step}.png`), animations: 'disabled' })
      }
    }
    async function submit() {
      hold = Promise.withResolvers()
      await save.press('Enter')
      await dialog.waitFor({ state: 'hidden' })
      await create.and(page.locator(':disabled')).waitFor()
      await header.and(page.locator(':focus')).waitFor()
    }
    await page.goto(`${origin}/notifications`)
    await create.and(page.locator(':enabled')).waitFor()
    await create.press('Enter')
    await dialog.getByRole('textbox').fill('Focus')
    const b = management.sources.inbound_webhooks[1]
    await dialog.getByRole('checkbox', { name: new RegExp(b.id) }).check()
    await dialog.getByRole('checkbox', { name: /gitea.workflow_run.completed/ }).check()
    await dialog.getByRole('checkbox', { name: /Build/ }).check()
    await submit()
    hold.resolve()
    await focused(create, 'created')
    await page.keyboard.press('Tab')
    await focused(search, 'next-tab')

    await edit.press('Enter')
    await submit()
    hold.resolve()
    await focused(edit, 'edited')
    await page.keyboard.press('Tab')
    assert(await main.getByRole('article', { name: 'Focus' }).evaluate(el => el.contains(document.activeElement)))

    await edit.click()
    await button(zh ? '取消' : 'Cancel').click()
    await focused(edit, 'cancelled')
    await edit.press('Enter')
    await page.keyboard.press('Escape')
    await focused(edit, 'escape')

    await edit.click()
    await submit()
    await search.click()
    hold.resolve()
    await create.and(page.locator(':enabled')).waitFor()
    await focused(search, 'user-moved')

    await edit.press('Enter')
    failRead = true
    await submit()
    hold.resolve()
    const retry = main.getByRole('alert').getByRole('button')
    await retry.waitFor()
    assert(await create.isDisabled())
    await focused(header, 'read-failed')
    await retry.press('Enter')
    await focused(edit, 'reread')

    await search.fill('Focus')
    await edit.click()
    await dialog.getByRole('textbox').fill('No longer visible')
    await save.click()
    await dialog.waitFor({ state: 'hidden' })
    await create.and(page.locator(':enabled')).waitFor()
    assert.equal(await main.getByRole('article').count(), 0)
    await focused(header, 'filtered')
    assert.deepEqual(writes, ['POST', 'PUT', 'PUT', 'PUT', 'PUT'])
    console.log(`PASS ${locale} ${width}: create, edit, Tab, cancel, Escape, user move, failed read/retry, filtered row`)
    await page.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await server.close()
}
