// UI interaction contract, not proof of server-side delivery. After pnpm build:
// SCREENSHOT_DIR=... node scripts/check-notification-settings.mjs
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const gitea = [
  { type: 'gitea.workflow_run.started', zh: '工作流开始', en: 'Workflow started', rule: '仅通知开始' },
  { type: 'gitea.workflow_run.completed', zh: '工作流结束', en: 'Workflow completed', rule: '仅通知结束' },
]
const events = [
  { source: 'pmo', type: 'document.created' },
  { source: 'pmo', type: 'document.published' },
  { source: 'external/multica', type: 'conversation.stage_completed' },
  ...gitea.map(({ type }) => ({ source: 'external/gitea', type })),
]
const inbound = []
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
  instance_id: 'trigger-1',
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
const rules = [
  { id: 'one', name: '阶段进展通知', events: [events[2].type], target_ids: ['a'], enabled: true },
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
    if (path === '/notifications/events') return send({ events })
    if (path === '/notifications/inbound-webhooks' && method === 'GET') return send({ inbound_webhooks: inbound })
    if (path === '/notifications/inbound-webhooks' && method === 'POST') {
      const { name } = req.postDataJSON()
      assert.deepEqual(req.postDataJSON(), { name })
      if (failSource) {
        failSource = false
        return send({ error: { code: 'invalid_fields' } }, 422)
      }
      const id = `fixture-${inbound.length + 1}`
      const path = `/webhooks/${id}`
      const row = { name, id, path, url: `https://sender-visible.example.test${path}`, supported_events: gitea.map((x) => x.type) }
      inbound.push(row)
      return send(row, 201)
    }
    if (path === '/notifications/targets' && method === 'GET') return send({ targets })
    if (path === '/notifications/rules' && method === 'GET') return send({ rules })
    if (path === '/notifications/rules' && method === 'POST') {
      if (failSave) {
        failSave = false
        return send({ error: { code: 'validation_error' } }, 422)
      }
      const row = { id: rules.length === 2 ? 'new' : `new-${rules.length}`, ...req.postDataJSON() }
      rules.push(row)
      ruleWrites++
      return send(row, 201)
    }
    if (path.startsWith('/notifications/rules/') && (method === 'PATCH' || method === 'PUT')) {
      const row = rules.find((r) => r.id === path.split('/').at(-1))
      Object.assign(row, req.postDataJSON())
      ruleWrites++
      return send(row)
    }
    // Another rule matched the same event/target. Its delivery is a different server record.
    if (path === '/notifications/rules/new/history')
      return send({
        triggers: [
          {
            ...trigger,
            instance_id: 'trigger-new',
            state: 'succeeded',
            total: 1,
            succeeded: 1,
            deliveries: [{ ...trigger.deliveries[0], delivery_id: 'new-A' }],
          },
        ],
      })
    if (path === '/notifications/rules/two/history') return send({ triggers: [trigger] })
    if (path === '/notifications/rules/two/deliveries/dW/retry' && method === 'POST') {
      retryCount++
      Object.assign(trigger, { state: 'succeeded', succeeded: 2 })
      Object.assign(trigger.deliveries[1], { state: 'succeeded', attempts: 2, reason: null })
      return send({}, 202)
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
  await one.getByText('发送到全部 1 个目标').waitFor()
  await two.getByText('发送到全部 2 个目标').waitFor()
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
  const scope = (name) => dialog.getByRole('checkbox', { name, exact: true })
  const target = dialog.getByRole('checkbox', { name: /运维群/ })
  assert.equal(await scope('文档创建').count(), 0)
  assert(await target.isDisabled())
  await scope('PMO').check()
  assert(await target.isDisabled())
  await scope('文档创建').check()
  assert(await target.isEnabled())
  await scope('PMO').uncheck()
  assert.equal(await scope('文档创建').count(), 0)
  assert(await target.isDisabled())
  await scope('PMO').check()
  const name = dialog.getByRole('textbox', { name: '规则名称' })
  await name.fill('双输入通知')
  await dialog.getByRole('checkbox', { name: /文档创建/ }).focus()
  await page.keyboard.press('Space')
  await dialog.getByRole('checkbox', { name: /文档发布/ }).check()
  await dialog.getByRole('checkbox', { name: /运维群/ }).check()
  await button('保存规则', dialog).click()
  await dialog.getByText('validation_error').waitFor()
  assert.equal(await name.inputValue(), '双输入通知')
  await button('保存规则', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(rules[2].inputs, [{ source_id: null, type: events[0].type }, { source_id: null, type: events[1].type }])
  assert.deepEqual(rules[2].target_ids, ['a'])
  await two.getByRole('switch').click()
  await two.getByText('已停用', { exact: true }).waitFor()
  await button('查看发送历史 ›', two).click()
  await page.locator('summary').click()
  assert.equal(await button('仅重试此目标').count(), 1)
  await shot('desktop-history')
  await button('仅重试此目标').click()
  await page.getByText('2 / 2 个目标成功').waitFor()
  assert.equal(retryCount, 1)
  assert.equal(trigger.deliveries[0].attempts, 1)
  await button('← 返回通知规则').click()
  await button('查看发送历史 ›', page.getByRole('article', { name: '双输入通知' })).click()
  await page.locator('summary').click()
  await page.getByText('1 / 1 个目标成功').waitFor()
  assert.equal(await button('仅重试此目标').count(), 0)
  await button('输入来源').click()
  await page.getByText('阶段性对话完成', { exact: true }).waitFor()
  await page.getByText('还没有 Webhook 接收来源', { exact: true }).waitFor()
  assert.equal(await page.getByRole('checkbox').count(), 0)
  await button('输出目标 2').click()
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
  await button('通知规则 3').click()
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
  await button('输入来源').click()
  const sources = ['前端仓库 CI', '后端仓库 CI']
  const copy = async (sourceName) => {
    const card = page.getByRole('article', { name: sourceName, exact: true })
    await button(`复制地址：${sourceName}`, card).click()
    await card.getByText('已复制接收地址。').waitFor()
    return page.evaluate(() => navigator.clipboard.readText())
  }
  const newSource = button('新建来源')
  await newSource.click()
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
  await shot('gitea-sources-zh')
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
  await shot('gitea-sources-mobile')
  await page.keyboard.insertText('address cannot change')
  assert.equal(await address.textContent(), copied[0])
  assert.equal(inbound[0].url, copied[0])
  await page.setViewportSize({ width: 1440, height: 1000 })
  rules.push({ id: 'legacy', name: '旧规则', events: [gitea[0].type], target_ids: ['a'], enabled: false })
  await page.reload()
  await button('通知规则 4').click()
  const workflowChoice = (scope, label) => dialog.getByRole('group', { name: scope, exact: true }).getByRole('checkbox', { name: label, exact: true })
  for (const [i, event] of gitea.entries()) {
    await create.click()
    await name.fill(event.rule)
    assert.equal(await dialog.getByRole('group', { name: /旧订阅/ }).count(), 0)
    await scope(sources[0]).check()
    await workflowChoice(`${sources[0]} · Gitea`, event.zh).check()
    assert.equal(await workflowChoice(`${sources[1]} · Gitea`, event.zh).count(), 0)
    if (i === 1) {
      await scope(sources[1]).check()
      assert(await target.isDisabled())
      await workflowChoice(`${sources[1]} · Gitea`, gitea[0].zh).check()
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
  await button('编辑规则 · 旧规则').click()
  assert(await workflowChoice('Gitea（旧订阅 · 所有 Gitea 来源）', gitea[0].zh).isChecked())
  assert.equal(await workflowChoice(`${sources[0]} · Gitea`, gitea[0].zh).count(), 0)
  await name.fill('旧规则（已改名）')
  await button('保存规则', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(rules.find((r) => r.id === 'legacy').inputs, [{ source_id: null, type: gitea[0].type }])
  assert.deepEqual(rules[0].events, ['conversation.stage_completed'])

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
    await button(`${editLabel} · ${gitea[1].rule}`).click()
    assert(await workflowChoice(`${sources[0]} · Gitea`, gitea[1][language]).isChecked())
    assert(await workflowChoice(`${sources[1]} · Gitea`, gitea[0][language]).isChecked())
    assert(!(await workflowChoice(`${sources[1]} · Gitea`, gitea[1][language]).isChecked()))
    await shot(`gitea-editor-${language}`)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    if (language === 'zh') {
      await button('切换语言，当前：简体中文').click()
      await page.getByRole('menuitemradio', { name: 'English' }).click()
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS: rule/target/history regressions, desktop + 390px, stable copied Gitea URLs, instance and legacy subscriptions after reopening in zh-CN/en-US (isolated HTTP fixtures)',
  )
} finally {
  await browser?.close()
  await server.close()
}
