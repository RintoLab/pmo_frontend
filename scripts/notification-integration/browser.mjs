// Invoked by sandbox.exs. Notification responses and writes are never intercepted.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
const [phase, backend, receiver] = process.argv.slice(2)
for (const origin of [backend, receiver]) assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 0, proxy: { '/api': backend } },
})
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(7000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (r) => {
    const u = new URL(r.request().url())
    if (u.origin !== origin) return r.abort()
    if (u.pathname === '/config.json')
      return r.fulfill({
        json: { apiToken: process.env.SANDBOX_ACTOR_TOKEN, resourceLinkAllowedHosts: [] },
      })
    // Unrelated navigation counters are not part of this sandbox.
    if (
      u.pathname.startsWith('/api/') &&
      !/^\/api\/v1\/(?:(notify|notifications)\/|publish_webhook_(rules|deliveries)(?:\/|$))/.test(u.pathname)
    )
      return r.fulfill({ json: { data: [] } })
    return r.continue()
  })
  const btn = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const card = (name) => page.getByRole('article', { name, exact: true })
  const dialog = page.getByRole('dialog')
  async function shot(name) {
    if (process.env.SCREENSHOT_DIR) {
      mkdirSync(process.env.SCREENSHOT_DIR, { recursive: true })
      await page.screenshot({
        path: join(process.env.SCREENSHOT_DIR, `live-${name}.png`),
        animations: 'disabled',
      })
    }
  }
  async function create(name, targetNames, enabled = true) {
    await btn('新建规则').click()
    await dialog.getByRole('textbox', { name: '规则名称' }).fill(name)
    await dialog.getByRole('checkbox', { name: 'Multica', exact: true }).check()
    await dialog.getByRole('checkbox', { name: /阶段性对话完成/ }).check()
    for (const n of targetNames) await dialog.getByRole('checkbox', { name: new RegExp(n) }).check()
    if (!enabled) await dialog.getByRole('checkbox', { name: '保存后启用' }).uncheck()
    await btn('保存规则', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    await card(name).waitFor()
  }
  await page.goto(`${origin}/notifications`)
  if (phase === 'delete-resources') {
    const deleteButton = (kind, name) => btn(`删除${kind}：${name}`)
    const deletions = []
    page.on('request', req => {
      if (req.method() === 'DELETE') deletions.push(req.url())
    })
    const checkDelete = async (kind, collection, name, blockers) => {
      const previous = deletions.length
      const opener = deleteButton(kind, name)
      await opener.click()
      await dialog.getByRole('heading', { name: `删除${kind}：${name}`, exact: true }).waitFor()
      await btn('取消', dialog).click()
      await dialog.waitFor({ state: 'hidden' })
      assert.equal(deletions.length, previous)
      await opener.click()
      const response = page.waitForResponse(res => res.request().method() === 'DELETE' &&
        new URL(res.url()).pathname.startsWith(`/api/v1/notifications/${collection}/`))
      await btn(`删除${kind}`, dialog).click()
      const result = await response
      assert.equal(deletions.length, previous + 1)
      assert.equal(result.status(), blockers ? 409 : 204)
      if (!blockers) {
        await dialog.waitFor({ state: 'hidden' })
        await opener.waitFor({ state: 'detached' })
      } else {
        const { error } = await result.json()
        assert.equal(error.code, 'notification_in_use')
        const labels = {
          rule_selections: '规则选择引用（含已停用规则）',
          receipts: '入站事件回执',
          deliveries: '在途或历史投递',
          tests: '已有测试记录的目标版本',
        }
        assert.deepEqual(
          Object.fromEntries(Object.entries(error.details.blockers).filter(([, count]) => count > 0)),
          blockers,
        )
        const alert = dialog.getByRole('alert')
        await alert.getByText('此对象仍有引用或历史记录，无法删除。', { exact: true }).waitFor()
        assert.deepEqual(await alert.getByRole('listitem').allTextContents(),
          Object.entries(blockers).map(([key, n]) => `${labels[key]}：${n}`))
        await shot(`delete-${collection}-conflict`)
        await btn('取消', dialog).click()
        await dialog.waitFor({ state: 'hidden' })
        await opener.waitFor()
      }
    }
    await checkDelete('规则', 'rules', '无历史的规则')
    await checkDelete('规则', 'rules', '已停用的构建规则', { deliveries: 1 })
    await btn('查看发送历史 ›', card('已停用的构建规则')).click()
    await page.getByText('1 / 1 个目标成功', { exact: true }).waitFor()
    await btn('← 返回通知规则').click()
    await page.setViewportSize({ width: 390, height: 844 })
    await btn('输入来源').click()
    await checkDelete('来源', 'inbound-webhooks', '备用来源')
    await checkDelete('来源', 'inbound-webhooks', '构建来源', { rule_selections: 1, receipts: 1 })
    await page.getByRole('button', { name: /输出目标/ }).click()
    await checkDelete('目标', 'targets', '备用接收器')
    await checkDelete('目标', 'targets', '构建接收器', { rule_selections: 1, deliveries: 1, tests: 1 })
    await checkDelete('目标', 'targets', '飞书示例（绑定版本 1）')
    await btn('删除 Bot：飞书示例').waitFor()
    assert(await page.getByRole('main').evaluate(el => el.scrollWidth <= el.clientWidth))
  } else if (phase === 'gitea-configure') {
    const sourceNames = ['前端仓库 CI', '后端仓库 CI']
    const choices = dialog.getByRole('group', { name: `${sourceNames[0]} · Gitea`, exact: true })
    const otherChoices = dialog.getByRole('group', { name: `${sourceNames[1]} · Gitea`, exact: true })
    const eventChoice = (group, name) => group.getByRole('checkbox', { name, exact: true })
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await btn('输入来源').click()
    const copy = async (name) => {
      await btn(`复制地址：${name}`, card(name)).click()
      await card(name).getByText('已复制接收地址。').waitFor()
      return page.evaluate(() => navigator.clipboard.readText())
    }
    const urls = []
    for (const name of sourceNames) {
      await btn('新建来源').click()
      await dialog.getByRole('textbox', { name: '来源名称' }).fill(name)
      await btn('创建来源', dialog).click()
      await dialog.waitFor({ state: 'hidden' })
      urls.push(await copy(name))
    }
    assert.notEqual(urls[0], urls[1])
    await shot('gitea-sources')
    await page.reload()
    for (const [i, name] of sourceNames.entries()) assert.equal(await copy(name), urls[i])
    await page.getByRole('button', { name: /输出目标/ }).click()
    for (const [name, path] of [['研发接收器', 'dev'], ['测试接收器', 'qa']]) {
      await btn('添加 Webhook').click()
      await dialog.getByRole('textbox', { name: '目标名称' }).fill(name)
      await dialog.getByRole('textbox', { name: 'Webhook 地址' }).fill(`${receiver}/${path}`)
      await btn('保存目标', dialog).click()
      await dialog.waitFor({ state: 'hidden' })
      await page.getByRole('heading', { name, exact: true }).waitFor()
    }
    await page.getByRole('button', { name: /通知规则/ }).click()
    const routing = [
      ['A 开始 → 研发', '工作流开始', ['研发接收器']],
      ['A 结束 → 研发和测试', '工作流结束', ['研发接收器', '测试接收器']],
    ]
    for (const [name, event, targetNames] of routing) {
      await btn('新建规则').click()
      await dialog.getByRole('textbox', { name: '规则名称' }).fill(name)
      await dialog.getByRole('checkbox', { name: sourceNames[0], exact: true }).check()
      await eventChoice(choices, event).check()
      for (const targetName of targetNames) await dialog.getByRole('checkbox', { name: new RegExp(targetName) }).check()
      await btn('保存规则', dialog).click()
      await dialog.waitFor({ state: 'hidden' })
      await card(name).waitFor()
    }
    await page.reload()
    for (const [i, [name, event, targetNames]] of routing.entries()) {
      await btn(`编辑规则 · ${name}`).click()
      assert(await eventChoice(choices, event).isChecked())
      assert(!(await eventChoice(choices, routing[1 - i][1]).isChecked()))
      assert.equal(await eventChoice(otherChoices, event).count(), 0)
      for (const targetName of targetNames) assert(await dialog.getByRole('checkbox', { name: new RegExp(targetName) }).isChecked())
      if (i === 1) await shot('gitea-editor')
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
    }
    console.log(`GITEA_COPY ${JSON.stringify(urls)}`)
  } else if (phase === 'gitea-history') {
    for (const [name, count, event] of [
      ['A 开始 → 研发', 1, '工作流开始'],
      ['A 结束 → 研发和测试', 2, '工作流结束'],
    ]) {
      await btn('查看发送历史 ›', card(name)).click()
      await page.getByText(`${count} / ${count} 个目标成功`).first().waitFor()
      const trigger = page.locator('details')
      assert.equal(await trigger.count(), 1)
      await trigger.getByText(event, { exact: true }).waitFor()
      await trigger.locator('summary').click()
      await trigger.getByText('研发接收器', { exact: true }).waitFor()
      assert.equal(await trigger.getByText('测试接收器', { exact: true }).count(), count === 1 ? 0 : 1)
      if (count === 2) await shot('gitea-history')
      await btn('← 返回通知规则').click()
    }
  } else if (phase === 'configure') {
    await page.getByRole('button', { name: /输出目标/ }).click()
    await btn('添加 Webhook').click()
    await dialog.getByRole('textbox', { name: '目标名称' }).fill('工单接收器')
    await dialog.getByRole('textbox', { name: 'Webhook 地址' }).fill(`${receiver}/events`)
    await btn('保存目标', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    await btn('测试 Webhook').click()
    await page.getByText(/HTTP 204/).waitFor()
    await page
      .getByRole('button', { name: /通知规则/ })
      .first()
      .click()
    await create('仅发 Bot', ['Bot A'])
    await create('同步到两个目标', ['Bot A', '工单接收器'])
    await btn('编辑规则 · 同步到两个目标').click()
    await dialog.getByRole('checkbox', { name: 'PMO', exact: true }).check()
    await dialog.getByRole('checkbox', { name: /文档发布/ }).check()
    await btn('保存规则', dialog).click()
    await dialog.getByText(/请先在「输出目标」停用/).waitFor()
    page.once('dialog', (d) => d.accept())
    await btn('管理输出目标', dialog).click()
    await btn('停用旧配置').click()
    await shot('legacy-retirement')
    await btn('停用旧配置', dialog).click()
    await page.getByText('旧发布订阅', { exact: true }).waitFor({ state: 'hidden' })
    await page
      .getByRole('button', { name: /通知规则/ })
      .first()
      .click()
    await btn('编辑规则 · 同步到两个目标').click()
    await dialog.getByRole('checkbox', { name: 'PMO', exact: true }).check()
    await dialog.getByRole('checkbox', { name: /文档发布/ }).check()
    await btn('保存规则', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    await page.reload()
    await card('同步到两个目标')
      .getByText(/文档发布/)
      .waitFor()
  } else if (phase === 'retry') {
    await card('同步到两个目标').getByText('部分失败').waitFor()
    await shot('rules')
    await card('仅发 Bot').getByText('全部成功').waitFor()
    // The newly ready B was not added to existing rules. It can be selected explicitly.
    await btn('编辑规则 · 同步到两个目标').click()
    assert(!(await dialog.getByRole('checkbox', { name: /Bot B/ }).isChecked()))
    await page.keyboard.press('Escape')
    await create('备用规则', ['Bot B'], false)
    await btn('查看发送历史 ›', card('仅发 Bot')).click()
    await page.locator('summary').click()
    assert.equal(await btn('仅重试此目标').count(), 0)
    await page.getByText('1 / 1 个目标成功').waitFor()
    await btn('← 返回通知规则').click()
    await btn('查看发送历史 ›', card('同步到两个目标')).click()
    await page.locator('summary').focus()
    await page.keyboard.press('Enter')
    await page.getByText('HTTP 400').waitFor()
    await shot('partial-history')
    assert.equal(await btn('仅重试此目标').count(), 1)
    await btn('仅重试此目标').click()
    await page.getByText(/已提交重试/).waitFor()
  } else if (phase === 'verify') {
    await page.setViewportSize({ width: 390, height: 844 })
    await card('同步到两个目标').getByText('全部成功').waitFor()
    await card('备用规则').getByText('已停用', { exact: true }).waitFor()
    await btn('查看发送历史 ›', card('同步到两个目标')).click()
    await page.locator('summary').click()
    await page.getByText('2 / 2 个目标成功').waitFor()
    await page.getByText('HTTP 400').waitFor()
    await page.getByText('HTTP 204').waitFor()
    await page.getByText('#2', { exact: true }).waitFor()
    assert.equal(await btn('仅重试此目标').count(), 0)
    assert(await page.locator('main').evaluate((e) => e.scrollWidth <= e.clientWidth))
    await page.getByText('#2', { exact: true }).scrollIntoViewIfNeeded()
    await shot('mobile-history')
    await btn('← 返回通知规则').click()
    await btn('编辑规则 · 仅发 Bot').click()
    await dialog.getByRole('checkbox', { name: /Bot A/ }).uncheck()
    await btn('保存规则', dialog).click()
    await dialog.getByText('至少选择一个输出目标。').waitFor()
    page.once('dialog', (d) => d.accept())
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await btn('编辑规则 · 同步到两个目标').click()
    await dialog.getByRole('checkbox', { name: /Bot A/ }).uncheck()
    await btn('保存规则', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    await page.reload()
    await card('同步到两个目标').getByText('发送到全部 1 个目标').waitFor()
    assert.equal(await card('同步到两个目标').getByText('Bot A', { exact: true }).count(), 0)
    await card('仅发 Bot').getByText('Bot A', { exact: true }).waitFor()
    await btn('查看发送历史 ›', card('同步到两个目标')).click()
    await page.locator('summary').click()
    await page.getByText('2 / 2 个目标成功').waitFor()
    await page.getByText('Bot A', { exact: true }).waitFor()
  } else if (phase === 'delete-blockers') {
    await card('仅发 Bot').getByRole('switch').click()
    await card('仅发 Bot').getByText('已停用', { exact: true }).waitFor()
    const headers = { Authorization: `Bearer ${process.env.SANDBOX_ACTOR_TOKEN}` }
    const rulesRoot = `${backend}/api/v1/notifications/rules`
    const { rules } = await (await page.request.get(rulesRoot, { headers })).json()
    const original = rules.find((r) => r.name === '仅发 Bot')
    await page.getByRole('button', { name: /输出目标/ }).click()
    await btn('删除 Bot：Bot A').focus()
    await page.keyboard.press('Enter')
    await dialog.getByText('仅发 Bot', { exact: true }).waitFor()
    await dialog.getByText('已停用', { exact: true }).waitFor()
    assert.equal(await btn('删除 Bot', dialog).count(), 0)
    await shot('bot-delete-references')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })

    await page
      .getByRole('button', { name: /通知规则/ })
      .first()
      .click()
    await btn('编辑规则 · 仅发 Bot').click()
    await dialog.getByRole('checkbox', { name: /Bot A/ }).uncheck()
    await dialog.getByRole('checkbox', { name: /工单接收器/ }).check()
    await btn('保存规则', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    const { rules: updated } = await (await page.request.get(rulesRoot, { headers })).json()
    const saved = updated.find((r) => r.id === original.id)
    await page.getByRole('button', { name: /输出目标/ }).click()
    await btn('删除 Bot：Bot A').click()

    // Simulate a concurrent edit after the confirmation opens. Verify the real combined 409.
    const setTargets = async ({ name, enabled, events, target_ids }) =>
      assert.equal(
        (
          await page.request.put(`${rulesRoot}/${original.id}`, {
            headers,
            data: { name, enabled, events, target_ids },
          })
        ).status(),
        200,
      )
    await setTargets(original)
    await btn('删除 Bot', dialog).click()
    await dialog.getByText('仅发 Bot', { exact: true }).waitFor()
    await dialog.getByText(/还有在途投递/).waitFor()
    assert.equal(await btn('删除 Bot', dialog).count(), 0)
    await setTargets(saved)
    await btn('关闭', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    await page.reload()
    await btn('删除 Bot：Bot A').click()
    await btn('删除 Bot', dialog).click()
    await dialog.getByText(/还有在途投递/).waitFor()
    assert.equal(await dialog.getByText('仅发 Bot', { exact: true }).count(), 0)
    await shot('bot-delete-in-flight')
  } else if (phase === 'delete-final') {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: /输出目标/ }).click()
    await btn('删除 Bot：Bot A').click()
    await shot('mobile-bot-delete-confirm')
    await btn('删除 Bot', dialog).click()
    await page.getByText('已从 PMO 删除「Bot A」。', { exact: true }).waitFor()
    await card('Bot A').waitFor({ state: 'hidden' })
    await card('Bot B').waitFor()
    await page.waitForFunction(() => document.activeElement?.textContent?.includes('添加飞书 Bot'))
    assert(await page.locator('main').evaluate((e) => e.scrollWidth <= e.clientWidth))
    await page
      .getByRole('button', { name: /通知规则/ })
      .first()
      .click()
    await btn('编辑规则 · 仅发 Bot').click()
    assert.equal(await dialog.getByRole('checkbox', { name: /Bot A/ }).count(), 0)
    await dialog.getByRole('checkbox', { name: /Bot B/ }).waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await btn('查看发送历史 ›', card('仅发 Bot')).click()
    const entry = page.locator('details').filter({ hasText: '0 / 1 个目标成功' })
    await entry.locator('summary').click()
    await entry.getByText('此飞书 Bot 不再是可用的输出目标。').waitFor()
    await entry.getByText('#1', { exact: true }).waitFor()
    assert.equal(await btn('仅重试此目标', entry).count(), 0)
    await entry.getByText('#1', { exact: true }).scrollIntoViewIfNeeded()
    await shot('mobile-retired-bot-history')
  } else throw new Error('Unexpected phase')
  assert.deepEqual(errors, [])
  console.log(`PASS ${phase}: Chromium → Phoenix ${new URL(backend).port} → disposable PostgreSQL`)
} finally {
  await browser?.close()
  await server.close()
}
