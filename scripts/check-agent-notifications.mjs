// Called by check-notification-settings.mjs with that suite's isolated HTTP fixtures.
import assert from 'node:assert/strict'

export async function checkAgentNotifications({ page, dialog, button, scope, name, target, rules, shot, source, bots, targets }) {
  const save = button('保存规则', dialog)
  const create = button('新建规则')
  const agent = scope(/Multica · Agent 通知/)
  const candidate = dialog.getByRole('checkbox', { name: /产品群/ })
  const registrations = []
  const targetsUrl = '**/api/v1/notifications/targets'
  await page.route(targetsUrl, (route) => {
    if (route.request().method() === 'GET') return route.fallback()
    registrations.push(route.request().postDataJSON())
    return route.fulfill({ status: 409, json: { error: { code: 'bot_not_ready' } } })
  })
  await create.click()
  await name.fill('Agent 报告')
  await scope(source.name).check()
  await agent.check()
  assert(!(await target.isChecked()))
  await save.click()
  await dialog.getByRole('alert').waitFor()
  await candidate.check()
  await scope('PMO').check()
  await scope(/需求状态变更/).check()
  await save.click()
  await dialog.getByText('需求事件仅支持持久化目标和出站 Webhook。请取消勾选飞书 Bot，或将其他事件的飞书通知拆到另一条规则。', { exact: true }).waitFor()
  assert.equal(registrations.length, 0)
  await scope('PMO').uncheck()
  await save.click()
  await dialog.getByText(/目标不可用或绑定已变更/).first().waitFor()
  assert.equal(registrations.length, 1)
  assert.equal(await name.inputValue(), 'Agent 报告')
  assert(await candidate.isChecked() && await agent.isChecked())
  await candidate.uncheck()
  await target.check()
  await scope('保存后启用').uncheck()
  await save.click()
  await dialog.waitFor({ state: 'hidden' })
  const saved = rules.find((rule) => rule.name === 'Agent 报告')
  assert.deepEqual(saved.inputs, [{ source_id: source.id, type: 'agent.notification' }])
  assert.deepEqual(saved.target_ids, ['a'])
  assert.equal(saved.enabled, false)
  await page.reload()
  await button('编辑规则 · Agent 报告').click()
  assert(await scope(source.name).isChecked() && await agent.isChecked() && await target.isChecked())
  assert(!(await scope('启用规则').isChecked()))
  await shot('desktop-agent-rule')
  const updateUrl = `**/api/v1/notifications/rules/${saved.id}`
  let writes = 0
  await page.route(updateUrl, route => {
    writes++
    return route.fulfill({ status: 503, json: { error: { code: 'unavailable' } } })
  })
  const verify = page.waitForRequest(r => r.method() === 'GET' && r.url().endsWith('/notifications/rules'))
  await save.click()
  await verify
  await dialog.waitFor({ state: 'hidden' })
  await page.getByText(/操作结果不明/).waitFor()
  assert.equal(writes, 1)
  await page.unroute(updateUrl)
  await button('编辑规则 · Agent 报告').click()
  let lost = 0
  await page.route(updateUrl, route => {
    lost++
    Object.assign(saved, route.request().postDataJSON())
    return route.abort()
  })
  await name.fill('响应丢失')
  const reloaded = page.waitForResponse(r => r.request().method() === 'GET' && r.url().endsWith('/notifications/rules'))
  await save.click()
  await reloaded
  await button('编辑规则 · 响应丢失').click()
  assert.equal(lost, 1)
  await page.unroute(updateUrl)
  await name.fill('Agent 报告')
  assert.equal(await scope(/阶段性对话完成/).count(), 0)
  await scope(/Gitea · 工作流结束/).check()
  await scope('启用规则').check()
  await save.click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(saved.inputs.map((input) => input.type), ['agent.notification', 'gitea.workflow_run.completed'])
  assert(saved.enabled)
  await page.unroute(targetsUrl)

  // Resolve C first. A stale second binding must not discard C, send a
  // partial rule, or register C again after refreshing the target list.
  const extra = { ...bots[0], id: 'C', name: '测试群' }
  bots.push(extra)
  const partial = []
  await page.route(targetsUrl, route => {
    if (route.request().method() === 'GET') return route.fallback()
    const { bot_id } = route.request().postDataJSON()
    partial.push(bot_id)
    const bot = bots.find(b => b.id === bot_id)
    if (bot_id === 'B') {
      bot.binding_version++
      return route.fulfill({ status: 409, json: { error: { code: 'stale_binding' } } })
    }
    const row = { id: 'resolved-C', channel: 'feishu', bot_id, binding_version: bot.binding_version, name: bot.name, ready: true }
    targets.push(row)
    return route.fulfill({ status: 201, json: row })
  })
  await create.click()
  await name.fill('部分登记')
  await scope(source.name).check()
  await agent.check()
  await scope(/测试群/).check()
  await candidate.check()
  const before = rules.length
  await save.dblclick()
  const expired = scope(/binding:B:2/)
  await expired.waitFor()
  assert(await expired.isChecked())
  assert(!(await candidate.isChecked()))
  assert(await scope(/测试群/).isChecked())
  assert.equal(rules.length, before)
  await expired.click()
  await expired.waitFor({ state: 'detached' })
  await save.click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(partial, ['C', 'B'])
  assert.equal(rules.length, before + 1)
  assert.deepEqual(rules.at(-1).target_ids, ['resolved-C'])
  await page.unroute(targetsUrl)

  const botsUrl = '**/api/v1/notify/bots'
  await page.route(botsUrl, (route) => route.fulfill({ json: { bots: [] } }))
  await page.route(targetsUrl, (route) => route.fulfill({ json: { targets: [] } }))
  await page.reload()
  await create.click()
  await scope(source.name).check()
  await agent.check()
  await dialog.getByText(/暂无就绪的飞书 Bot/).waitFor()
  page.once('dialog', (prompt) => prompt.dismiss())
  await button('管理输出目标', dialog).click()
  assert(await agent.isChecked())
  page.once('dialog', (prompt) => prompt.accept())
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.unroute(targetsUrl)
  await page.unroute(botsUrl)

  const a = '6b1f0c2e-7d3a-4c1e-9a5b-2f0d8e4c1a77'
  const b = '6b1f0c2e-7d3a-4c1e-9a5b-2f0d8e4c1a78'
  const event = {
    source: 'multica', type: 'agent.notification', event_id: 'example-cleanup-001',
    payload: { card: { schema: '2.0', body: { elements: [
      { tag: 'markdown', content: '**清理清单** <img src=x> [URL](https://example.test)' },
      { tag: 'button', behaviors: [{ type: 'open_url', default_url: `https://sandbox.example/${'x'.repeat(160)}`, pc_url: '' }] },
    ] } } },
  }
  const report = {
    inbound_webhook_id: source.id, inbound_webhook_name: source.name, source: 'external/multica',
    type: event.type, event_id: event.event_id, original_event_id: event.event_id,
    receipt_id: a, accepted_at: '2026-12-13T08:00:00Z', approval_sync: null,
    processing: { state: 'no_match', reason: null, next_attempt_at: null }, deliveries: [], accepted_event: event,
  }
  const calls = []
  const receiptUrl = '**/api/v1/notifications/receipts/*'
  const rulesUrl = '**/api/v1/notifications/rules'
  let mode = 'empty', release, gate
  await page.route(rulesUrl, async (route) => {
    if (mode === 'loading') await gate
    if (mode === 'error') return route.fulfill({ status: 503, json: {} })
    return route.fulfill({ json: { rules: [] } })
  })
  let respond = (route) => route.fulfill({ json: report })
  await page.route(receiptUrl, (route) => {
    assert.equal(route.request().method(), 'GET')
    calls.push(route.request().url().split('/').at(-1))
    return respond(route)
  })
  const opener = button('按回执 ID 查询')
  const input = dialog.getByRole('textbox', { name: '回执 ID' })
  const original = dialog.locator('pre')
  async function query(id) {
    const changed = await input.inputValue() !== id
    await input.fill(id)
    if (changed) assert.equal(await original.count(), 0)
    await input.press('Enter')
  }
  async function close() {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement.textContent === '按回执 ID 查询')
  }
  await page.reload()
  await opener.press('Enter')
  await input.waitFor()
  assert(await input.evaluate((el) => document.activeElement === el))
  await input.press('Enter')
  await dialog.getByText(/请输入有效的回执 ID/).waitFor()
  await query('not-a-uuid')
  await dialog.getByText(/请输入有效的回执 ID/).waitFor()
  await query(` ${a} `)
  await dialog.getByText('未匹配规则，未发送').waitFor()
  assert.deepEqual(calls, [a])
  assert.deepEqual(JSON.parse(await original.textContent()), event)
  assert.equal(await dialog.locator('a,img').count(), 0)
  await shot('desktop-agent-no-match')
  for (const [state, label] of [['pending', '处理中'], ['retrying', '重试中'], ['failed', '失败']]) {
    report.processing.state = state
    await button('刷新', dialog).click()
    await dialog.getByText(label, { exact: true }).waitFor()
    assert.equal(await dialog.getByText(/未匹配规则/).count(), 0)
    assert.deepEqual(JSON.parse(await original.textContent()), event)
  }
  report.processing.state = 'matched'
  report.deliveries = ['succeeded', 'failed', 'unconfirmed', 'stopped', 'unconfirmed_no_active_job', 'retrying'].map((state, i) => ({
    state, attempts: 1, reason: i === 1 ? 'feishu_rejected' : null, delivery_id: `d-${i}`, target_id: `target-${i}`,
    rule_id: null, version_id: `v-${i}`, channel: 'feishu', uncertain: i === 2, next_attempt_at: i === 5 ? report.accepted_at : null,
  }))
  await button('刷新', dialog).click()
  await dialog.getByText('feishu_rejected').waitFor()
  for (const text of ['成功', '失败', '未确认', '已停止', '未确认（无活动任务）', '重试中'])
    await dialog.getByText(text, { exact: true }).waitFor()
  assert.equal(await dialog.getByText(/下次尝试/).count(), 1)
  assert.deepEqual(JSON.parse(await original.textContent()), event)
  await shot('desktop-agent-mixed')
  for (const accepted_event of [null, undefined]) {
    respond = (route) => route.fulfill({ json: { ...report, receipt_id: b, accepted_event } })
    await query(b)
    await dialog.getByText('此事件不提供原文').waitFor()
    assert.equal(await original.count(), 0)
    respond = (route) => route.fulfill({ json: report })
    await query(a)
    await original.waitFor()
  }
  for (const [status, hint] of [[401, /请检查 PMO 访问凭据/], [404, /请核对回执 ID/], [503, /查询失败/], [0, /查询失败/]]) {
    respond = (route) => status ? route.fulfill({ status, json: {} }) : route.abort()
    await query(b)
    await dialog.getByText(hint).waitFor()
    assert.equal(await input.inputValue(), b)
    assert.equal(await original.count(), 0)
    respond = (route) => route.fulfill({ json: { ...report, receipt_id: b } })
    await button('重新查询', dialog).click()
    await original.waitFor()
  }
  // A late response must not restore the previous event after switching IDs.
  // Hold one decoded response even after the underlying request has completed.
  await page.evaluate((id) => {
    const fetch = window.fetch
    window.fetch = async (...args) => {
      const response = await fetch(...args)
      if (String(args[0]).endsWith('/receipts/' + id)) {
        const data = await response.json()
        response.json = () => new Promise((resolve) => {
          window.releaseReceipt = () => resolve(data)
        })
      }
      return response
    }
  }, a)
  const start = calls.length
  respond = (route) => route.fulfill({ json: report })
  await query(a)
  await page.waitForFunction(() => !!window.releaseReceipt)
  await input.press('Enter')
  respond = (route) => route.fulfill({ json: { ...report, receipt_id: b, accepted_event: null } })
  await query(b)
  await dialog.getByText('此事件不提供原文').waitFor()
  await page.evaluate(() => {
    window.releaseReceipt()
    return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  assert.deepEqual(calls.slice(start), [a, b])
  assert.equal(await original.count(), 0)
  await close()
  respond = (route) => route.fulfill({ json: report })
  for (mode of ['loading', 'error']) {
    gate = new Promise((resolve) => { release = resolve })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    if (mode === 'error') await page.getByRole('main').getByRole('alert').waitFor()
    assert(await create.isDisabled())
    await opener.click()
    assert.equal(await input.inputValue(), '')
    await query(a)
    await original.waitFor()
    assert(await original.evaluate((el) => el.clientWidth >= el.scrollWidth))
    assert(await dialog.evaluate((el) => el.clientWidth >= el.scrollWidth))
    await original.scrollIntoViewIfNeeded()
    await shot(`mobile-agent-${mode}`)
    await close()
    release()
  }
  await page.unroute(rulesUrl)
  await page.unroute(receiptUrl)
  await page.setViewportSize({ width: 1440, height: 1000 })
}
