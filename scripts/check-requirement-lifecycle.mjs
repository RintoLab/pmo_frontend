// Chromium against the real requirement list/card and v0.16 responses.
// Set CHROME_PATH and optionally LIFECYCLE_SCREENSHOTS. The live mode is for the isolated Phoenix SQL fixture only.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const [mode, port, slug, leafId] = process.argv.slice(2)
if (mode) {
  assert.equal(mode, '--live')
  assert.match(port, /^\d{1,5}$/)
  assert.ok(Number(port) > 0 && Number(port) <= 65535)
  assert.ok(slug)
  assert.match(leafId, /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i)
}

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
  }],
})
const project = { id: 'project-1', slug: 'delivery', name: 'Delivery', status: 'active' }
const t0 = '2026-12-03T13:00:00Z'
const asOf = '2026-12-04T12:00:00Z'
const statusSteps = [
  ['waiting_analysis', t0], ['analyzing', t0], ['waiting_execution', '2026-12-03T13:15:00Z'],
  ['executing', '2026-12-03T13:15:00Z'], ['waiting_acceptance', '2026-12-03T14:15:00Z'],
  ['accepting', '2026-12-04T09:00:00Z'], ['executing', '2026-12-04T09:20:00Z'],
  ['waiting_acceptance', '2026-12-04T09:50:00Z'], ['accepting', '2026-12-04T09:50:00Z'], ['completed', '2026-12-04T10:00:00Z'],
]
const uuidPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
const reviewId = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d'
const workload = { task_count: 0, remaining_task_count: 0, unplanned_requirement_count: 1, estimate: { total: null, remaining: null, unestimated_tasks: 0, unestimated_tasks_remaining: 0 } }
const totals = { optimistic: 30, likely: 60, pessimistic: 120, expected: 65 }
const leafEstimate = { ...totals, difficulty: 5 }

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
  const newPage = async (viewport) => {
    const page = await browser.newPage({ viewport, timezoneId: 'UTC', reducedMotion: 'reduce' })
    page.setDefaultTimeout(10_000)
    await page.routeWebSocket('**/socket/**', () => {})
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    return { page, errors }
  }
  const openCard = (page, title) => page.locator('button[aria-haspopup="dialog"]').filter({ hasText: title }).first().click()
  const panelFor = (page) => page.getByRole('region', { name: 'Lifecycle & estimates' })
  const inspectLeaf = async (page) => {
    const panel = panelFor(page)
    await panel.getByText('PERT estimate: 65 min', { exact: true }).waitFor()
    await panel.getByText('Difficulty: 5', { exact: true }).waitFor()
    for (const [label, amount] of [['Optimistic', 30], ['Most likely', 60], ['Pessimistic', 120]]) {
      assert.equal(await panel.locator('dt').filter({ hasText: label }).evaluate(node => node.nextElementSibling.textContent), `${amount} min`)
    }
    await panel.getByText('135 min', { exact: true }).waitFor()
    for (const absent of ['Request initial estimate', 'Request new estimate', 'Retry this estimate', 'Estimate history']) {
      assert.equal(await panel.getByText(absent, { exact: true }).count(), 0)
    }
    await panel.getByText('Status log', { exact: true }).click()
    await panel.getByRole('listitem').filter({ hasText: /#7\s*Accepting → Executing/ }).waitFor()
    return panel
  }

  if (mode === '--live') {
    const { page, errors } = await newPage({ width: 1360, height: 960 })
    const failures = []
    await page.route('**/api/v1/**', async (route) => {
      const request = route.request()
      assert.equal(request.method(), 'GET', 'Live browser check must be read-only')
      const { pathname, search } = new URL(request.url())
      assert.ok(pathname.startsWith('/api/v1/'))
      const response = await route.fetch({ url: `http://127.0.0.1:${port}${pathname}${search}`, maxRedirects: 0,
        headers: { authorization: 'Bearer test-actor-token' } })
      if (!response.ok()) failures.push(`${response.status()} ${pathname}`)
      await route.fulfill({ response })
    })
    await page.goto(`${base}?${new URLSearchParams({ project: slug, requirement: leafId })}`)
    await inspectLeaf(page)
    await capture(page, 'rinto-125-v016-live-leaf.png')
    assert.deepEqual(failures, [])
    assert.deepEqual(errors, [])
    console.log('PASS: real Phoenix HTTP rendered 30 / 60 / 120, difficulty 5, PERT 65 and status log / 135 min.')
  } else {
    const setup = async ({ stage = 2, width = 1360, height = 960 } = {}) => {
      const { page, errors } = await newPage({ width, height })
      const writes = []
      let leafStage = stage
      let description = 'Deliver readable reports and verify the exported audit data.'
      let rejectNext = false
      const dataFor = (id) => ({
        id, project_id: project.id, project, parent_id: null, child_count: id === 'parent' ? 2 : 0,
        title: { leaf: 'Export audit records', parent: 'Reporting rollout', unknown: 'Export template' }[id], description,
        priority: 3, status: id === 'leaf' ? statusSteps[leafStage][0] : 'accepting', status_sequence: id === 'leaf' ? leafStage + 1 : 6,
        stage: null, archived_at: null, inserted_at: t0, updated_at: asOf, documents: [], workload,
        tracking: id === 'parent' ? {
          kind: 'aggregate', as_of: asOf, total_leaves: 2, completed_leaves: 1, cancelled_leaves: 0,
          missing_estimates: 1, estimate: totals, effective_minutes: 75,
        } : {
          kind: 'leaf', as_of: asOf, status_since: statusSteps[leafStage][1], effective_minutes: id === 'leaf' && leafStage === 9 ? 135 : 15,
          estimate: id === 'leaf' ? leafEstimate : null,
        },
      })
      const entriesFor = (id) => statusSteps.slice(0, id === 'leaf' ? leafStage + 1 : 6).map(([status, occurred_at], index) => ({
        id: `${id}-${index}`, requirement_id: id, sequence: index + 1, actor_id: null,
        from_status: statusSteps[index - 1]?.[0] ?? null, to_status: status, occurred_at, command_id: null,
        source: 'rest', review_evidence: null, leaf_at_transition: id === 'leaf',
      }))
      await page.route('**/api/v1/**', async (route) => {
        const request = route.request()
        const url = new URL(request.url())
        const path = url.pathname.slice('/api/v1'.length)
        const reply = (data) => route.fulfill({ json: { data } })
        if (request.method() !== 'GET') {
          const body = request.postDataJSON()
          writes.push([path, body])
          if (path === '/projects/delivery/requirements/leaf' && request.method() === 'PATCH') {
            assert.deepEqual(body, { description: 'Include archived audit records.' })
            description = body.description
            return reply(dataFor('leaf'))
          }
          if (path === '/requirements/leaf/transitions') {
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
          throw new Error(`Unexpected write ${path}`)
        }
        if (path === '/projects/delivery') return reply(project)
        if (path === '/projects') return reply([project])
        if (path === '/requirements') return reply(['leaf', 'parent', 'unknown'].map(dataFor))
        if (path === '/projects/delivery/requirements' || path === '/projects/delivery/tasks' || path === '/prompt_shortcuts') return reply([])
        const match = path.match(/^(?:\/projects\/delivery)?\/requirements\/(leaf|parent|unknown)(?:\/(status-log))?$/)
        if (match) {
          const [, id, section] = match
          const row = dataFor(id)
          if (!section) return reply(row)
          return reply({ requirement_id: id, status: row.status, status_sequence: row.status_sequence, as_of: asOf,
            effective_minutes: row.tracking.effective_minutes, entries: entriesFor(id) })
        }
        throw new Error(`Unexpected read ${path}`)
      })
      await page.goto(base.href)
      return { page, errors, writes, conflict: () => { rejectNext = true } }
    }
    const active = await setup()
    const page = active.page
    await page.locator('button[aria-haspopup="dialog"]').filter({ hasText: 'Export audit records' }).getByText('PERT estimate: 65 min').waitFor()
    await page.locator('button[aria-haspopup="dialog"]').filter({ hasText: 'Export template' }).getByText('Not estimated', { exact: true }).waitFor()
    await openCard(page, 'Export audit records')
    const trigger = page.getByRole('button', { name: 'Change status: Waiting for execution' })
    await trigger.press('Enter')
    await page.getByRole('menuitem', { name: 'Executing', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Change requirement status' })
    await dialog.waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await trigger.evaluate((node) => document.activeElement === node), true)
    assert.equal(active.writes.length, 0)
    const change = async (from, to) => {
      await page.getByRole('button', { name: `Change status: ${from}`, exact: true }).press('Enter')
      await page.getByRole('menuitem', { name: to, exact: true }).click()
      return dialog
    }
    active.conflict()
    await (await change('Waiting for execution', 'Executing')).getByRole('button', { name: 'Confirm' }).click()
    await dialog.getByText('This requirement changed.', { exact: false }).waitFor()
    assert.equal(await dialog.getByRole('button', { name: 'Confirm' }).isDisabled(), true)
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    await (await change('Waiting for execution', 'Executing')).getByRole('button', { name: 'Confirm' }).click()
    const review = await change('Executing', 'Waiting for acceptance')
    assert.equal(await review.getByRole('button', { name: 'Confirm' }).isDisabled(), true)
    await review.getByLabel('Multica lead issue ID').fill(reviewId)
    await review.getByLabel('Whole-item review pass evidence').fill('Release rc.1 verified across all acceptance criteria.')
    await review.getByRole('button', { name: 'Confirm' }).click()
    await page.getByRole('button', { name: 'Change status: Waiting for acceptance', exact: true }).waitFor()
    await page.getByRole('button', { name: 'Edit description', exact: true }).click()
    await page.getByRole('textbox', { name: 'Description', exact: true }).fill('Include archived audit records.')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByText('Include archived audit records.', { exact: true }).waitFor()
    await panelFor(page).getByText('PERT estimate: 65 min').waitFor()
    assert.equal(active.writes.length, 4, 'Only explicit status commands and the metadata edit are sent')
    assert.deepEqual(active.errors, [])
    await page.close()

    const done = await setup({ stage: 9, width: 390, height: 844 })
    await openCard(done.page, 'Export audit records')
    await inspectLeaf(done.page)
    await capture(done.page, 'rinto-125-v016-mobile-leaf.png')
    await done.page.keyboard.press('Escape')
    await done.page.getByRole('dialog').waitFor({ state: 'hidden' })
    await openCard(done.page, 'Reporting rollout')
    const aggregate = panelFor(done.page)
    await aggregate.getByText('Known PERT subtotal: 65 min', { exact: true }).waitFor()
    await aggregate.getByText('Unestimated leaves: 1', { exact: true }).waitFor()
    await aggregate.getByText('Leaves completed: 1/2', { exact: true }).waitFor()
    assert.equal(await aggregate.getByText(/Difficulty:/).count(), 0)
    assert.equal(await done.page.evaluate(() => document.documentElement.scrollWidth), 390)
    await capture(done.page, 'rinto-125-v016-mobile-parent.png')
    assert.deepEqual(done.writes, [])
    assert.deepEqual(done.errors, [])
    console.log('Requirement lifecycle: status evidence and 409, PERT 65 with three points and difficulty, log 135, and partial aggregate passed in Chromium.')
  }
} finally {
  await browser?.close()
  await server.close()
}
