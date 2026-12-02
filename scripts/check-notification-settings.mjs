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
    if (u.pathname === '/runtime-config.js')
      return route.fulfill({
        contentType: 'application/javascript',
        body: "globalThis.__RINTO_CONFIG__={apiBaseUrl:'/api/v1'}",
      })
    if (!u.pathname.startsWith('/api/')) return route.continue()
    const path = u.pathname.replace('/api/v1', '')
    if (path === '/notifications/events') return send({ events })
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
    if (path === '/notifications/rules/two' && (method === 'PATCH' || method === 'PUT')) {
      Object.assign(rules[1], req.postDataJSON())
      ruleWrites++
      return send(rules[1])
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
  await page.getByRole('link', { name: '通知系统', exact: true }).click()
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
  assert.equal(await dialog.getByRole('checkbox', { checked: true }).count(), 4)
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
  await dialog.getByText('至少选择一个输入事件。').waitFor()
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
  assert.equal(rules[2].events.length, 2)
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
  await page.getByText('conversation.stage_completed', { exact: true }).waitFor()
  assert.equal(await page.getByRole('textbox').count(), 0)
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

  // Each catalog event can be subscribed to on its own; the mock stores the actual POST body.
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 1440, height: 1000 })
  const workflowChoice = (label) => dialog.getByRole('checkbox', { name: new RegExp(`^${label}`) })
  for (const event of gitea) {
    await create.click()
    await dialog.getByText('Gitea', { exact: true }).waitFor()
    await name.fill(event.rule)
    await workflowChoice(event.zh).check()
    assert(!(await workflowChoice(gitea.find((other) => other !== event).zh).isChecked()))
    await dialog.getByRole('checkbox', { name: /运维群/ }).check()
    await button('保存规则', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    assert.deepEqual(rules.find((r) => r.name === event.rule).events, [event.type])
  }
  assert.deepEqual(rules[0].events, ['conversation.stage_completed'])

  await page.reload()
  await search.fill('Gitea')
  for (const { language, editLabel } of [
    { language: 'zh', editLabel: '编辑规则' },
    { language: 'en', editLabel: 'Edit rule' },
  ]) {
    for (const event of gitea) {
      await page.getByRole('article', { name: event.rule }).getByText(`Gitea · ${event[language]}`, { exact: true }).waitFor()
    }
    await shot(`gitea-rules-${language}`)
    for (const event of gitea) {
      await button(`${editLabel} · ${event.rule}`).click()
      await dialog.getByText('Gitea', { exact: true }).waitFor()
      for (const candidate of gitea) {
        assert.equal(await workflowChoice(candidate[language]).isChecked(), candidate === event)
      }
      if (event === gitea[1]) await shot(`gitea-editor-${language}`)
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
    }
    if (language === 'zh') {
      await button('切换语言，当前：简体中文').click()
      await page.getByRole('menuitemradio', { name: 'English' }).click()
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS: rule/target/history regressions, desktop + 390px, independent Gitea subscriptions with original keys and zh-CN/en-US labels after reopening (isolated HTTP fixtures)',
  )
} finally {
  await browser?.close()
  await server.close()
}
