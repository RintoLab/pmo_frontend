// Render the actual requirements list and cards against controlled v0.12 API responses.
// Run: node scripts/check-requirement-lifecycle.mjs (optionally CHROME_PATH, LIFECYCLE_SCREENSHOTS)
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { FlashProvider } from '/src/components/ui/flash.tsx';
import { RequirementCardsProvider } from '/src/pages/requirements/RequirementCardsProvider.tsx';
import { RequirementListPage } from '/src/pages/requirements/RequirementListPage.tsx';
import { I18nContext } from '/src/i18n/context.ts';
import { translate, setActiveLocale } from '/src/i18n/index.ts';
import '/src/index.css';
const locale = new URLSearchParams(location.search).get('locale') || 'en-US';
setActiveLocale(locale);
const h = React.createElement;
createRoot(document.getElementById('root')).render(h(BrowserRouter, null,
  h(I18nContext.Provider, {value: {locale, setLocale() {}, t: (key, params) => translate(locale, key, params)}},
    h(FlashProvider, null, h(RequirementCardsProvider, null, h('main', {className:'mx-auto max-w-5xl p-4 md:p-8'}, h(RequirementListPage)))))));
</script></body></html>`
const server = await createServer({ configFile: false, cacheDir: 'node_modules/.vite-lifecycle', resolve: { alias: { '@': resolve('src') } },
  mode: 'test', server: { host: '127.0.0.1', port: 0, open: false }, plugins: [react(), tailwindcss(), {
  name: 'requirement-lifecycle-browser-check', configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/lifecycle-check')) return next()
      res.setHeader('Content-Type', 'text/html')
      res.end(await server.transformIndexHtml('/lifecycle-check', html))
    })
  },
}] })
const project = { id: 'project-1', slug: 'delivery', name: 'Delivery', status: 'active' }
const asOf = '2026-12-04T12:00:00Z'
const date = (hour, minute = 0, day = 3) => `2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`
const statusSteps = [
  ['waiting_analysis', date(13)], ['analyzing', date(13)], ['waiting_execution', date(13, 15)],
  ['executing', date(13, 15)], ['waiting_acceptance', date(14, 15)], ['accepting', date(9, 0, 4)],
  ['executing', date(9, 20, 4)], ['waiting_acceptance', date(9, 50, 4)], ['accepting', date(9, 50, 4)], ['completed', date(10, 0, 4)],
]
const uuidPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
const reviewId = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d'
const workload = { task_count: 0, remaining_task_count: 0, unplanned_requirement_count: 1, estimate: { total: null, remaining: null, unestimated_tasks: 0, unestimated_tasks_remaining: 0 } }
const snapshot = (id, kind, index, minutes) => ({
  id, requirement_id: 'leaf', requested_by: reviewId, estimated_by: reviewId, kind, basis: 'remaining', state: 'succeeded',
  attempt: 1, scope_revision: 1, status_sequence: index + 1, cutoff_at: statusSteps[index][1],
  effective_seconds_at_cutoff: index === 2 ? 900 : 4500,
  input: { title: 'Export audit records', description: 'Validate two cancelled exports and retry failed results.', status: statusSteps[index][0] },
  result: { estimated_minutes: minutes, difficulty: 'Moderate', rationale: 'Includes reconciliation and one verification pass.', uncertainty: 'May require a second execution cycle.', skill_version: 'estimate-v1', reference_snapshot_ids: [] },
  current_at_submission: true, resolved_at: statusSteps[index][1], failure_reason: null,
})
const initial = snapshot('initial', 'initial', 2, 90)
const reestimate = snapshot('reestimate', 'reestimate', 4, 70)
let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true })
  const base = new URL('lifecycle-check', server.resolvedUrls.local[0])
  const capture = async (page, name) => {
    const dir = process.env.LIFECYCLE_SCREENSHOTS
    if (!dir) return
    await mkdir(dir, { recursive: true })
    await page.screenshot({ path: join(dir, name) })
  }
  const setup = async ({ stage = 2, locale = 'en-US', viewport = { width: 1360, height: 960 } } = {}) => {
    const page = await browser.newPage({ viewport, timezoneId: 'UTC', reducedMotion: 'reduce' })
    page.setDefaultTimeout(7000)
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.routeWebSocket('**/socket/**', () => {})
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const writes = []
    let leafStage = stage
    let leafDescription = 'Deliver readable reports and verify the exported audit data.'
    let scopeRevision = 1
    let latest = stage === 9 ? reestimate : null
    let rejectNext = false
    const leafState = () => statusSteps[leafStage][0]
    const dataFor = (id) => ({
      id, project_id: project.id, project, parent_id: null, child_count: id === 'parent' ? 2 : 0,
      title: id === 'leaf' ? 'Export audit records' : 'Reporting rollout', description: id === 'leaf' ? leafDescription : 'Ship the reporting workflow after the leaf requirements are accepted.',
      priority: 3, status: id === 'leaf' ? leafState() : 'accepting', status_sequence: id === 'leaf' ? leafStage + 1 : 6,
      scope_revision: id === 'leaf' ? scopeRevision : 1, stage: null, archived_at: null, inserted_at: statusSteps[0][1], updated_at: asOf,
      documents: [], workload,
      tracking: id === 'leaf' ? {
        kind: 'leaf', as_of: asOf, status_since: statusSteps[leafStage][1], effective_minutes: leafStage === 9 ? 135 : leafStage >= 4 ? 75 : 15,
        remaining_minutes: leafStage === 9 ? 0 : null, current_estimate: leafStage === 9 ? reestimate : null,
        latest_request: latest && { id: latest.id, state: latest.state, attempt: latest.attempt, failure_reason: latest.failure_reason },
      } : {
        kind: 'aggregate', as_of: asOf, total_leaves: 2, completed_leaves: leafStage === 9 ? 2 : 1, cancelled_leaves: 0,
        missing_estimates: leafStage === 9 ? 0 : 1, remaining_minutes: 0, effective_minutes: leafStage === 9 ? 195 : 75,
      },
    })
    const entriesFor = (id) => {
      const steps = statusSteps.slice(0, id === 'leaf' ? leafStage + 1 : 6)
      return steps.map(([status, occurred_at], index) => ({
        id: `${id}-${index}`, requirement_id: id, sequence: index + 1, scope_revision: 1, actor_id: null,
        from_status: steps[index - 1]?.[0] ?? null, to_status: status, occurred_at, command_id: null,
        source: 'rest', review_evidence: null, leaf_at_transition: id === 'leaf',
      }))
    }
    await page.route('**/api/v1/**', async (route) => {
      const req = route.request()
      const url = new URL(req.url())
      const path = url.pathname.slice('/api/v1'.length)
      const reply = (data, status = 200) => route.fulfill({ status, json: { data } })
      if (req.method() !== 'GET') {
        const body = req.postDataJSON()
        writes.push([path, body])
        if (path === '/projects/delivery/requirements/leaf' && req.method() === 'PATCH') {
          assert.deepEqual(body, { description: 'Include archived audit records.' })
          leafDescription = body.description
          scopeRevision++
          return reply(dataFor('leaf'))
        }
        if (path.endsWith('/transitions')) {
          assert.match(body.command_id, uuidPattern)
          assert.equal(body.expected_sequence, leafStage + 1)
          if (rejectNext) {
            rejectNext = false
            return route.fulfill({ status: 409, json: { error: 'requirement_version_conflict', message: 'Read again' } })
          }
          assert.equal(body.to_status, statusSteps[leafStage + 1][0])
          if (leafStage === 3) assert.deepEqual(body.review_evidence, { issue_id: reviewId, evidence: 'Release rc.1 verified across all acceptance criteria.' })
          leafStage++
          return reply(entriesFor('leaf').at(-1))
        }
        if (path.endsWith('/estimate-requests')) {
          assert.match(body.request_id, uuidPattern)
          assert.deepEqual({ ...body, request_id: 'id' }, { request_id: 'id', kind: 'initial', expected_sequence: 3, expected_scope_revision: 1 })
          latest = { ...initial, id: body.request_id, state: 'pending', result: null, estimated_by: null, resolved_at: null, current_at_submission: null }
          return reply(latest, 202)
        }
        if (path === `/requirements/leaf/estimate-requests/${latest?.id}/retry`) {
          assert.deepEqual(body, { expected_attempt: 1 })
          latest = { ...latest, state: 'pending', attempt: 2, failure_reason: null }
          return reply(latest, 202)
        }
        throw new Error(`Unexpected write ${path}`)
      }
      if (path === '/projects/delivery') return reply(project)
      if (path === '/projects') return reply([project])
      if (path === '/requirements') return reply(['leaf', 'parent'].map(dataFor))
      if (path === '/projects/delivery/requirements' && url.searchParams.get('parent_id') === 'parent') return reply([dataFor('leaf')])
      if (path === '/projects/delivery/requirements' || path === '/projects/delivery/tasks' || path === '/prompt_shortcuts') return reply([])
      const match = path.match(/^(?:\/projects\/delivery)?\/requirements\/(leaf|parent)(?:\/(status-log|estimate-history))?$/)
      if (match) {
        const [, id, section] = match
        if (section === 'status-log') return reply({ requirement_id: id, ...dataFor(id), as_of: asOf, effective_minutes: dataFor(id).tracking.effective_minutes, entries: entriesFor(id) })
        if (section === 'estimate-history') return reply({ requirement_id: id, calibration: [], snapshots: id === 'leaf' && leafStage === 9 ? [
          { snapshot: initial, comparison: { state: 'comparable', completion_sequence: 10, actual_minutes: 120, error_minutes: -30 } },
          { snapshot: reestimate, comparison: { state: 'comparable', completion_sequence: 10, actual_minutes: 60, error_minutes: 10 } },
        ] : [] })
        return reply(dataFor(id))
      }
      throw new Error(`Unexpected read ${path}`)
    })
    await page.goto(`${base}?locale=${locale}`)
    const open = async (title) => page.locator('button[aria-haspopup="dialog"]').filter({ hasText: title }).first().click()
    return { page, open, errors, writes, conflict: () => { rejectNext = true }, failEstimate: () => {
      latest = { ...latest, state: 'failed', failure_reason: 'Model unavailable. Try again.' }
    } }
  }

  const active = await setup()
  await active.open('Export audit records')
  const activePage = active.page
  const initialButton = activePage.getByRole('button', { name: 'Request initial estimate' })
  await initialButton.waitFor()
  assert.equal(active.writes.length, 0, 'Reading the requirement must not trigger an estimate')
  await initialButton.click()
  await activePage.getByRole('status').filter({ hasText: 'Estimate pending' }).waitFor()
  await activePage.getByRole('button', { name: 'Copy estimation handoff' }).click()
  const sent = active.writes[0][1].request_id
  await activePage.getByText('Copied', { exact: true }).waitFor()
  assert.match(await activePage.evaluate(() => navigator.clipboard.readText()), new RegExp(sent))
  active.failEstimate()
  await activePage.getByRole('button', { name: 'Refresh result' }).click()
  await activePage.getByText('Model unavailable. Try again.').waitFor()
  await capture(activePage, 'rinto-125-desktop-estimate-failed.png')
  await activePage.getByRole('button', { name: 'Retry this estimate' }).click()
  await activePage.getByRole('status').filter({ hasText: 'Estimate pending' }).waitFor()
  assert.deepEqual(active.writes[1], [`/requirements/leaf/estimate-requests/${sent}/retry`, { expected_attempt: 1 }])
  const trigger = activePage.getByRole('button', { name: 'Change status: Waiting for execution' })
  await trigger.focus()
  await activePage.keyboard.press('Enter')
  await activePage.getByRole('menuitem', { name: 'Executing', exact: true }).click()
  await activePage.getByRole('dialog', { name: 'Change requirement status' }).waitFor()
  await activePage.keyboard.press('Escape')
  await activePage.getByRole('dialog', { name: 'Change requirement status' }).waitFor({ state: 'hidden' })
  assert.equal(await trigger.evaluate((node) => document.activeElement === node), true)
  assert.equal(active.writes.length, 2, 'Cancelling must not send a transition')
  const change = async (from, to) => {
    const button = activePage.getByRole('button', { name: `Change status: ${from}`, exact: true })
    await button.press('Enter')
    await activePage.getByRole('menuitem', { name: to, exact: true }).click()
    return activePage.getByRole('dialog', { name: 'Change requirement status' })
  }
  active.conflict()
  await (await change('Waiting for execution', 'Executing')).getByRole('button', { name: 'Confirm' }).click()
  await activePage.getByText('This requirement changed.', { exact: false }).waitFor()
  assert.equal(await activePage.getByRole('button', { name: 'Confirm' }).isDisabled(), true)
  await activePage.getByRole('button', { name: 'Cancel', exact: true }).click()
  await activePage.getByRole('dialog', { name: 'Change requirement status' }).waitFor({ state: 'hidden' })
  await (await change('Waiting for execution', 'Executing')).getByRole('button', { name: 'Confirm' }).click()
  const review = await change('Executing', 'Waiting for acceptance')
  assert.equal(await review.getByRole('button', { name: 'Confirm' }).isDisabled(), true)
  await review.getByLabel('Multica lead issue ID').fill(reviewId)
  await review.getByLabel('Whole-item review pass evidence').fill('Release rc.1 verified across all acceptance criteria.')
  await review.getByRole('button', { name: 'Confirm' }).click()
  await activePage.getByRole('button', { name: 'Change status: Waiting for acceptance', exact: true }).waitFor()
  await activePage.getByRole('button', { name: 'Edit description', exact: true }).click()
  await activePage.getByRole('textbox', { name: 'Description', exact: true }).fill('Include archived audit records.')
  await activePage.getByRole('button', { name: 'Save', exact: true }).click()
  await activePage.getByText('Include archived audit records.', { exact: true }).waitFor()
  assert.equal(active.writes.filter(([path]) => path.endsWith('estimate-requests')).length, 1, 'Transitions and scope edits must not auto-estimate')
  assert.deepEqual(active.errors, [])
  await activePage.close()

  const done = await setup({ stage: 9, locale: 'zh-CN', viewport: { width: 390, height: 844 } })
  await done.open('Export audit records')
  const lifecycle = done.page.getByRole('region', { name: '状态与估时' })
  await lifecycle.getByText('135 分钟', { exact: true }).waitFor()
  await lifecycle.getByText('估值历史', { exact: true }).click()
  await lifecycle.getByText(/初估 · 90 分钟/).waitFor()
  await lifecycle.getByText(/重估 · 70 分钟/).waitFor()
  await lifecycle.getByText('截点后实际：120 分钟 · 估值减实际：-30 分钟', { exact: true }).waitFor()
  const finalComparison = lifecycle.getByText('截点后实际：60 分钟 · 估值减实际：+10 分钟', { exact: true })
  await lifecycle.evaluate((node) => node.scrollIntoView({ block: 'start' }))
  assert.equal(await finalComparison.isVisible(), true)
  await capture(done.page, 'rinto-125-mobile-history.png')
  await lifecycle.getByText('状态日志', { exact: true }).click()
  await lifecycle.getByText('验收 → 执行', { exact: false }).waitFor()
  await done.page.keyboard.press('Escape')
  await done.page.getByRole('dialog').waitFor({ state: 'hidden' })
  await done.open('Reporting rollout')
  const aggregate = done.page.getByRole('region', { name: '状态与估时' })
  await aggregate.getByText('子项 2/2 已完成', { exact: true }).waitFor()
  await done.page.getByRole('button', { name: '变更状态：验收' }).waitFor()
  assert.equal(await aggregate.getByRole('button', { name: '发起初估' }).count(), 0)
  assert.equal(await aggregate.getByRole('button', { name: '发起重估' }).count(), 0)
  assert.equal(await done.page.evaluate(() => document.documentElement.scrollWidth), 390)
  await capture(done.page, 'rinto-125-mobile-parent.png')
  assert.deepEqual(done.writes, [])
  assert.deepEqual(done.errors, [])
  console.log('Requirement lifecycle: status evidence and 409, estimate handoff/failure/retry, 135/120/60 history and parent rollup passed in Chromium.')
} finally {
  await browser?.close()
  await server.close()
}
