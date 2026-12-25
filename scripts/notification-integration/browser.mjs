// Invoked by sandbox.exs. Notification responses and writes are never intercepted.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import samples from './agent-events.json' with { type: 'json' }
import { checkRecovery } from './recovery.mjs'
import { checkRuleSaveError } from './rule-save.mjs'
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
  const recovery = phase === 'recover' ? JSON.parse(process.env.SANDBOX_RECEIPTS) : null
  const width = recovery?.width ?? 1440
  const page = await browser.newPage({
    locale: width === 320 ? 'en-US' : 'zh-CN',
    viewport: { width, height: width === 1440 ? 1000 : 844 },
  })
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
  const selectSection = async (name) => {
    if (page.viewportSize().width <= 640) await btn('显示上下文面板').click()
    await page.getByRole('navigation', { name: '通知系统' }).getByRole('link', { name, exact: true }).click()
  }
  async function shot(name) {
    if (process.env.SCREENSHOT_DIR) {
      mkdirSync(process.env.SCREENSHOT_DIR, { recursive: true })
      await page.screenshot({
        path: join(process.env.SCREENSHOT_DIR, `live-${name}.png`),
        animations: 'disabled',
      })
    }
  }
  const checkbox = (name, group = dialog) => group.getByRole('checkbox', { name })
  const inboundName = '沙箱接收入口'
  const copy = async (name, url) => {
    await btn(`复制地址：${name}`, card(name)).click()
    await card(name).getByText('已复制接收地址。').waitFor()
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), url)
  }
  const addSource = async name => {
    await btn('新建 Webhook 来源').click()
    await dialog.getByRole('textbox', { name: '来源名称' }).fill(name)
    const created = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/inbound-webhooks'))
    await btn('创建来源', dialog).click()
    const response = await created
    assert.equal(response.status(), 201)
    assert.deepEqual(response.request().postDataJSON(), { name })
    const source = await response.json()
    assert.match(source.id, /^[a-f0-9-]{36}$/)
    assert.equal(source.url, backend + '/webhooks/' + source.id)
    await dialog.waitFor({ state: 'hidden' })
    return source
  }
  const writable = inputs => inputs.map(({ source_id, type }) => ({ source_id, type }))
  async function create(name, targetNames, enabled = true) {
    await btn('新建规则').click()
    await dialog.getByRole('textbox', { name: '规则名称' }).fill(name)
    await checkbox(inboundName).check()
    await checkbox(/Multica · Agent 通知/).check()
    for (const n of targetNames) await dialog.getByRole('checkbox', { name: new RegExp(n) }).check()
    if (!enabled) await dialog.getByRole('checkbox', { name: '保存后启用' }).uncheck()
    await btn('保存规则', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    await card(name).waitFor()
  }
  await page.goto(`${origin}/notifications`)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  if (recovery) {
    const other = await browser.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${process.env.SANDBOX_ACTOR_TOKEN}` } })
    await checkRecovery({ page, other: other.request, backend, shot, ...recovery })
    await other.close()
  } else if (phase === 'stored-pmo') {
    const row = card('Stored')
    const types = ['fact.created', 'habit.created', 'skill.created', 'skill.updated', 'skill.source_review_needed']
    for (const type of types) await row.getByText('PMO · ' + type, { exact: true }).waitFor()
    for (const enabled of [false, true]) {
      const patch = page.waitForResponse(r => r.request().method() === 'PATCH')
      await row.getByRole('switch').click()
      const response = await patch
      assert.equal(response.status(), 200)
      assert.deepEqual(response.request().postDataJSON(), { enabled })
      await row.getByRole('switch', { checked: enabled }).waitFor()
    }
    await btn('编辑规则 · Stored').click()
    const old = type => checkbox(new RegExp(type))
    for (const type of types) assert(await old(type).isChecked())
    const writes = []
    page.on('request', req => {
      if (req.method() === 'PUT') writes.push(req.postDataJSON())
    })
    await btn('保存规则', dialog).click()
    await dialog.getByText(/此 PMO 事件仅保留原订阅/).waitFor()
    await shot('stored-pmo')
    assert.equal(writes.length, 0)
    for (const type of types) {
      await old(type).click()
      await old(type).waitFor({ state: 'detached' })
    }
    await btn('保存规则', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(writes.length, 1)
    assert.deepEqual(writes[0].inputs, [{ source_id: null, type: 'document.created' }])
  } else if (phase === 'source') {
    await selectSection('输入来源')
    const source = await addSource(inboundName)
    await page.reload()
    await copy(inboundName, source.url)
    console.log('COPIED ' + JSON.stringify([source.url]))
  } else if (phase === 'agent-configure' || phase === 'agent-results') {
    const receipts = JSON.parse(process.env.SANDBOX_RECEIPTS)
    const ruleName = 'Agent 沙箱通知'
    const lookup = async (state, expected, label) => {
      await btn('按回执 ID 查询').click()
      const input = dialog.getByRole('textbox', { name: '回执 ID' })
      await input.fill(receipts[state])
      const response = page.waitForResponse((r) => r.url().endsWith('/receipts/' + receipts[state]))
      await input.press('Enter')
      const result = await response
      assert.equal(result.status(), 200)
      assert.deepEqual((await result.json()).accepted_event, expected)
      await dialog.getByText(label, { exact: true }).waitFor()
      assert.deepEqual(JSON.parse(await dialog.locator('pre').textContent()), expected)
      assert.equal(await dialog.getByRole('link').count(), 0)
      await shot('agent-' + state)
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
    }
    if (phase === 'agent-configure') {
      await lookup('no_match', samples.minimal, '未匹配规则，未发送')
      await btn('新建规则').click()
      await dialog.getByRole('textbox', { name: '规则名称' }).fill(ruleName)
      await checkbox(inboundName).check()
      await checkbox('Agent 通知').check()
      await checkbox(/Sandbox Bot/).check()
      const saved = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/notifications/rules'))
      await btn('保存规则', dialog).click()
      const response = await saved
      assert.equal(response.status(), 201)
      const rule = await response.json()
      assert.deepEqual(rule.inputs, [{ source_id: receipts.source, source: 'external/multica', type: 'agent.notification' }])
      assert.deepEqual(response.request().postDataJSON(), {
        name: ruleName, inputs: writable(rule.inputs), target_ids: rule.target_ids, enabled: true,
      })
      await page.reload()
      await btn('编辑规则 · ' + ruleName).click()
      assert(await checkbox('Agent 通知').isChecked() && await checkbox('启用规则').isChecked())
      assert(await checkbox(/Sandbox Bot/).isChecked())
      await shot('agent-rule')
      await checkRuleSaveError({ page, dialog, shot })
      assert(await checkbox('Agent 通知').isChecked() && await checkbox(/Sandbox Bot/).isChecked())
      const retried = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/rules/' + rule.id))
      await btn('保存规则', dialog).click()
      assert.equal((await retried).status(), 200)
      await dialog.waitFor({ state: 'hidden' })
    } else {
      await lookup('succeeded', { ...samples.link, event_id: 'sandbox-succeeded' }, '成功')
      await page.setViewportSize({ width: 390, height: 844 })
      await lookup('failed', { ...samples.minimal, event_id: 'sandbox-failed' }, '失败')
      await btn('查看发送历史 ›', card(ruleName)).click()
      for (const summary of ['0 / 1 个目标成功', '1 / 1 个目标成功']) {
        const entry = page.locator('details').filter({ hasText: summary })
        await entry.locator('summary').click()
        await entry.getByText('#1', { exact: true }).waitFor()
      }
    }
  } else if (phase === 'delete-resources') {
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
    await selectSection('输入来源')
    await checkDelete('来源', 'inbound-webhooks', '备用来源')
    await checkDelete('来源', 'inbound-webhooks', '构建来源', { rule_selections: 1, receipts: 1 })
    await selectSection('输出目标')
    await checkDelete('目标', 'targets', '备用接收器')
    await checkDelete('目标', 'targets', '构建接收器', { rule_selections: 1, deliveries: 1, tests: 1 })
    await checkDelete('目标', 'targets', '飞书示例（绑定版本 1）')
    await btn('删除 Bot：飞书示例').waitFor()
    assert(await page.getByRole('main').evaluate(el => el.scrollWidth <= el.clientWidth))
  } else if (phase === 'gitea-configure') {
    await selectSection('输入来源')
    const same = '同名 CI'
    const sources = [await addSource(same), await addSource(same)]
    const sourceNames = sources.map(({ id }) => same + ' · ' + id)
    assert.notEqual(sources[0].id, sources[1].id)
    const [choices, otherChoices] = sourceNames.map(name => dialog.getByRole('group', { name, exact: true }))
    const eventChoice = (group, name) => checkbox(new RegExp(name), group)
    await page.reload()
    for (const [i, name] of sourceNames.entries()) await copy(name, sources[i].url)
    await shot('gitea-sources')
    await selectSection('输出目标')
    for (const [name, path] of [['研发接收器', 'dev'], ['测试接收器', 'qa']]) {
      await btn('添加 Webhook').click()
      await dialog.getByRole('textbox', { name: '目标名称' }).fill(name)
      await dialog.getByRole('textbox', { name: 'Webhook 地址' }).fill(`${receiver}/${path}`)
      await btn('保存目标', dialog).click()
      await dialog.waitFor({ state: 'hidden' })
      await page.getByRole('heading', { name, exact: true }).waitFor()
    }
    await selectSection('通知规则')
    const routing = [
      ['A 开始 → 研发', '工作流开始', ['研发接收器']],
      ['A 结束 → 研发和测试', '工作流结束', ['研发接收器', '测试接收器']],
      ['A Agent → 测试', 'Agent 通知', ['测试接收器']],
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
      for (const [, other] of routing) if (other !== event) assert(!(await eventChoice(choices, other).isChecked()))
      assert.equal(await eventChoice(otherChoices, event).count(), 0)
      for (const targetName of targetNames) assert(await dialog.getByRole('checkbox', { name: new RegExp(targetName) }).isChecked())
      if (i === 1) await shot('gitea-editor')
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
    }
    await selectSection('输入来源')
    const c = await addSource('新增 C')
    await copy(c.name, c.url)
    console.log('COPIED ' + JSON.stringify([...sources, c].map(s => s.url)))
  } else if (phase === 'replace-old' || phase === 'extend-rule') {
    const { a, b, prior, rule } = JSON.parse(process.env.SANDBOX_RECEIPTS)
    const scope = id => '同名 CI · ' + id
    const group = id => dialog.getByRole('group', { name: scope(id), exact: true })
    const start = id => checkbox(/工作流开始/, group(id))
    const replacing = phase === 'replace-old'
    await btn('编辑规则 · 旧范围').click()
    if (replacing) {
      assert.equal(await dialog.getByRole('checkbox', { checked: true }).count(), 0)
      await checkbox(scope(a)).check()
      await start(a).check()
      await checkbox(/研发接收器/).check()
      await checkbox('启用规则').check()
    } else {
      assert(await start(a).isChecked())
      assert(!(await checkbox(scope(b)).isChecked()))
      await checkbox(scope(b)).check()
      await start(b).check()
      await checkbox(/Agent 通知/, group(a)).check()
      await checkbox(/测试接收器/).check()
    }
    const saved = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/rules/' + rule))
    await btn('保存规则', dialog).click()
    if (replacing) {
      await btn('返回编辑').click()
      await btn('保存规则', dialog).click()
      await shot('legacy-replacement')
      await btn('确认移除并保存').click()
    }
    const response = await saved
    assert.equal(response.status(), 200)
    const row = await response.json()
    assert.deepEqual(row.retired_inputs, [])
    assert.equal(row.inputs.length, replacing ? 1 : 3)
    assert.equal(row.target_ids.length, replacing ? 1 : 2)
    assert.deepEqual(response.request().postDataJSON().inputs, writable(response.request().postDataJSON().inputs))
    await dialog.waitFor({ state: 'hidden' })
    await page.reload()
    if (replacing) {
      await btn('查看发送历史 ›', card('旧范围')).click()
      await page.locator('section').getByText(scope(a) + ' · Gitea · 工作流开始', { exact: true }).waitFor()
      const entry = page.locator('details')
      await entry.locator('summary').click()
      await entry.getByText(scope(b), { exact: true }).waitFor()
      await entry.getByText(prior, { exact: true }).waitFor()
      await shot('current-a-history-b')
    } else {
      await btn('编辑规则 · 旧范围').click()
      assert(await start(a).isChecked() && await start(b).isChecked())
      assert(await checkbox(/Agent 通知/, group(a)).isChecked())
      assert(!(await checkbox(/Agent 通知/, group(b)).isChecked()))
      assert(!(await checkbox('新增 C').isChecked()))
      await shot('multi-input')
    }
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
    await selectSection('输出目标')
    await btn('添加 Webhook').click()
    await dialog.getByRole('textbox', { name: '目标名称' }).fill('工单接收器')
    await dialog.getByRole('textbox', { name: 'Webhook 地址' }).fill(`${receiver}/events`)
    await btn('保存目标', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    await btn('测试 Webhook').click()
    await page.getByText(/HTTP 204/).waitFor()
    await selectSection('通知规则')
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
    await selectSection('通知规则')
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
    await btn('按回执 ID 查询').click()
    const input = dialog.getByRole('textbox', { name: '回执 ID' })
    await input.fill(JSON.parse(process.env.SANDBOX_RECEIPTS).agent)
    await input.press('Enter')
    assert.deepEqual(JSON.parse(await dialog.locator('pre').textContent()), samples.minimal)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await card('仅发 Bot').getByText('全部成功').waitFor()
    // The newly ready B was not added to existing rules. It can be selected explicitly.
    await btn('编辑规则 · 同步到两个目标').click()
    assert(!(await dialog.getByRole('checkbox', { name: /Bot B/ }).isChecked()))
    await page.keyboard.press('Escape')
    await create('备用规则', ['Bot B'], false)
    await btn('查看发送历史 ›', card('仅发 Bot')).click()
    await page.locator('summary').click()
    assert.equal(await btn('仅重试此目标').count(), 0)
    await page.locator('summary').getByText('1 / 1 个目标成功', { exact: true }).waitFor()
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
    await page.locator('summary').getByText('2 / 2 个目标成功', { exact: true }).waitFor()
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
    await page.locator('summary').getByText('2 / 2 个目标成功', { exact: true }).waitFor()
    await page.locator('details').getByText('Bot A', { exact: true }).waitFor()
  } else if (phase === 'delete-blockers') {
    await card('仅发 Bot').getByRole('switch').click()
    await card('仅发 Bot').getByText('已停用', { exact: true }).waitFor()
    const headers = { Authorization: `Bearer ${process.env.SANDBOX_ACTOR_TOKEN}` }
    const rulesRoot = `${backend}/api/v1/notifications/rules`
    const { rules } = await (await page.request.get(rulesRoot, { headers })).json()
    const original = rules.find((r) => r.name === '仅发 Bot')
    await selectSection('输出目标')
    await btn('删除 Bot：Bot A').focus()
    await page.keyboard.press('Enter')
    await dialog.getByText('仅发 Bot', { exact: true }).waitFor()
    await dialog.getByText('已停用', { exact: true }).waitFor()
    assert.equal(await btn('删除 Bot', dialog).count(), 0)
    await shot('bot-delete-references')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })

    await selectSection('通知规则')
    await btn('编辑规则 · 仅发 Bot').click()
    await dialog.getByRole('checkbox', { name: /Bot A/ }).uncheck()
    await dialog.getByRole('checkbox', { name: /工单接收器/ }).check()
    await btn('保存规则', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    const { rules: updated } = await (await page.request.get(rulesRoot, { headers })).json()
    const saved = updated.find((r) => r.id === original.id)
    await selectSection('输出目标')
    await btn('删除 Bot：Bot A').click()

    // Simulate a concurrent edit after the confirmation opens. Verify the real combined 409.
    const setTargets = async ({ name, enabled, inputs, target_ids }) =>
      assert.equal(
        (
          await page.request.put(`${rulesRoot}/${original.id}`, {
            headers,
            data: { name, enabled, inputs: writable(inputs), target_ids },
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
    await selectSection('输出目标')
    await btn('删除 Bot：Bot A').click()
    await shot('mobile-bot-delete-confirm')
    await btn('删除 Bot', dialog).click()
    await page.getByText('已从 PMO 删除「Bot A」。', { exact: true }).waitFor()
    await card('Bot A').waitFor({ state: 'hidden' })
    await card('Bot B').waitFor()
    await page.waitForFunction(() => document.activeElement?.textContent?.includes('添加飞书 Bot'))
    assert(await page.locator('main').evaluate((e) => e.scrollWidth <= e.clientWidth))
    await selectSection('通知规则')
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
