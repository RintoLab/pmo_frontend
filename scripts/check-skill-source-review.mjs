// After pnpm build. Uses a disposable loopback preview and contract fixtures, not production data.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const time = '2026-12-06T08:00:00Z'
const via = { channel: 'mcp' }
const makeHabit = (id, subject, versions, { archived = false, pending } = {}) => {
  const current = versions[0]
  const revision = ([content_seq, body], classification) => ({
    revision_id: `${id}-${content_seq}`, content_seq, body, subject, proposed_at: time, classification,
  })
  const revisions = versions.map((row, index) => revision(row, index ? 'historical_confirmed' : 'current_confirmed'))
  if (pending) revisions.unshift(revision(pending, 'current_pending'))
  return { id, body: current[1], content_seq: current[0], current_revision_id: `${id}-${current[0]}`,
    pending_revision_id: pending ? `${id}-${pending[0]}` : null, revisions, skills: [], reference: null,
    confirmed_at: time, confirmed_by: null, archived_at: archived ? time : null, archived_by: null,
    registered_at: time, registered_via: via }
}
const regression = makeHabit('regression', '回归测试要求', [
  [4, '发布前，须完成全部用户流程的回归测试。'],
  [3, '发布前，须完成用户登录流程的回归测试。'],
  [2, '发布前，须完成核心流程的回归测试。'],
], { pending: [5, '待审提案：取消回归测试。'] })
const archive = makeHabit('archive', '发布说明归档', [[1,
  '**发布说明**应保存到*团队文档*（`release`），参阅[核对清单](https://example.test/checklist)。',
]], { archived: true })
const archiveLabel = '发布说明应保存到团队文档（release），参阅核对清单。'
const gap = makeHabit('missing', '上线复核人数', [[4, '上线至少由两人复核。'], [3, '上线至少由一人复核。']])
const rollback = makeHabit('rollback', '回滚预案留存', [[3, '发布前保留可用的回滚预案。']])
const source = (habit, content_seq, latest_content_seq, review_needed) => ({
  habit_id: habit.id, content_seq, latest_content_seq, review_needed, fully_covered: true,
})
const makeSkill = (id, name, artifact_ref, approved = true, sources = []) => ({
  id, name, artifact_ref, approved, sources, content_seq: 7, body: '每次发布前逐项检查。',
  approved_at: approved ? time : null, approved_by: null, recorded_at: time, recorded_via: via,
})
const release = makeSkill('release', '发布前检查', 'release/preflight-checklist', false, [
  source(archive, 1, 1, false), source(regression, 2, 5, true), source(gap, 2, 4, true), source(rollback, 3, 3, false),
])
const records = { habit: [regression, archive, gap, rollback], fact: [], skill: [release,
  // The requirements skill matches only by binding, not by its body or artifact reference.
  makeSkill('requirements', '需求评审准备', 'planning/检查'),
  // The delivery skill matches by name but only its source habit has the release label.
  makeSkill('delivery', '文档交付检查', 'docs/delivery-checklist', true, [source(regression, 4, 5, false)]),
  makeSkill('retro', '迭代回顾', 'planning/iteration-retrospective'),
] }
const releaseLabel = { property_id: '00000000-0000-7000-8000-000000000010', position: 0, id: 'b7131242-4ec9-4fd6-a29c-f4b5441299eb', name: '领域', value: '发布' }
const docsLabel = { property_id: '00000000-0000-7000-8000-000000000011', position: 0, id: '5d2f4e41-d67f-4ccf-adcf-71a0cea15f88', name: '类型', value: '文档' }
const labelCatalog = [releaseLabel, docsLabel]
const bindings = {
  habit: { regression: [releaseLabel] },
  skill: { release: [releaseLabel, docsLabel], requirements: [releaseLabel], delivery: [docsLabel] },
}
const changes = [{ action: 'created', version: { content_seq: 7 }, performed_at: time,
  operator_id: null, channel: 'mcp', channel_subject: null }]
