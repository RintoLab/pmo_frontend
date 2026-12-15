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
    for (const locale of height < 400 || width === 320 ? ['en-US', 'zh-CN'] : [width === 390 || width === 900 ? 'en-US' : 'zh-CN']) {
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
      const revisions = [3, 2, 1].map(version => ({
        id: `r${version}`, document_id: doc.id, inserted_at: date, version,
        markdown: version === 3 ? markdown : `Notes ${version}`, title: version === 1 ? 'Walk' : title,
      }))
      let archived = false
      const path = '/worksets/field/documents/trail'
      await page.route('**/*', route => {
        const req = route.request()
        const url = new URL(req.url())
        if (url.origin !== origin) return route.abort()
        if (url.pathname === '/config.json') return route.fulfill({ json: { resourceLinkAllowedHosts: [] } })
        if (!url.pathname.startsWith('/api/v1/')) return route.continue()
        const endpoint = url.pathname.slice('/api/v1'.length)
        const send = data => route.fulfill({ json: { data } })
        if (endpoint === path && req.method() === 'PATCH') {
          const input = req.postDataJSON()
          assert.ok(!archived)
          assert.equal(input.base_version, doc.version)
          doc.version++
          doc.markdown = input.markdown
          revisions.unshift({ ...revisions[0], id: `r${doc.version}`, version: doc.version, markdown: doc.markdown })
          return send(doc)
        }
        if (endpoint === path + '/revisions') return send(revisions.map(({ markdown: _markdown, ...row }) => row))
        if (endpoint.startsWith(path + '/revisions/')) return send(revisions.find(r => endpoint.endsWith('/' + r.id)))
        if (req.method() !== 'GET' || endpoint.includes('/annotations')) errors.push(`${req.method()} ${endpoint}`)
        if (endpoint === '/worksets/field') return send({ id: 'field', title: zh ? '沿河步道' : 'Riverside trail', status: 'open',
          description: notes, archived_at: archived ? date : null, documents: [doc] })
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
      assert.equal(await reader.getByRole('heading', { name: title }).count(), 1)
      assert.ok((await reader.boundingBox()).width <= 760)
      await shot('reader')
      await checkVersions({ page, toggle, reader, settings, press, focus, visible, shot, zh, width, height })
      assert.equal(doc.version, 5)
      const scroll = async () => reader.evaluate(el => el.parentElement.scrollTop)
      await reader.evaluate(el => { el.parentElement.scrollTop = 150 })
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
          if (width <= 640) assert.ok((await trigger.boundingBox()).height >= 44)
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
      assert.ok(await scroll() > 0, 'Changing reader preferences must not scroll back to the beginning')
      archived = true
      await page.reload()
      await reader.waitFor()
      assert.equal(await fontSize(), '28px')
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
      assert.ok(await reader.evaluate(el => el.scrollWidth <= el.clientWidth))
      assert.equal(doc.version, 5)
      if (width === 320) {
        await toggle.tap()
        const actions = page.locator('[data-document-actions]')
        assert.equal(await actions.getByRole('button').count(), 1)
        await actions.getByRole('button').tap()
        await focus(choices.first())
        await press('End')
        await focus(choices.last())
        await press('Enter')
        await reader.getByText('Notes 1').waitFor()
        // The inner menu unmounts before its animated popover finishes closing.
        await menu.waitFor({ state: 'hidden' })
        await page.getByRole('dialog').waitFor({ state: 'hidden' })
        const status = page.locator('.workbench-trail-status')
        assert.equal(await status.innerText(), zh ? '旧版 1 · 只读' : 'Older v1 · Read only')
        await shot('archived')
        await visible(status)
      }
      console.log(`PASS ${label}`)
      await page.close()
    }
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await server.close()
}

async function checkVersions({ page, toggle, reader, settings, press, focus, visible, shot, zh, width, height }) {
  const desktop = width > 640
  const dialog = page.getByRole('dialog')
  const directory = page.locator('.workset-context')
  const button = (cn, en) => directory.getByRole('button', { name: zh ? cn : en, exact: true })
  const version = n => directory.getByRole('button', { name: new RegExp((zh ? '版本 ' : 'Version ') + n + ' ·') })
  const open = async () => {
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.tap()
    await directory.waitFor()
    assert.equal(await directory.locator('a[aria-current=page]').count(), 1)
  }
  const input = page.locator('main textarea')
  const region = page.getByRole('main').getByRole('region').first()
  for (const n of [3, 4]) {
    await open()
    await visible(version(n))
    await button('编辑', 'Edit').tap()
    await focus(page.locator('main input').first())
    await input.fill(await input.inputValue() + '\n\nRevision ' + (n + 1))
    assert.equal(await settings.count(), 0)
    if (!desktop) {
      assert.equal(await toggle.getAttribute('aria-label'), zh ? '编辑操作' : 'Edit actions')
      await visible(page.locator('.workbench-trail-status'))
      if (n === 3) await shot('dirty')
    }
    await open()
    if (n === 3) {
      await button('预览', 'Preview').tap()
      await focus(page.locator('main [data-preview]'))
      await open()
      await button('返回编辑', 'Return to editing').tap()
      await focus(input)
      await open()
      await shot('editing')
      const cancel = button('取消', 'Cancel')
      await cancel.press('Enter')
      await dialog.waitFor()
      await press('Tab')
      assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)))
      await press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      await focus(cancel)
    }
    await button('保存', 'Save').tap()
    await reader.getByText('Revision ' + (n + 1), { exact: true }).waitFor()
    await focus(region)
  }
  const choices = page.getByRole('menuitemradio')
  const menu = page.getByRole('menu')
  const old = page.locator('.workbench-trail-status')
  await open()
  await version(5).press('Enter')
  await focus(choices.first())
  await press('End')
  await focus(choices.last())
  await press('Enter')
  await reader.getByText('Notes 1').waitFor()
  await menu.waitFor({ state: 'hidden' })
  await focus(region)
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await shot('old')
  await visible(old)
  await open()
  await version(1).press('Enter')
  await focus(choices.last())
  await shot('versions')
  await visible(page.getByRole('dialog'))
  assert.equal(await choices.last().getAttribute('aria-checked'), 'true')
  await visible(choices.last())
  const fits = await choices.last().evaluate(row => {
    const dialog = row.closest('[role=dialog]').getBoundingClientRect()
    const r = row.getBoundingClientRect()
    return r.top >= dialog.top && r.bottom <= dialog.bottom
  })
  assert.ok(fits, 'Checked row must be fully visible without scrolling after reopen')
  await press('ArrowUp')
  await focus(choices.nth(3))
  await press('ArrowDown')
  await focus(choices.last())
  await press('Escape')
  await focus(version(1))
  if (!desktop) {
    await press('Escape')
    await focus(toggle)
    await open()
  }
  await version(1).press('Enter')
  await focus(choices.last())
  await press('Home')
  await focus(choices.first())
  await press('Enter')
  await reader.getByText('Revision 5', { exact: true }).waitFor()
  await menu.waitFor({ state: 'hidden' })
  await focus(region)
  assert.equal(await old.count(), 0)
  if (width === 641) {
    await version(5).press('Enter')
    await focus(choices.first())
    const snapshot = '**/documents/trail/revisions/r1'
    const pending = page.waitForRequest(snapshot)
    const release = Promise.withResolvers()
    await page.route(snapshot, async route => {
      await release.promise
      await route.fallback()
    }, { times: 1 })
    await choices.last().click()
    await pending
    await page.setViewportSize({ width: 640, height })
    await menu.waitFor({ state: 'hidden' })
    release.resolve()
    await focus(toggle)
    await reader.getByText('Revision 5', { exact: true }).waitFor()
    await page.setViewportSize({ width, height })
    await directory.waitFor()
  }
  await open()
  await button('编辑', 'Edit').tap()
  await focus(page.locator('main input').first())
  await input.fill('discard me')
  await open()
  if (width === 320 || width === 568) {
    await page.route('**/documents/trail', route => route.fulfill({
      status: 409, json: { error: 'stale_review_document', message: 'Concurrent edit' },
    }), { times: 1 })
    await button('保存', 'Save').tap()
    const compare = button('读取最新内容', 'Read latest content')
    const merge = button('保存合并后的内容', 'Save reconciled content')
    await compare.waitFor()
    await visible(compare)
    assert.ok(await merge.isDisabled())
    await shot('conflict')
    await compare.tap()
    await focus(input)
    assert.equal(await input.inputValue(), 'discard me')
    await open()
    assert.ok(await merge.isEnabled())
  }
  await button('取消', 'Cancel').tap()
  await dialog.getByRole('button', { name: zh ? '确认' : 'Confirm', exact: true }).tap()
  await reader.getByText('Revision 5', { exact: true }).waitFor()
  await focus(region)
}
