// After pnpm build. Real workbench, fixture HTTP only. Set WORKSET_SCREENSHOTS for evidence.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const output = process.env.WORKSET_SCREENSHOTS
const sizes = [[568, 320], [740, 344], [320, 568], [390, 844], [640, 480], [641, 480], [900, 600], [1280, 800]]
const errors = []
let browser
try {
  if (output) await mkdir(output, { recursive: true })
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  for (const [width, height] of sizes) {
    for (const locale of height < 400 ? ['en-US', 'zh-CN'] : [width % 3 ? 'zh-CN' : 'en-US']) {
      if (process.env.WORKSET_WIDTH && width !== Number(process.env.WORKSET_WIDTH)) continue
      const zh = locale === 'zh-CN'
      const page = await browser.newPage({ viewport: { width, height }, locale, colorScheme: zh ? 'dark' : 'light', hasTouch: true })
      const label = `${width}-${locale}`
      page.setDefaultTimeout(8000)
      page.on('pageerror', error => errors.push(error.message))
      await page.routeWebSocket('**/socket/**', () => {})
      const title = zh ? '沿河步道 · 现场走查与路线建议' : 'Riverside trail · Field notes and route recommendations'
      const notes = zh ? '西侧入口已经开放。沿河岸步行，过人行桥后向右转。' : 'The west entrance is open. Follow the river and turn right after the footbridge.'
      const markdown = `# ${title}\n\n${notes}\n\n- ${notes}\n- ${notes}\n\n> ${notes}\n\n` +
        `| A | B | C | D |\n|---|---|---|---|\n| ${notes} | ${notes} | ${notes} | ${notes} |\n\n` +
        '```text\n' + 'abcdef'.repeat(80) + '\n```\n\n' + 'LongWord'.repeat(60) + `\n\n${notes}\n\n`.repeat(12)
      const date = '2026-11-30T12:00:00Z'
      const doc = { id: 'trail', workset_id: 'field', title, version: 3, inserted_at: date, updated_at: date, markdown }
      const path = '/worksets/field/documents/trail'
      await page.route('**/*', route => {
        const req = route.request()
        const url = new URL(req.url())
        if (url.origin !== origin) return route.abort()
        if (url.pathname === '/config.json') return route.fulfill({ json: { resourceLinkAllowedHosts: [] } })
        if (!url.pathname.startsWith('/api/v1/')) return route.continue()
        const endpoint = url.pathname.slice('/api/v1'.length)
        const send = data => route.fulfill({ json: { data } })
        if (req.method() !== 'GET' || endpoint.includes('/annotations')) errors.push(`${req.method()} ${endpoint}`)
        if (endpoint === '/worksets/field') return send({ id: 'field', title: zh ? '沿河步道' : 'Riverside trail', status: 'open',
          description: notes, archived_at: null, documents: [doc] })
        if (endpoint === path) return send(doc)
        return send([])
      })
      const shot = async name => {
        if (output) await page.screenshot({ path: join(output, `${label}-${name}.png`), animations: 'disabled' })
      }
      const toggle = page.locator('.workbench-panel-toggle')
      const reader = page.locator('main article')
      const settings = page.locator('footer').getByRole('button', { name: zh ? '阅读设置' : 'Reading', exact: true })
      const panel = page.getByRole('dialog', { name: zh ? '阅读设置' : 'Reading', exact: true })
      const tabs = panel.getByRole('tab')
      const menu = page.getByRole('menu')
      const choices = menu.getByRole('menuitemradio')
      const press = key => page.keyboard.press(key)
      const focus = locator => locator.and(page.locator(':focus')).waitFor()
      const visible = async locator => {
        const result = await locator.evaluate(async el => {
          await Promise.all(el.getAnimations({ subtree: false }).map(animation => animation.finished.catch(() => {})))
          const r = el.getBoundingClientRect()
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
          return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && el.contains(hit)
        })
        assert.ok(result, `${label}: ${locator} is cropped or covered`)
      }
      await page.goto(origin + path)
      await reader.getByRole('heading', { name: title }).waitFor()
      await shot('reader')
      if (width <= 640) await toggle.tap()
      await settings.tap()
      await panel.waitFor()
      assert.equal(await page.locator('main').getAttribute('inert'), null)
      await tabs.last().click()
      await press('Escape')
      await focus(settings)
      await press('Enter')
      await focus(tabs.last())
      await shot('code')
      await visible(tabs.nth(1))
      await visible(panel.getByRole('button', { name: zh ? '关闭' : 'Close' }))
      if (height < 400) {
        for (const [tab, index] of [[2, 1], [2, 0], [0, 0], [1, 0]]) {
          await tabs.nth(tab).click()
          const trigger = panel.locator('[aria-haspopup=menu]').nth(index)
          await trigger.scrollIntoViewIfNeeded()
          await trigger.press('Enter')
          await menu.waitFor()
          const count = await choices.count()
          if (tab !== 2) assert.equal(count, 8)
          await press('End')
          await focus(choices.last())
          await visible(choices.last())
          await press('Enter')
          await focus(trigger)
          await visible(trigger)
          await press('Enter')
          await focus(choices.last())
          assert.equal(await choices.last().getAttribute('aria-checked'), 'true')
          await press('Home')
          await focus(choices.first())
          await visible(choices.first())
          await press('Escape')
          await focus(trigger)
          for (const n of tab === 2 ? [Math.floor(count / 2)] : Array.from({ length: count }, (_, i) => i)) {
            await trigger.tap()
            const option = choices.nth(n)
            const name = await option.innerText()
            await option.tap()
            await focus(trigger)
            assert.equal(await trigger.innerText(), name)
          }
          await trigger.press('Enter')
          await menu.waitFor()
          await visible(menu)
          await page.mouse.click(12, 16)
          await focus(trigger)
        }
      }
      await tabs.nth(1).click()
      const slider = panel.getByRole('slider')
      await slider.press('Home')
      const fontSize = () => reader.evaluate(el => getComputedStyle(el).fontSize)
      assert.equal(await fontSize(), '12px')
      for (let i = 0; i < 7; i++) await press('ArrowRight')
      assert.equal(await fontSize(), '15.5px')
      await press('End')
      assert.equal(await fontSize(), '28px')
      await press('Escape')
      await focus(settings)
      await page.reload()
      await reader.waitFor()
      assert.equal(await fontSize(), '28px')
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
      console.log(`PASS ${label}`)
      await page.close()
    }
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await server.close()
}
