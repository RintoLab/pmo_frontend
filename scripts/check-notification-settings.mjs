// UI interaction contract, not proof of server-side delivery. After pnpm build:
// SCREENSHOT_DIR=... node scripts/check-notification-settings.mjs
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import management from './notification-integration/management.json' with { type: 'json' }
import { checkAgentNotifications } from './check-agent-notifications.mjs'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const gitea = [
  { type: 'gitea.workflow_run.started', zh: '工作流开始', en: 'Workflow started', rule: '仅通知开始' },
  { type: 'gitea.workflow_run.completed', zh: '工作流结束', en: 'Workflow completed', rule: '仅通知结束' },
]
const pmoEvents = [
  ['document.created', '文档创建', 'Document created'],
  ['document.published', '文档发布', 'Document published'],
  ['requirement.status_changed', '需求状态变更', 'Requirement status changed'],
  ['fact.revision_proposed', '事实修订已提出', 'Fact revision proposed'],
  ['fact.revision_decided', '事实修订审批完成', 'Fact revision review completed'],
  ['fact.updated', '事实更新', 'Fact updated'],
  ['fact.exploration_requested', '已请求探索事实修订', 'Fact revision exploration requested'],
  ['fact.resource_exploration_requested', '已请求探索事实资源', 'Fact resource exploration requested'],
  ['habit.revision_proposed', '习惯修订已提出', 'Habit revision proposed'],
  ['habit.revision_decided', '习惯修订审批完成', 'Habit revision review completed'],
  ['habit.updated', '习惯更新', 'Habit updated'],
  ['habit.exploration_requested', '已请求探索习惯修订', 'Habit revision exploration requested'],
  ['habit.resource_exploration_requested', '已请求探索习惯资源', 'Habit resource exploration requested'],
]
const multicaEvents = [
  ['agent.notification', 'Agent 通知', 'Agent notification'],
]
const unknownType = 'fixture.event_with_an_unusually_long_unrecognized_identifier'
const pmoEvent = ([type]) => ({ source: 'pmo', type })
const events = [
  ...pmoEvents.slice(0, 2).map(pmoEvent),
  ...multicaEvents.map(([type]) => ({ source: 'external/multica', type })),
  ...gitea.map(({ type }) => ({ source: 'external/gitea', type })),
  ...pmoEvents.slice(2).map(pmoEvent),
  { source: 'external/fixture', type: unknownType },
]
let catalogMode = 'full', catalogGate
const inbound = []
const readRule = rule => {
  const inputs = (rule.inputs ?? rule.events.map(type => ({ source_id: null, type }))).map(i => ({
    ...i, source: events.find(e => e.type === i.type)?.source ?? 'pmo',
  }))
  return {
    ...rule, inputs, latest: rule.latest ?? null,
    retired_inputs: inputs.filter(i => i.source !== 'pmo' && i.source_id === null).map(({ source_id, type }) => ({ source_id, type })),
    events: inputs.filter(i => i.source === 'pmo').map(i => i.type),
  }
}
let failSource = true
const targets = [
  { id: 'a', channel: 'feishu', bot_id: 'A', binding_version: 1, name: '运维群', ready: true, enabled: true },
  { id: 'w', channel: 'webhook', name: '工单系统', host: 'hooks.example.test', ready: true, enabled: true },
]
const bots = [
  {
    id: 'A',
    name: '运维群',
    state: 'ready',
    binding_version: 1,
    test_id: 'fixture',
    error_code: null,
    challenge_expires_at: null,
  },
]
const trigger = {
  instance_id: 'trigger-1', rule_id: 'two',
  receipt_id: '00000000-0000-4000-8000-000000000005',
  inbound_webhook_id: null, inbound_webhook_name: null, original_event_id: null, event_id: 'publication-1',
  total: 2,
  succeeded: 1,
  state: 'partial_failure',
  ...events[1],
  triggered_at: '2026-11-28T09:24:00Z',
  deliveries: [
    { delivery_id: 'dA', target_id: 'a', channel: 'feishu', state: 'succeeded', attempts: 1 },
    {
      delivery_id: 'dW',
      target_id: 'w',
      channel: 'webhook',
      state: 'failed',
      reason: 'HTTP 503',
      attempts: 1,
    },
  ],
}
for (const row of trigger.deliveries) Object.assign(row, {
  rule_id: 'two', version_id: row.target_id, uncertain: false, reason: row.reason ?? null, next_attempt_at: null,
})
const rules = [
  { id: 'one', name: '阶段进展通知', events: [events[0].type], target_ids: ['a'], enabled: true },
  {
    id: 'two',
    name: '文档发布同步',
    events: [events[1].type],
    target_ids: ['a', 'w'],
    enabled: true,
    latest: trigger,
  },
]
let failSave = true,
  session,
  registered = false,
  retryCount = 0,
  ruleWrites = 0,
  binding = false
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      method = req.method()
    if (u.origin !== origin) return route.abort()
    const send = (json, status = 200) => route.fulfill({ json, status })
    if (u.pathname === '/config.json')
      return route.fulfill({
        json: { resourceLinkAllowedHosts: [] },
      })
    if (!u.pathname.startsWith('/api/')) return route.continue()
    const path = u.pathname.replace('/api/v1', '')
    if (path === '/notifications/events') {
      if (catalogMode === 'failed') return send({ error: { code: 'unavailable' } }, 503)
      if (catalogMode === 'pending-empty') await catalogGate
      return send({ events: catalogMode === 'pending-empty' ? [] : events })
    }
    if (path === '/notifications/inbound-webhooks' && method === 'GET') return send({ inbound_webhooks: inbound })
    if (path === '/notifications/inbound-webhooks' && method === 'POST') {
      const { name } = req.postDataJSON()
      assert.deepEqual(req.postDataJSON(), { name })
      if (failSource) {
        failSource = false
        return send({ error: { code: 'invalid_fields' } }, 422)
      }
      const id = `00000000-0000-4000-8000-00000000000${inbound.length + 1}`
      const path = `/webhooks/${id}`
      const row = { name, id, path, url: `https://sender-visible.example.test${path}`, supported_events: [...gitea.map(x => x.type), 'agent.notification'] }
      inbound.push(row)
      return send(row, 201)
    }
    if (path === '/notifications/targets' && method === 'GET') return send({ targets })
    if (path === '/notifications/rules' && method === 'GET') return send({ rules: rules.map(readRule) })
    if (path === '/notifications/rules' && method === 'POST') {
      if (failSave) {
        failSave = false
        return send({ error: { code: 'validation_error' } }, 422)
      }
      const row = { id: rules.length === 2 ? 'new' : `new-${rules.length}`, ...req.postDataJSON() }
      rules.push(row)
      ruleWrites++
      return send(readRule(row), 201)
    }
    if (path.startsWith('/notifications/rules/') && (method === 'PATCH' || method === 'PUT')) {
      const row = rules.find((r) => r.id === path.split('/').at(-1))
      Object.assign(row, req.postDataJSON())
      ruleWrites++
      return send(method === 'PATCH' ? { id: row.id, enabled: row.enabled } : readRule(row))
    }
    // Another rule matched the same event/target. Its delivery is a different server record.
    if (path === '/notifications/rules/new/history')
      return send({
        triggers: [
          {
            ...trigger,
            instance_id: 'trigger-new', rule_id: 'new',
            state: 'succeeded',
            total: 1,
            succeeded: 1,
            deliveries: [{ ...trigger.deliveries[0], delivery_id: 'new-A', rule_id: 'new' }],
          },
        ],
      })
    if (path === '/notifications/rules/two/history') return send({ triggers: [trigger] })
    if (path === '/notifications/rules/two/deliveries/dW/retry' && method === 'POST') {
      retryCount++
      Object.assign(trigger, { state: 'succeeded', succeeded: 2 })
      Object.assign(trigger.deliveries[1], { state: 'succeeded', attempts: 2, reason: null })
      return send({ delivery_id: 'dW', state: 'pending' }, 202)
    }
    if (path === '/notify/bots') return send({ bots })
    if (path === '/notify/registrations' && method === 'POST') {
      session = {
        id: 'sessionB',
        name: req.postDataJSON().name,
        state: 'pending',
        verification_url: 'https://open.feishu.cn/page/launcher?user_code=fixture',
        expires_at: new Date(Date.now() + 60000).toISOString(),
        poll_after: new Date().toISOString(),
      }
      return send(session, 201)
    }
    if (path === '/notify/registrations/sessionB')
      return send(registered ? { ...session, state: 'registered', bot_id: 'B' } : session)
    if (path === '/notify/bots/B/binding' && method === 'POST') {
      binding = true
      bots[1].challenge_expires_at = new Date(Date.now() + 60000).toISOString()
      return send({ code: 'fixture-only', expires_at: bots[1].challenge_expires_at })
    }
    if (path.startsWith('/notifications/') || path.startsWith('/notify/')) {
      errors.push(`Unexpected ${method} ${path}`)
      return send({}, 404)
    }
    return send({ data: [] })
  })
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const main = page.getByRole('main')
  const menu = page.getByRole('navigation', { name: '通知系统' })
  const trail = page.getByRole('navigation', { name: '工作台路径' })
  const section = name => menu.getByRole('link', { name, exact: true })
  const drawerOpen = button('显示上下文面板')
  const drawerClose = button('隐藏上下文面板')
  const fit = async () => assert(await main.evaluate(el => el.scrollWidth <= el.clientWidth))
  async function shot(name) {
    if (process.env.SCREENSHOT_DIR) {
      mkdirSync(process.env.SCREENSHOT_DIR, { recursive: true })
      await page.screenshot({ path: join(process.env.SCREENSHOT_DIR, name + '.png'), animations: 'disabled' })
    }
  }
  await page.goto(`${origin}/settings/profile`)
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '通知', exact: true }).click()
  const one = page.getByRole('article', { name: '阶段进展通知' }),
    two = page.getByRole('article', { name: '文档发布同步' })
  await page.waitForURL(`${origin}/notifications`)
  await main.getByRole('heading', { name: '通知规则', exact: true }).waitFor()
  await section('通知规则').waitFor()
  assert.equal(await section('通知规则').getAttribute('aria-current'), 'page')
  assert.deepEqual((await menu.getByRole('link').allTextContents()).map(text => text.replace(/\d+$/, '')), [
    '通知规则', '输入来源', '输出目标', '支持的事件',
  ])
  assert.equal(await main.getByRole('navigation').count(), 0)
  await drawerClose.click()
  await menu.waitFor({ state: 'hidden' })
  await drawerOpen.click()
  await menu.waitFor()
  await one.getByText('运维群', { exact: true }).waitFor()
  await two.getByText('工单系统', { exact: true }).waitFor()
  await two.getByText('运维群', { exact: true }).waitFor()
  await two.getByText('已启用', { exact: true }).waitFor()
  await two.getByText('部分失败', { exact: true }).waitFor()
  await shot('desktop-rules')
  const search = page.getByRole('searchbox')
  await search.fill('工单')
  assert.equal(await one.count(), 0)
  await search.fill('')
  const edit = button('编辑规则 · 文档发布同步')
  await edit.focus()
  await page.keyboard.press('Enter')
  await dialog.waitFor()
  assert.equal(await dialog.getByRole('checkbox', { checked: true }).count(), 5)
  await shot('desktop-editor')
  for (let i = 0; i < 13; i++) {
    await page.keyboard.press('Tab')
    assert(await dialog.evaluate((el) => el.contains(document.activeElement)))
  }
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await edit.evaluate((e) => e === document.activeElement), true)
  const create = button('新建规则')
  await create.click()
  await button('保存规则', dialog).click()
  await dialog.getByText('先选择至少一个来源。').waitFor()
  const scope = (name) => dialog.getByRole('checkbox', name instanceof RegExp ? { name } : { name, exact: true })
  const target = dialog.getByRole('checkbox', { name: /运维群/ })
  assert.equal(await scope(/文档创建/).count(), 0)
  assert(await target.isDisabled())
  await scope('PMO').check()
  assert(await target.isDisabled())
  await scope(/文档创建/).check()
  assert(await target.isEnabled())
  await scope('PMO').uncheck()
  assert.equal(await scope(/文档创建/).count(), 0)
  assert(await target.isDisabled())
  await scope('PMO').check()
  const name = dialog.getByRole('textbox', { name: '规则名称' })
  await name.fill('双输入通知')
  await dialog.getByRole('checkbox', { name: /文档创建/ }).focus()
  await page.keyboard.press('Space')
  await dialog.getByRole('checkbox', { name: /文档发布/ }).check()
  await dialog.getByRole('checkbox', { name: /运维群/ }).check()
  await button('保存规则', dialog).click()
  await dialog.getByText(/validation_error/).waitFor()
  assert.equal(await name.inputValue(), '双输入通知')
  await button('保存规则', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(rules[2].inputs, [{ source_id: null, type: events[0].type }, { source_id: null, type: events[1].type }])
  assert.deepEqual(rules[2].target_ids, ['a'])
  await two.getByRole('switch').click()
  await two.getByText('已停用', { exact: true }).waitFor()
  await two.getByText('部分失败', { exact: true }).waitFor()
  const listFilter = main.getByRole('combobox', { name: '全部状态' })
  const sort = main.getByRole('combobox', { name: '排序' })
  await search.fill('文档')
  await listFilter.selectOption('disabled')
  await sort.selectOption('name')
  const history = button('查看发送历史 ›', two)
  await history.press('Enter')
  await menu.waitFor({ state: 'hidden' })
  await trail.getByText('文档发布同步', { exact: true }).waitFor()
  assert(await main.getByRole('heading', { name: '文档发布同步 · 发送历史' }).evaluate(el => el === document.activeElement))
  await page.locator('summary').click()
  assert.equal(await button('仅重试此目标').count(), 1)
  await shot('desktop-history')
  // A rejection or a transport failure must re-read the delivery, not replay it.
  const retryUrl = '**/notifications/rules/two/deliveries/dW/retry'
  for (const rejected of [true, false]) {
    await page.route(retryUrl, route => rejected
      ? route.fulfill({ status: 409, json: management.errors.retry }) : route.abort(), { times: 1 })
    const refreshed = page.waitForResponse(r => r.url().includes('/notifications/rules/two/history?'))
    await button('仅重试此目标').click()
    await refreshed
    await page.getByText(rejected ? /此投递目前无法重试/ : /无法确认重试是否入队/).waitFor()
    assert.equal(retryCount, 0)
  }
  await button('仅重试此目标').click()
  await page.getByText('2 / 2 个目标成功').waitFor()
  assert.equal(retryCount, 1)
  assert.equal(trigger.deliveries[0].attempts, 1)
  await button('通知规则', trail).press('Enter')
  await history.waitFor()
  assert(await history.evaluate(el => el === document.activeElement))
  assert.equal(await search.inputValue(), '文档')
  assert.equal(await listFilter.inputValue(), 'disabled')
  assert.equal(await sort.inputValue(), 'name')
  await search.fill('')
  await listFilter.selectOption('all')
  await sort.selectOption('recent')
  await button('查看发送历史 ›', page.getByRole('article', { name: '双输入通知' })).click()
  await page.locator('summary').click()
  await page.getByText('1 / 1 个目标成功').waitFor()
  assert.equal(await button('仅重试此目标').count(), 0)
  await button('← 返回通知规则').click()
  await section('输入来源').click()
  await main.getByText('还没有 Webhook 接收来源', { exact: true }).waitFor()
  assert.equal(await main.getByText('阶段性对话完成', { exact: true }).count(), 0)
  assert.equal(await main.getByRole('table').count(), 0)
  await button('清除', page.getByRole('contentinfo')).click()
  await section('支持的事件').click()
  await page.waitForURL(`${origin}/notifications?tab=events`)
  const eventTable = name => main.getByRole('table', { name, exact: true })
  const unknownEvent = eventTable('external/fixture')
  async function checkCatalog(identifierHeader) {
    await eventTable('Gitea').getByRole('columnheader', { name: identifierHeader, exact: true }).waitFor()
    for (const [source, entries] of [
      ['PMO', pmoEvents],
      ['Multica', multicaEvents],
      ['Gitea', gitea.map(({ type, zh, en }) => [type, zh, en])],
    ]) {
      const actual = await eventTable(source).locator('tbody tr').evaluateAll(rows => rows.map(({ cells: [name, id] }) => [
        id.textContent,
        name.textContent,
        name.querySelector('[lang="zh-CN"]')?.textContent,
        name.querySelector('[lang="en-US"]')?.textContent,
      ]))
      assert.deepEqual(actual, entries.map(([type, zh, en]) => [type, `${zh}（${en}）`, zh, en]), source)
    }
    assert.deepEqual(await unknownEvent.getByRole('cell').allTextContents(), [unknownType, unknownType])
  }
  await checkCatalog('事件标识')
  assert.equal(await main.getByRole('button').count(), 0)
  assert.equal(await main.getByRole('checkbox').count(), 0)
  await shot('desktop-events')
  await section('输出目标').click()
  await main.getByRole('heading', { name: '输出目标', exact: true }).waitFor()
  await main.getByRole('heading', { name: '工单系统', exact: true }).waitFor()
  await shot('desktop-targets')
  await button('添加飞书 Bot').click()
  await dialog.getByRole('textbox', { name: 'Bot 名称' }).fill('产品群')
  await button('新建飞书 bot', dialog).click()
  await dialog.getByRole('img', { name: '飞书应用注册二维码' }).waitFor()
  await shot('desktop-bot')
  bots.push({ ...bots[0], id: 'B', name: '产品群', state: 'needs_binding', test_id: null })
  registered = true
  await button('获取绑定口令', dialog).click()
  await dialog.getByText('fixture-only').waitFor()
  assert(binding)
  Object.assign(bots[1], {
    state: 'testing',
    test_id: 'testB',
    binding_version: 2,
    challenge_expires_at: null,
  })
  await dialog.getByText('正在测试', { exact: true }).waitFor()
  Object.assign(bots[1], { state: 'ready' })
  // A ready bot is offered without pre-registering it as a target or subscribing it.
  await dialog.getByText('已就绪', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(ruleWrites, 2)
  assert.deepEqual(rules[1].target_ids, ['a', 'w'])
  await page.setViewportSize({ width: 390, height: 844 })
  await menu.waitFor({ state: 'hidden' })
  await drawerOpen.press('Enter')
  await menu.waitFor()
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  assert(await drawerOpen.evaluate(el => el === document.activeElement))
  await drawerOpen.press('Enter')
  await shot('mobile-menu')
  await section('支持的事件').press('Enter')
  await menu.waitFor({ state: 'hidden' })
  await unknownEvent.waitFor()
  await fit()
  await shot('mobile-events')
  await page.setViewportSize({ width: 320, height: 780 })
  await fit()
  await page.setViewportSize({ width: 390, height: 844 })
  await drawerOpen.press('Enter')
  await section('通知规则').press('Enter')
  await menu.waitFor({ state: 'hidden' })
  await two.waitFor()
  await shot('mobile-rules')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await edit.click()
  await dialog.getByRole('checkbox', { name: /产品群/ }).waitFor()
  assert(!(await dialog.getByRole('checkbox', { name: /产品群/ }).isChecked()))
  assert.equal(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth), true)
  await shot('mobile-editor')
  await dialog.getByRole('checkbox', { name: /运维群/ }).uncheck()
  await button('保存规则', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(rules[1].target_ids, ['w'])
  assert.deepEqual(rules[0].target_ids, ['a'])
  assert.equal(bots[0].state, 'ready')
  assert.equal(trigger.deliveries[0].attempts, 1)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  await shot('mobile-dark')

  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await section('输入来源').click()
  const sources = ['前端仓库 CI', '后端仓库 CI']
  const copy = async (sourceName) => {
    const card = page.getByRole('article', { name: sourceName, exact: true })
    await button(`复制地址：${sourceName}`, card).click()
    await card.getByText('已复制接收地址。').waitFor()
    return page.evaluate(() => navigator.clipboard.readText())
  }
  const newSource = button('新建 Webhook 来源')
  await newSource.click()
  assert.equal(await dialog.getByRole('textbox').count(), 1)
  assert.equal(await dialog.getByRole('combobox').count(), 0)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert(await newSource.evaluate((el) => document.activeElement === el))
  assert.equal(inbound.length, 0)
  const copied = []
  for (const source of sources) {
    await newSource.click()
    const sourceName = dialog.getByRole('textbox', { name: '来源名称' })
    await sourceName.fill(source)
    await button('创建来源', dialog).click()
    if (!copied.length) {
      await dialog.getByRole('alert').waitFor()
      assert.equal(await sourceName.inputValue(), source)
      await button('创建来源', dialog).click()
    }
    await dialog.waitFor({ state: 'hidden' })
    copied.push(await copy(source))
  }
  assert.deepEqual(copied, inbound.map((s) => s.url))
  assert.notEqual(copied[0], copied[1])
  assert.equal(await main.getByText(/Gitea · 工作流开始/).count(), 2)
  assert.equal(await main.getByText(/Multica · Agent 通知/).count(), 2)
  await shot('desktop-sources')
  await page.reload()
  for (const [i, source] of sources.entries()) assert.equal(await copy(source), copied[i])
  assert.equal(inbound.length, 2)
  await page.context().clearPermissions()
  await page.evaluate(() => Object.defineProperty(navigator.clipboard, 'writeText', { value: () => Promise.reject(new Error('test denied')) }))
  const aCard = page.getByRole('article', { name: sources[0], exact: true })
  await button(`复制地址：${sources[0]}`, aCard).click()
  await aCard.getByText(/请手动复制/).waitFor()
  const address = aCard.getByRole('group', { name: 'Webhook 接收地址' })
  assert.equal(await address.evaluate((el) => el.isContentEditable), false)
  assert.equal(await aCard.getByRole('textbox').count(), 0)
  assert.equal(await page.evaluate(() => window.getSelection()?.toString()), copied[0])
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await shot('mobile-sources')
  await page.keyboard.insertText('address cannot change')
  assert.equal(await address.textContent(), copied[0])
  assert.equal(inbound[0].url, copied[0])
  await page.setViewportSize({ width: 1440, height: 1000 })
  rules.push({ id: 'legacy', name: '旧规则', events: [gitea[0].type], target_ids: ['a'], enabled: false })
  await page.reload()
  await section('通知规则').click()
  const workflowChoice = (scope, label) => dialog.getByRole('group', { name: scope, exact: true }).getByRole('checkbox', { name: new RegExp(label) })
  for (const [i, event] of gitea.entries()) {
    await create.click()
    await name.fill(event.rule)
    assert.equal(await dialog.getByRole('group', { name: /旧订阅/ }).count(), 0)
    await scope(sources[0]).check()
    await workflowChoice(sources[0], event.zh).check()
    assert.equal(await workflowChoice(sources[1], event.zh).count(), 0)
    if (i === 1) {
      await scope(sources[1]).check()
      assert(await target.isDisabled())
      // A missing event must be identified inside the right group, even on a narrow screen.
      await page.setViewportSize({ width: 320, height: 844 })
      await button('保存规则', dialog).click()
      const group = dialog.getByRole('group', { name: sources[1], exact: true })
      const issue = group.getByRole('alert')
      assert((await issue.innerText()).includes(sources[1]))
      const firstChoice = group.getByRole('checkbox').first()
      await firstChoice.and(page.locator(':focus')).waitFor()
      assert(await issue.evaluate(el => {
        const box = el.getBoundingClientRect()
        const body = el.closest('[data-slot="dialog-body"]').getBoundingClientRect()
        return box.top >= body.top && box.bottom <= body.bottom && el.scrollWidth <= el.clientWidth
      }))
      await shot('mobile-missing-event')
      await page.keyboard.press('Space')
      assert(await firstChoice.isChecked())
      await page.keyboard.press('Space')
      await workflowChoice(sources[1], gitea[0].zh).check()
      await page.setViewportSize({ width: 1440, height: 1000 })
    }
    await dialog.getByRole('checkbox', { name: /运维群/ }).check()
    if (i === 1) await dialog.getByRole('checkbox', { name: /工单系统/ }).check()
    await button('保存规则', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    const row = rules.find((r) => r.name === event.rule)
    assert.deepEqual(row.inputs, [
      { source_id: inbound[0].id, type: event.type },
      ...(i === 1 ? [{ source_id: inbound[1].id, type: gitea[0].type }] : []),
    ])
    assert.deepEqual(row.target_ids, i === 1 ? ['a', 'w'] : ['a'])
  }
  assert(await page.getByRole('article', { name: '旧规则' }).getByRole('switch').isDisabled())
  await button('编辑规则 · 旧规则').click()
  assert.equal(await dialog.getByRole('checkbox', { checked: true }).count(), 0)
  assert(await scope('启用规则').isDisabled())
  await scope(sources[0]).check()
  await workflowChoice(sources[0], gitea[0].zh).check()
  await target.check()
  const writes = ruleWrites
  await button('保存规则', dialog).click()
  await button('返回编辑').and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Escape')
  await button('返回编辑').waitFor({ state: 'hidden' })
  await button('保存规则', dialog).and(page.locator(':focus')).waitFor()
  assert.equal(ruleWrites, writes)
  assert(await target.isChecked())
  await button('保存规则', dialog).click()
  await button('确认移除并保存').click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(ruleWrites, writes + 1)
  const replaced = rules.find(r => r.id === 'legacy')
  assert.deepEqual(replaced.inputs, [{ source_id: inbound[0].id, type: gitea[0].type }])
  assert.equal(replaced.enabled, false)

  // A replacement on A must not relabel the original delivery on B.
  const prior = management.history.triggers[0]
  const b = inbound[1]
  const previous = {
    ...prior, rule_id: replaced.id, inbound_webhook_id: b.id, inbound_webhook_name: b.name,
    event_id: createHash('sha256').update(`${b.id}:${prior.original_event_id}`).digest('hex'),
    deliveries: prior.deliveries.map(d => ({ ...d, rule_id: replaced.id })),
  }
  await page.route('**/notifications/rules/legacy/history?*', route =>
    route.fulfill({ json: { triggers: [previous], offset: 0 } }), { times: 1 })
  await button('查看发送历史 ›', main.getByRole('article', { name: '旧规则' })).click()
  await main.locator('section').getByText(`${sources[0]} · Gitea · ${gitea[0].zh}`, { exact: true }).waitFor()
  const record = main.locator('details')
  await record.locator('summary').click()
  await record.getByText(`${b.name} · ${b.id}`, { exact: true }).waitFor()
  for (const value of [previous.event_id, previous.original_event_id, previous.receipt_id, previous.deliveries[0].version_id])
    await record.getByText(value, { exact: true }).waitFor()
  assert(!(await record.innerText()).includes(sources[0]))
  await shot('current-a-history-b')
  await button('← 返回通知规则').click()
  assert.equal(ruleWrites, writes + 1)
  // A mixed rule must not lose its explicit selection when the legacy input
  // references the same type. PATCH must not perform a full replacement.
  const mixed = {
    id: 'mixed', name: '混合通知', enabled: true, target_ids: ['a', 'w'],
    inputs: [{ source_id: null, type: gitea[1].type }, { source_id: inbound[0].id, type: gitea[1].type },
      { source_id: null, type: 'document.created' }],
  }
  rules.push(mixed)
  await page.reload()
  const mixedRow = page.getByRole('article', { name: mixed.name })
  const toggle = mixedRow.getByRole('switch')
  for (const enabled of [false, true]) {
    const request = page.waitForRequest(r => r.method() === 'PATCH' && r.url().endsWith('/rules/mixed'))
    await toggle.click()
    assert.deepEqual((await request).postDataJSON(), { enabled })
    await mixedRow.getByRole('switch', { checked: enabled }).waitFor()
    await mixedRow.getByText(/旧输入已停用/).waitFor()
    assert.equal(mixed.inputs.length, 3)
  }
  await button('编辑规则 · 混合通知').click()
  assert(await workflowChoice(sources[0], gitea[1].zh).isChecked())
  assert(await scope(/文档创建/).isChecked())
  assert.equal(await scope(sources[1]).isChecked(), false)
  await name.fill('混合通知改名')
  const before = ruleWrites
  await button('保存规则', dialog).click()
  await button('返回编辑').click()
  await button('保存规则', dialog).and(page.locator(':focus')).waitFor()
  assert.equal(ruleWrites, before)
  assert.equal(await name.inputValue(), '混合通知改名')
  await button('保存规则', dialog).click()
  await shot('mixed-confirm')
  const rulesUrl = '**/api/v1/notifications/rules'
  await page.route(rulesUrl, route => route.fulfill({ status: 503, json: management.errors.unavailable }), { times: 1 })
  await button('确认移除并保存').click()
  await dialog.waitFor({ state: 'hidden' })
  await main.getByText(/已保存，回读失败/).waitFor()
  assert(await create.isDisabled())
  await main.getByRole('alert').getByRole('button').click()
  await button('编辑规则 · 混合通知改名').click()
  assert.equal(await dialog.getByText(/旧输入已停用/).count(), 0)
  assert(await target.isChecked())
  assert(await scope(/工单系统/).isChecked())
  await page.keyboard.press('Escape')
  assert.deepEqual(mixed.inputs, management.replaceMixed.inputs.map(i => i.source_id ? { ...i, source_id: inbound[0].id } : i))
  assert.equal(ruleWrites, before + 1)
  // Refuse an old management response instead of deriving editable inputs
  // from events. A successful retry must restore the existing selection.
  await page.route(rulesUrl, route => route.fulfill({ json: { rules: [mixed] } }), { times: 1 })
  await page.reload()
  const stale = main.getByRole('alert').filter({ hasText: /无法确认规则范围/ })
  await stale.waitFor()
  assert(await create.isDisabled())
  assert.equal(await main.getByRole('switch').count(), 0)
  await button('重新读取', stale).click()
  await button('编辑规则 · 混合通知改名').click()
  assert(await workflowChoice(sources[0], gitea[1].zh).isChecked())
  await page.keyboard.press('Escape')
  assert.equal(ruleWrites, before + 1)
  await create.click()
  await scope(sources[1]).check()
  page.once('dialog', d => d.dismiss())
  await page.keyboard.press('Escape')
  assert(await scope(sources[1]).isChecked())
  page.once('dialog', d => d.accept())
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await checkAgentNotifications({ page, dialog, button, scope, name, target, rules, shot, source: inbound[0], bots, targets })

  // Stored skill.* PMO rules remain readable, toggleable, and replaceable without entering retired_inputs.
  const storedSkillRule = {
    id: 'stored-skill',
    name: '旧技能创建通知',
    inputs: [{ source_id: null, type: 'skill.created' }],
    target_ids: ['w'],
    enabled: true,
  }
  rules.push(storedSkillRule)
  await page.reload()
  const storedSkillCard = page.getByRole('article', { name: storedSkillRule.name })
  await storedSkillCard.getByText('PMO · skill.created', { exact: true }).waitFor()
  assert.equal(await storedSkillCard.getByText(/旧输入已停用/).count(), 0)
  for (const nextEnabled of [false, true]) {
    const toggled = page.waitForResponse(r => r.request().method() === 'PATCH' && r.url().endsWith('/rules/stored-skill'))
    await storedSkillCard.getByRole('switch').click()
    assert.equal((await toggled).status(), 200)
    await storedSkillCard.getByRole('switch', { checked: nextEnabled }).waitFor()
  }
  await button(`编辑规则 · ${storedSkillRule.name}`).click()
  const storedSkillBox = dialog.getByRole('checkbox', { name: /skill\.created/ })
  assert(await storedSkillBox.isChecked())
  await dialog.getByText(/此 PMO 事件仅保留原订阅/).waitFor()
  const writesBeforeStoredSkill = ruleWrites
  await button('保存规则', dialog).click()
  assert.equal(ruleWrites, writesBeforeStoredSkill)
  await storedSkillBox.click()
  await storedSkillBox.waitFor({ state: 'detached' })
  await dialog.getByRole('checkbox', { name: /文档创建/ }).check()
  await button('保存规则', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(ruleWrites, writesBeforeStoredSkill + 1)
  assert.deepEqual(storedSkillRule.inputs, [{ source_id: null, type: 'document.created' }])
  rules.splice(rules.indexOf(storedSkillRule), 1)

  await page.reload()
  await search.fill(sources[0])
  for (const { language, editLabel } of [
    { language: 'zh', editLabel: '编辑规则' },
    { language: 'en', editLabel: 'Edit rule' },
  ]) {
    for (const event of gitea) {
      await page.getByRole('article', { name: event.rule }).getByText(`${sources[0]} · Gitea · ${event[language]}`, { exact: true }).waitFor()
    }
    await shot(`gitea-rules-${language}`)
    await fit() // The actions column must fit its controls in every locale (R190-1).
    await button(`${editLabel} · ${gitea[1].rule}`).click()
    assert(await workflowChoice(sources[0], gitea[1][language]).isChecked())
    assert(await workflowChoice(sources[1], gitea[0][language]).isChecked())
    assert(!(await workflowChoice(sources[1], gitea[1][language]).isChecked()))
    await shot(`gitea-editor-${language}`)
    await page.setViewportSize({ width: 320, height: 844 })
    const body = dialog.locator('[data-slot="dialog-body"]')
    await workflowChoice(sources[0], gitea[1][language]).scrollIntoViewIfNeeded()
    assert(await body.evaluate(el => el.scrollWidth <= el.clientWidth))
    assert(await dialog.locator('[data-slot="dialog-footer"]').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight))
    await shot(`mobile-gitea-editor-${language}`)
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    if (language === 'zh') {
      await button('切换语言，当前：简体中文').click()
      await page.getByRole('menuitemradio', { name: 'English' }).click()
    }
  }
  const supportedEvents = page.getByRole('navigation', { name: 'Notification system' }).getByRole('link', { name: 'Supported events', exact: true })
  await supportedEvents.click()
  await checkCatalog('Event identifier')
  if (process.env.SCREENSHOT_DIR) {
    await page.setViewportSize({ width: 1440, height: 1200 })
    await shot('desktop-events-en')
    await page.setViewportSize({ width: 1440, height: 1000 })
  }
  catalogMode = 'failed'
  await page.goto(`${origin}/notifications?tab=sources`)
  await main.getByRole('button', { name: 'New webhook source', exact: true }).waitFor()
  assert.equal(await main.getByRole('alert').count(), 0)
  await supportedEvents.click()
  const failed = main.getByRole('alert')
  await failed.waitFor()
  assert.equal(await main.getByText('No supported events are available.').count(), 0)
  let finishCatalogRead
  catalogGate = new Promise(resolve => { finishCatalogRead = resolve })
  catalogMode = 'pending-empty'
  await failed.getByRole('button').click()
  await main.getByRole('status').waitFor()
  assert.equal(await main.getByRole('table').count(), 0)
  assert.equal(await main.getByText('No supported events are available.').count(), 0)
  assert.equal(await main.getByRole('alert').count(), 0)
  finishCatalogRead()
  await main.getByText('No supported events are available.').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'PASS: Agent rules and receipt lookup, all 16 bilingual event names and identifiers, read-only event states, workbench navigation, rule actions and history context, source copy and scoped subscriptions in zh-CN/en-US (isolated HTTP fixtures)',
  )
} finally {
  await browser?.close()
  await server.close()
}