const writes = []
const skillListQueries = []
const unexpected = []
let empty = false
let failGap = false

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
let browser
try {
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const makePage = async viewport => {
    const page = await browser.newPage({ viewport, locale: 'zh-CN', colorScheme: 'light' })
    page.setDefaultTimeout(7000)
    page.on('pageerror', error => unexpected.push(error.message))
    await page.routeWebSocket('**/socket/**', () => {})
    await page.route(url => url.origin === origin && (url.pathname === '/config.json' || url.pathname.startsWith('/api/')), async route => {
      const url = new URL(route.request().url())
      const send = (json, status = 200) => route.fulfill({ json, status })
      if (url.pathname === '/config.json') return send({ apiToken: 'fixture', resourceLinkAllowedHosts: [] })
      if (route.request().method() !== 'GET') {
        writes.push(url.pathname)
        return send({ error: 'not_expected' }, 500)
      }
      if (['/api/v1/actors', '/api/v1/chat/sessions', '/api/v1/chat/agents', '/api/v1/requirements'].includes(url.pathname)) return send({ data: [] })
      if (url.pathname === '/api/v1/requirements/label-candidates') return send({ data: labelCatalog })
      if (url.pathname === '/api/v1/habits/regression/revisions/regression-4/approval') {
        const current = regression.revisions.find(row => row.revision_id === regression.current_revision_id)
        return send({ ...current, habit_id: regression.id, current_revision_id: regression.current_revision_id,
          pending_revision_id: regression.pending_revision_id, base_revision_id: 'regression-3',
          archived_at: null, reviewed_at: time, proposed_by: null, reviewed_by: null,
          applies_to: null, evidence: null, snapshot_backfilled: false, reviewable: false })
      }
      if (url.pathname !== '/api/v1/knowledge-library') {
        unexpected.push(url.pathname)
        return send({ error: 'not_expected' }, 500)
      }
      const { id, tab, label_id: labelId, label_ids: labelIds, label_match: labelMatch } = Object.fromEntries(url.searchParams)
      if (!id) {
        if (tab === 'skill') {
          skillListQueries.push(url.search)
          assert.deepEqual([...url.searchParams.keys()], labelIds ? ['tab', 'label_ids', 'label_match'] : ['tab'])
        }
        const confirmed = url.searchParams.get('confirmed')
        const rows = (tab === 'skill' && empty ? [] : records[tab]).filter(row => {
          const bound = (bindings[tab]?.[row.id] ?? []).map(label => label.id)
          const selected = labelIds?.split(',') ?? (labelId ? [labelId] : [])
          return (tab !== 'habit' || confirmed === null || String(Boolean(row.confirmed_at)) === confirmed) &&
            (!selected.length || selected[labelMatch === 'all' ? 'every' : 'some'](id => bound.includes(id)))
        })
        return send({ tab, records: rows, labels: labelCatalog })
      }
      if (id === gap.id && failGap) {
        failGap = false
        return send({ error: 'temporarily_unavailable' }, 503)
      }
      const detail = records[tab].find(record => record.id === id)
      if (!detail) return send({ error: 'not_found' }, 404)
      return send({ tab, detail, labels: bindings[tab]?.[id] ?? [], changes })
    })
    return page
  }
  const desktop = await makePage({ width: 1280, height: 900 })
  const mobile = await makePage({ width: 390, height: 844 })
  const main = page => page.getByRole('main')
  const panel = page => page.locator('#workbench-context')
  const toggle = page => page.locator('.workbench-panel-toggle')
  const crumb = page => page.locator('.workbench-location-slot')
  const capture = async (page, name) => {
    if (process.env.WORKBENCH_SCREENSHOTS) await page.screenshot({
      path: resolve(process.env.WORKBENCH_SCREENSHOTS, `rinto-191-${name}.png`), animations: 'disabled',
    })
  }
  const exact = (scope, text) => scope.getByText(text, { exact: true })
  const compare = page => main(page).locator('section').filter({ has: page.getByRole('heading', { name: /正文/ }) })
  const assertPair = async (page, stacked) => {
    const columns = compare(page)
    await columns.nth(1).getByText('v4', { exact: true }).waitFor()
    assert.match(await columns.nth(0).innerText(), /v2\s+发布前，须完成核心流程的回归测试。/)
    assert.match(await columns.nth(1).innerText(), /v4\s+发布前，须完成全部用户流程的回归测试。/)
    assert.equal(await main(page).locator('del').textContent(), '核心')
    assert.match(await main(page).locator('ins').allTextContents().then(values => values.join('')), /全部用户/)
    assert.equal(await main(page).getByText(/用户登录|待审提案/).count(), 0)
    assert.equal(await main(page).getByText('发布前检查', { exact: true }).count(), 0)
    assert.equal(await main(page).locator('[data-action-id="skill.confirm"]').count(), 0)
    await exact(crumb(page), '来源核查：发布前检查').waitFor()
    const [a, b] = await Promise.all([columns.nth(0).boundingBox(), columns.nth(1).boundingBox()])
    assert(stacked ? a.x === b.x && b.y >= a.y + a.height : a.y === b.y && b.x >= a.x + a.width - 1)
    assert(await main(page).evaluate(el => el.scrollWidth === el.clientWidth))
  }

  await desktop.goto(`${origin}/skills`)
  await main(desktop).getByRole('link', { name: /发布前检查/ }).waitFor()
  assert.deepEqual(await panel(desktop).getByRole('link').allTextContents(), ['习惯', '事实', '技能'])
  assert.equal(await panel(desktop).getByRole('link', { name: '技能' }).getAttribute('aria-current'), 'page')
  assert.equal(await main(desktop).getByRole('link').count(), 4)
  await capture(desktop, 'desktop-list')
  await main(desktop).getByRole('link', { name: /发布前检查/ }).press('Enter')
  await exact(main(desktop), '2 项需复核').waitFor()
  await exact(main(desktop), release.body).waitFor()
  await main(desktop).locator('[data-action-id="skill.confirm"]').waitFor()
  assert.equal(await main(desktop).getByRole('link', { name: release.artifact_ref }).count(), 0)
  for (const text of ['来源审计', '变更记录', '领域 = 发布']) await exact(main(desktop), text).waitFor()
  await panel(desktop).getByRole('link', { name: /发布说明应保存到团队文档.*已归档/ }).waitFor()
  await panel(desktop).getByRole('link', { name: /上线至少由两人复核/ }).waitFor()
  assert.equal(await panel(desktop).getByRole('link').count(), 5)
  assert.equal(await panel(desktop).getByRole('link').nth(1).getAttribute('href'), '/skills/release?source=regression')
  await main(desktop).getByRole('link', { name: '查看差异' }).press('Enter')
  await assertPair(desktop, false)
  await exact(panel(desktop), regression.body).waitFor()
  assert.equal(await panel(desktop).getByText('回归测试要求', { exact: true }).count(), 0)
  await main(desktop).getByRole('heading', { name: regression.body, exact: true }).waitFor()
  await capture(desktop, 'desktop-comparison')
  const habitLink = main(desktop).getByRole('link', { name: '查看原习惯' })
  assert.equal(await habitLink.getAttribute('href'), '/habits/regression?view=current')
  await habitLink.click()
  await exact(crumb(desktop), regression.body).waitFor()
  await crumb(desktop).getByRole('link', { name: '习惯', exact: true }).click()
  await exact(main(desktop).locator('a[href="/habits/regression"]'), regression.body).waitFor()
  const archiveRow = main(desktop).locator('a[href="/habits/archive"]')
  await exact(archiveRow, archiveLabel).waitFor()
  for (const [element, text] of [['strong', '发布说明'], ['em', '团队文档'], ['code', 'release']]) {
    assert.equal(await archiveRow.locator(element).textContent(), text)
  }
  assert.equal(await archiveRow.locator('a').count(), 0)
  await capture(desktop, 'desktop-habit-list')
  await desktop.goto(`${origin}/skills/release?source=regression`)
  await panel(desktop).getByRole('link', { name: /发布说明应保存到团队文档/ }).click()
  await main(desktop).getByRole('heading', { name: archiveLabel, exact: true }).waitFor()
  assert.equal(await compare(desktop).getByText(archive.body, { exact: true }).count(), 2)
  assert.equal(await main(desktop).locator('del, ins').count(), 0)
  assert.equal(await exact(main(desktop), '需复核').count(), 0)
  assert.equal(await exact(panel(desktop), '需复核').count(), 2)
  await panel(desktop).getByRole('link', { name: /上线至少由两人复核/ }).click()
  await exact(main(desktop), '缺少历史正文，无法对照').waitFor()
  failGap = true
  await desktop.reload()
  await exact(main(desktop), 'HTTP 503 · temporarily_unavailable').waitFor()
  assert.equal(await exact(main(desktop), '缺少历史正文，无法对照').count(), 0)
  await main(desktop).getByRole('button', { name: '重试' }).click()
  await exact(main(desktop), '缺少历史正文，无法对照').waitFor()
  assert.equal(await compare(desktop).getByText('v2', { exact: true }).count(), 1)
  assert.equal(await compare(desktop).getByText('上线至少由两人复核。').count(), 1)
  assert.equal(await main(desktop).locator('del, ins').count(), 0)
  await panel(desktop).getByRole('link', { name: '技能内容' }).click()
  await exact(main(desktop), '2 项需复核').waitFor()
  await main(desktop).locator('[data-action-id="skill.confirm"]').waitFor()
  assert.equal(await exact(main(desktop), '待确认').count(), 1)
  await crumb(desktop).getByRole('link', { name: '技能' }).click()
  await main(desktop).getByRole('link', { name: /需求评审准备/ }).click()
  await exact(panel(desktop), '暂无来源习惯').waitFor()
  assert.equal(await main(desktop).getByRole('link', { name: '查看差异' }).count(), 0)
  empty = true
  await crumb(desktop).getByRole('link', { name: '技能' }).click()
  await exact(main(desktop), '暂无正式 skill 记录').waitFor()
  await panel(desktop).getByRole('link', { name: '事实' }).click()
  await desktop.waitForURL('**/facts')

  await mobile.goto(`${origin}/skills/release`)
  await main(mobile).locator('[data-action-id="skill.confirm"]').waitFor()
  await toggle(mobile).press('Enter')
  const mobileSource = panel(mobile).getByRole('link', { name: /发布前，须完成全部用户流程/ })
  await mobileSource.waitFor()
  await capture(mobile, 'mobile-drawer')
  await mobileSource.press('Enter')
  await panel(mobile).waitFor({ state: 'hidden' })
  assert.equal(await toggle(mobile).getAttribute('aria-expanded'), 'false')
  assert(await toggle(mobile).evaluate(el => el === document.activeElement))
  await assertPair(mobile, true)
  await capture(mobile, 'mobile-comparison')
  await toggle(mobile).press('Enter')
  await mobileSource.waitFor()
  assert.equal(await mobileSource.getAttribute('aria-current'), 'page')
  await mobile.keyboard.press('Escape')
  await panel(mobile).waitFor({ state: 'hidden' })
  assert(await toggle(mobile).evaluate(el => el === document.activeElement))
  await mobile.goBack()
  await main(mobile).locator('[data-action-id="skill.confirm"]').waitFor()
  assert.equal(await toggle(mobile).getAttribute('aria-expanded'), 'false')
  assert(skillListQueries.length > 0 && skillListQueries.every(query => query === '?tab=skill'))
  empty = false
  const nameInput = page => panel(page).getByRole('searchbox', { name: '技能名称' })
  const labelPanel = page => panel(page).getByRole('region', { name: '标签筛选' })
  const addLabel = page => labelPanel(page).getByRole('button', { name: '添加标签' })
  const mode = (page, match) => labelPanel(page).getByRole('button', { name: match, exact: true })
  const chooseLabel = async (page, { name, value }) => {
    await addLabel(page).press('Enter')
    await labelPanel(page).getByRole('button', { name: '选择键' }).press('Enter')
    await page.getByRole('menuitemradio', { name, exact: true }).press('Enter')
    await labelPanel(page).getByRole('button', { name: '选择值' }).click()
    const search = page.getByRole('searchbox', { name: '搜索候选值' })
    await search.fill('没有候选值')
    await page.getByText('无匹配候选值', { exact: true }).waitFor()
    await search.fill(value[0])
    await page.getByRole('button', { name: value, exact: true }).click()
    await search.waitFor({ state: 'hidden' })
    await exact(labelPanel(page), `${name}: ${value}`).waitFor()
  }
  const assertLabelURL = (page, ids, match) => {
    const params = new URL(page.url()).searchParams
    assert.equal(params.get('label_ids'), ids.join(','))
    assert.equal(params.get('label_match'), match)
    assert(!params.has('label_id'))
  }
  const captureFilters = async (page, name) => {
    if (process.env.WORKBENCH_SCREENSHOTS) await page.screenshot({
      path: resolve(process.env.WORKBENCH_SCREENSHOTS, `rinto-210-${name}.png`), animations: 'disabled',
    })
  }
  // Capture the unchanged requirements control with the same conditions for visual comparison.
  const bothIds = [releaseLabel.id, docsLabel.id]
  const referenceParams = new URLSearchParams({ label_ids: bothIds.join(','), label_match: 'all' })
  await desktop.goto(`${origin}/?${referenceParams}`)
  await exact(labelPanel(desktop), '领域: 发布').waitFor()
  await exact(labelPanel(desktop), '类型: 文档').waitFor()
  assert.equal(await mode(desktop, 'ALL').getAttribute('aria-pressed'), 'true')
  await captureFilters(desktop, 'reference-requirements')

  const assertResults = async (page, ids) => {
    await exact(main(page).getByRole('status'), `${ids.length} 项结果`).waitFor()
    const rows = main(page).getByRole('listitem').getByRole('link')
    assert.deepEqual(await rows.evaluateAll(nodes => nodes.map(node => new URL(node.href).pathname)),
      ids.map(id => `/skills/${id}`))
  }

  await desktop.goto(`${origin}/skills`)
  await assertResults(desktop, ['release', 'requirements', 'delivery', 'retro'])
  await exact(labelPanel(desktop), '不限标签').waitFor()
  assert((await nameInput(desktop).boundingBox()).y >
    (await panel(desktop).getByRole('link', { name: '技能', exact: true }).boundingBox()).y)
  const fetches = skillListQueries.length
  await nameInput(desktop).fill('检查')
  await assertResults(desktop, ['release', 'delivery'])
  assert.equal(skillListQueries.length, fetches, 'Name edits should not refetch the list')
  await nameInput(desktop).fill('planning')
  await assertResults(desktop, [])
  await nameInput(desktop).fill('')
  await chooseLabel(desktop, releaseLabel)
  await assertResults(desktop, ['release', 'requirements'])
  assertLabelURL(desktop, [releaseLabel.id], 'any')
  assert.equal(await mode(desktop, 'ANY').count(), 0, 'Single label does not show modes')
  await chooseLabel(desktop, docsLabel)
  await assertResults(desktop, ['release', 'requirements', 'delivery'])
  assertLabelURL(desktop, bothIds, 'any')
  assert.equal(await mode(desktop, 'ANY').getAttribute('aria-pressed'), 'true')
  await nameInput(desktop).fill('检查')
  await assertResults(desktop, ['release', 'delivery'])
  await mode(desktop, 'ALL').press('Enter')
  await assertResults(desktop, ['release'])
  assertLabelURL(desktop, bothIds, 'all')
  await captureFilters(desktop, 'desktop')

  await main(desktop).getByRole('link', { name: /发布前检查/ }).press('Enter')
  await main(desktop).getByRole('link', { name: '查看差异' }).press('Enter')
  await assertPair(desktop, false)
  assert.equal(await nameInput(desktop).count(), 0)
  await crumb(desktop).getByRole('link', { name: '技能', exact: true }).click()
  await assertResults(desktop, ['release'])
  assert.equal(await nameInput(desktop).inputValue(), '检查')
  await exact(labelPanel(desktop), '领域: 发布').waitFor()
  await exact(labelPanel(desktop), '类型: 文档').waitFor()
  assert.equal(await mode(desktop, 'ALL').getAttribute('aria-pressed'), 'true')
  assertLabelURL(desktop, bothIds, 'all')
  await main(desktop).getByRole('link', { name: /发布前检查/ }).click()
  await desktop.goBack()
  await assertResults(desktop, ['release'])

  assertLabelURL(desktop, bothIds, 'all')
  await nameInput(desktop).fill('交付')
  await assertResults(desktop, [])
  await exact(main(desktop), '没有符合条件的技能').waitFor()
  await captureFilters(desktop, 'empty')
  await main(desktop).getByRole('button', { name: '清除筛选' }).click()
  await assertResults(desktop, ['release', 'requirements', 'delivery', 'retro'])
  assert.equal(await nameInput(desktop).inputValue(), '')
  await exact(labelPanel(desktop), '不限标签').waitFor()
  assert.equal(new URL(desktop.url()).search, '')
  await desktop.goto(`${origin}/skills?label_id=${releaseLabel.id}`)
  await assertResults(desktop, ['release', 'requirements'])
  await exact(labelPanel(desktop), '领域: 发布').waitFor()
  await labelPanel(desktop).getByRole('button', { name: '移除 领域: 发布' }).press('Enter')
  await assertResults(desktop, ['release', 'requirements', 'delivery', 'retro'])
  assert.equal(new URL(desktop.url()).search, '')

  await mobile.goto(`${origin}/skills`)
  await assertResults(mobile, ['release', 'requirements', 'delivery', 'retro'])
  await toggle(mobile).press('Enter')
  await addLabel(mobile).press('Enter')
  await labelPanel(mobile).getByRole('button', { name: '选择键' }).waitFor()
  await labelPanel(mobile).getByRole('button', { name: '取消' }).press('Enter')
  assert(await addLabel(mobile).evaluate(el => el === document.activeElement))
  assert.equal(new URL(mobile.url()).search, '')
  await nameInput(mobile).fill('检查')
  await chooseLabel(mobile, releaseLabel)
  await chooseLabel(mobile, docsLabel)
  await assertResults(mobile, ['release', 'delivery'])
  await mode(mobile, 'ALL').press('Enter')
  await assertResults(mobile, ['release'])
  assertLabelURL(mobile, bothIds, 'all')
  assert(await panel(mobile).evaluate(el => el.scrollWidth === el.clientWidth))
  await captureFilters(mobile, 'mobile-drawer')
  await mobile.keyboard.press('Escape')
  await panel(mobile).waitFor({ state: 'hidden' })
  await assertResults(mobile, ['release'])
  await exact(main(mobile), '技能名称：检查').waitFor()
  for (const label of ['领域: 发布', '类型: 文档']) {
    assert.equal(await exact(main(mobile), label).evaluate(el => getComputedStyle(el).textTransform), 'uppercase')
  }
  await exact(main(mobile), 'ALL（全部）').waitFor()
  assert(await main(mobile).evaluate(el => el.scrollWidth === el.clientWidth))
  await captureFilters(mobile, 'mobile-collapsed')
  await toggle(mobile).press('Enter')
  await labelPanel(mobile).getByRole('button', { name: '移除 领域: 发布' }).press('Enter')
  await assertResults(mobile, ['release', 'delivery'])
  assert.equal(await mode(mobile, 'ALL').count(), 0)
  assertLabelURL(mobile, [docsLabel.id], 'all')
  await panel(mobile).getByRole('button', { name: '清除筛选' }).press('Enter')
  assert(await nameInput(mobile).evaluate(el => el === document.activeElement))
  await mobile.keyboard.press('Escape')
  await assertResults(mobile, ['release', 'requirements', 'delivery', 'retro'])
  assert.equal(await exact(main(mobile), '当前筛选').count(), 0)

  assert.deepEqual(writes, [])
  assert.deepEqual(unexpected, [])
  console.log('PASS: Skill library and source review (exact v2/v4, archive, missing history, retry, read-only, keyboard and drawer)')
  console.log('PASS: Name only, direct label ANY/ALL, name intersection, detail/source return, empty results, clear, capsule removal, collapsed mobile summary')
} finally {
  await browser?.close()
  await new Promise(done => {
    server.httpServer.close(done)
    server.httpServer.closeAllConnections()
  })
}
