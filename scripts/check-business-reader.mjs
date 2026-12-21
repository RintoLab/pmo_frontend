// Run: node scripts/check-business-reader.mjs (optional: WORKBENCH_SCREENSHOTS)
// Real workbench shell and controlled reader; no production routes, credentials or remote data.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const html = `<!doctype html><html lang="zh-CN"><meta name="viewport" content="width=device-width, initial-scale=1">
<div id="root"></div><script type="module" src="/scripts/fixtures/business-reader.jsx"></script></html>`
const server = await createServer({ mode: 'test', server: { host: '127.0.0.1', port: 0 }, plugins: [{
  name: 'business-reader-check', configureServer(vite) {
    vite.middlewares.use(async (req, res, next) => {
      if (req.url !== '/reader-check') return next()
      res.setHeader('Content-Type', 'text/html')
      res.end(await vite.transformIndexHtml(req.url, html))
    })
  },
}] })
const screenshots = process.env.WORKBENCH_SCREENSHOTS
let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ locale: 'zh-CN', reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => { errors.push(error.message); console.error(error) })
  page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()) })
  page.setDefaultTimeout(15000)
  const url = new URL('/reader-check', server.resolvedUrls.local[0])
  await page.routeWebSocket('**/socket/**', () => {})
  await page.route('**/*', route => {
    const request = route.request()
    const { origin, pathname } = new URL(request.url())
    if (origin !== url.origin || request.method() !== 'GET') {
      errors.push(`${request.method()} ${pathname}`)
      return route.abort()
    }
    if (pathname === '/config.json') return route.fulfill({ json: {} })
    if (pathname.startsWith('/api/')) return route.fulfill({ json: { data: [] } })
    return route.continue()
  })
  const capture = name => screenshots && page.screenshot({ path: join(screenshots, `${name}.png`) })
  const button = name => page.getByRole('button', { name, exact: true })
  const reader = page.locator('.business-reader')
  const rail = reader.getByRole('complementary')
  const body = reader.getByRole('region')
  const input = rail.getByRole('textbox', { name: 'Reply text' })
  const toggle = rail.getByRole('button', { name: /批注 · v2/ })
  const noOverflow = async () => {
    const overflow = await page.locator('main, .business-reader, .business-reader header, .business-panes, .business-panes > *, .business-discussion > *, [role="dialog"], [data-slot="dialog-body"]').evaluateAll(nodes =>
      nodes.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className))
    assert.deepEqual(overflow, [])
  }
  const focused = locator => locator.and(page.locator(':focus')).waitFor()
  let sample = 0
  const openPage = async (width, height = 820) => {
    await page.setViewportSize({ width, height })
    console.log('Reader width:', width)
    url.hash = String(++sample)
    await page.goto(url.href)
    await page.locator(`[data-sample="${url.hash}"]`).waitFor()
    await body.getByText(/末行保真/).waitFor()
    assert.ok((await body.innerText()).includes('甲🙂甲🙂'))
  }
  for (const width of [1366, 1280, 1279, 901, 900, 641, 640, 390, 320]) {
    await openPage(width)
    if (width >= 1280) {
      await button('回复').waitFor()
      assert.equal((await rail.boundingBox()).width, 336)
      assert.ok((await rail.boundingBox()).x > (await body.boundingBox()).x)
    } else {
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
      await button('选段批注').click()
      await button('回复').waitFor()
      assert.ok((await rail.boundingBox()).y > (await body.boundingBox()).y)
    }
    await noOverflow()
    if (width === 1366) await capture('reader-desktop')
    await rail.getByRole('button', { name: '甲🙂' }).click()
    assert.equal(await body.locator('output').textContent(), 'note')
    await body.evaluate(el => { el.scrollTop = el.scrollHeight })
    const scroll = await body.evaluate(el => el.scrollTop)
    assert.ok(scroll > 1000)
    await button('回复').click()
    await focused(input)
    assert.ok(await body.evaluate(el => el.scrollTop > 0), 'opening a reply must not reset the manuscript')
    await input.fill('回复内容保留')
    await noOverflow()
    if (width <= 640) {
      for (const control of [toggle, button('取消'), button('发送回复')]) {
        const box = await control.boundingBox()
        assert.ok(box.width >= 44 && box.height >= 44)
      }
      await body.evaluate(el => { el.scrollTop = 0 })
      if (width === 390) await capture('reply-mobile')
      // A shorter viewport is a layout stress test, not a real device keyboard.
      await page.setViewportSize({ width, height: 355 })
      await input.scrollIntoViewIfNeeded()
      await input.focus()
      await input.click({ trial: true })
      if (width === 320) await capture('reply-input-short')
      await page.keyboard.press('Tab')
      await focused(button('发送回复'))
      await button('发送回复').click({ trial: true })
      await noOverflow()
      if (width === 320) await capture('reply-short')
      await page.setViewportSize({ width, height: 820 })
    }
    await toggle.click()
    await input.waitFor({ state: 'hidden' })
    await body.getByRole('button', { name: /批注.*2/ }).click()
    await focused(input)
    assert.equal(await input.inputValue(), '回复内容保留')
    await button('取消').click()
    await focused(button('回复'))
    await button('Long title').click()
    await noOverflow()
    assert.equal((await reader.getByRole('heading').textContent()).length, 255)
    await button('完整标题').waitFor()
    if (width === 320) await capture('long-title')
    await button('完整标题').click()
    await button('收起').click()
  }
  // Constrain the actual reader even though the outer viewport is wide.
  await openPage(1366)
  await reader.evaluate(el => { el.style.width = '850px' })
  await rail.locator('[aria-expanded="false"]').waitFor()
  await button('选段批注').click()
  assert.ok((await rail.boundingBox()).y > (await body.boundingBox()).y)
  await openPage(390, 844)
  await button('附件').press('Enter')
  await page.getByRole('dialog', { name: 'Attachment' }).waitFor()
  await page.keyboard.press('Escape')
  await focused(button('附件'))
  assert.notEqual(await button('附件').evaluate(el => getComputedStyle(el).outlineStyle), 'none')
  await button('历史版本').click()
  const dialog = page.getByRole('dialog', { name: 'History' })
  await dialog.getByRole('region', { name: '修改前 · v2', exact: true }).waitFor()
  await dialog.getByRole('region', { name: '修改后 · v3', exact: true }).waitFor()
  assert.equal(await dialog.getByText('正文无变化').count(), 2)
  assert.equal(await dialog.locator('del').textContent(), '试用期与续费说明')
  assert.equal(await dialog.locator('ins').textContent(), '试用及续费规则')
  await button('Link change').click()
  await dialog.getByText('− 删除', { exact: true }).waitFor()
  await dialog.getByText('+ 新增', { exact: true }).waitFor()
  assert.equal(await dialog.locator('a').count(), 0)
  assert.ok((await dialog.innerText()).includes('[期限](#2)'))
  assert.ok((await dialog.innerText()).includes('[期限](#3)'))
  await page.addStyleTag({ content: '.business-modal { filter: grayscale(1) }' })
  await noOverflow()
  await capture('comparison-gray')
  await button('Lose one side').click()
  await dialog.getByRole('status').waitFor()
  assert.ok(!(await dialog.innerText()).includes('期限'))
  await page.keyboard.press('Escape')
  await focused(button('历史版本'))
  await button('历史版本').click()
  await button('Open version').click()
  await focused(reader.getByRole('heading'))
  await toggle.click()
  await button('Other revision').click()
  assert.equal(await input.count(), 0)
  await button('回复').click()
  await input.fill('must be cleared')
  await button('Deny').click()
  await rail.getByText('无权查看此版批注。').waitFor()
  assert.equal(await input.count(), 0)
  assert.ok(!/0 条|顾远|must be cleared/.test(await rail.ariaSnapshot()))
  assert.equal(await body.getByRole('button', { name: '批注', exact: true }).count(), 1)
  await button('Fail').click()
  await rail.getByText('批注读取失败。').waitFor()
  await button('Empty').click()
  await rail.getByText('还没有批注').waitFor()
  assert.match(await toggle.innerText(), /0/)
  assert.deepEqual(errors, [])
  console.log('Business reader passed: responsive rail, long source and title, reply focus and retention, no stale counts, modal focus and grayscale comparison.')
} finally {
  await browser?.close()
  await server.close()
}
