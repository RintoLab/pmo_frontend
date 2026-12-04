// Run from the frontend root: CHROME_PATH=/path/to/chrome node scripts/check-requirement-multica-issues.mjs
// The actual RequirementCard renders and opens URLs from a controlled detail response.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const html = `<!doctype html><html lang="zh-CN"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body><div id="root"></div><script type="module">
import { createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { FlashProvider } from '/src/components/ui/flash.tsx'
import { useRequirementCards } from '/src/hooks/RequirementCardsContext.ts'
import { I18nContext } from '/src/i18n/context.ts'
import { translate } from '/src/i18n/index.ts'
import { RequirementCardsProvider } from '/src/pages/requirements/RequirementCardsProvider.tsx'
import '/src/index.css'
function Trigger() {
  const cards = useRequirementCards()
  return h('button', { onClick: () => cards.open({ slug: 'alpha', id: 'requirement-a' }) }, '打开需求')
}
const locale = 'zh-CN'
createRoot(document.getElementById('root')).render(h(BrowserRouter, null,
  h(I18nContext.Provider, {value: {locale, setLocale() {}, t: (key, params) => translate(locale, key, params)}},
    h(FlashProvider, null, h(RequirementCardsProvider, null, h(Trigger))))))
</script></body></html>`

const server = await createServer({
  mode: 'test',
  server: { host: '127.0.0.1', port: 0, open: false },
  plugins: [{
    name: 'requirement-multica-issues-check',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url !== '/') return next()
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.end(await server.transformIndexHtml('/', html))
      })
    },
  }],
})

const project = { id: 'project-a', slug: 'alpha', name: 'Alpha 项目', status: 'active' }
const issueX = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d'
const issueY = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1e'
const issueZ = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1f'
const originalX = `https://multica-a.test/fixture/issues/${issueX}`
const originalY = `https://multica-a.test/fixture/issues/${issueY}`
// Intentionally use a different route/query in the replaced payload so a test
// cannot pass if the frontend reconstructs any part of the URL itself.
const updatedX = `https://multica-b.test/fixture/issue-view?id=${issueX}`
const detail = {
  id: 'requirement-a', project_id: project.id, project, title: '整理项目交付流程',
  description: '需求说明与已有文档、子需求、任务继续独立展示。', parent_id: null, child_count: 0,
  status_sequence: 1, scope_revision: 1,
  tracking: { kind: 'leaf', effective_minutes: 0, remaining_minutes: null, current_estimate: null, latest_request: null, as_of: '2026-10-01T00:00:00Z', status_since: '2026-10-01T00:00:00Z' },
  priority: 3, status: 'waiting_analysis', stage: null, documents: [], archived_at: null,
  inserted_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z',
  workload: { task_count: 0, remaining_task_count: 0, unplanned_requirement_count: 1,
    estimate: { total: null, remaining: null, unestimated_tasks: 0, unestimated_tasks_remaining: 0 } },
}

let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  const errors = []
  const externalReads = []
  let issues = []
  page.on('pageerror', (error) => errors.push(error.message))
  await context.route(/^https:\/\/multica-[ab]\.test\//, (route) => {
    externalReads.push(route.request().url())
    return route.fulfill({ contentType: 'text/plain', body: 'Fixture issue detail' })
  })
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (route.request().method() === 'GET') {
      if (path === '/api/v1/projects/alpha') return route.fulfill({ json: { data: project } })
      if (path === '/api/v1/projects/alpha/requirements/requirement-a') {
        return route.fulfill({ json: { data: { ...detail, multica_issues: issues } } })
      }
      if (['/api/v1/projects/alpha/requirements', '/api/v1/projects/alpha/tasks', '/api/v1/prompt_shortcuts'].includes(path)) {
        return route.fulfill({ json: { data: [] } })
      }
    }
    errors.push(`Unexpected API: ${route.request().method()} ${path}`)
    return route.fulfill({ status: 500, json: { error: 'unexpected_test_request' } })
  })

  const dialog = page.getByRole('dialog')
  const section = dialog.getByRole('region', { name: '关联 Multica issue' })
  const link = (id) => section.getByRole('link', { name: id, exact: true })
  async function openCard() {
    await page.getByRole('button', { name: '打开需求' }).click()
    await section.waitFor()
  }
  async function navigateLink(activate, expectedUrl) {
    const popupPromise = page.waitForEvent('popup')
    await activate()
    const popup = await popupPromise
    await popup.waitForLoadState()
    assert.equal(popup.url(), expectedUrl)
    assert.equal(await popup.evaluate(() => window.opener), null)
    await popup.close()
    assert.equal(await dialog.isVisible(), true)
  }
  async function screenshot(name) {
    const directory = process.env.SCREENSHOT_DIR
    if (!directory) return
    await mkdir(directory, { recursive: true })
    await dialog.screenshot({ path: join(directory, `${name}.png`), animations: 'disabled' })
  }

  await page.goto(server.resolvedUrls.local[0])
  await openCard()
  await section.getByText('暂无关联 issue').waitFor()
  assert.equal(await section.getByRole('link').count(), 0)
  await dialog.getByRole('heading', { name: '相关文档' }).waitFor()
  await screenshot('multica-issues-empty-desktop')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })

  issues = [{ issue_id: issueX, url: originalX }, { issue_id: issueY, url: originalY }, { issue_id: issueZ, url: null }]
  await openCard()
  assert.equal(await section.getByRole('listitem').count(), 3)
  assert.equal(await section.getByRole('link').count(), 2)
  await section.getByRole('listitem').filter({ hasText: issueZ }).getByText('未配置 Multica 网页地址').waitFor()
  assert.equal(await link(issueZ).count(), 0)
  assert.deepEqual(externalReads, [], 'Rendering the card must not request Multica')
  await screenshot('multica-issues-linked-desktop')
  await navigateLink(() => link(issueX).click(), originalX)
  await link(issueY).focus()
  await navigateLink(() => page.keyboard.press('Enter'), originalY)

  issues = [{ issue_id: issueX, url: updatedX }, { issue_id: issueY, url: null }]
  await page.setViewportSize({ width: 375, height: 812 })
  await page.reload()
  await openCard()
  assert.equal(await link(issueX).getAttribute('href'), updatedX)
  assert.equal(await link(issueY).count(), 0)
  assert.equal(await section.evaluate((element) => element.scrollWidth <= element.clientWidth), true)
  await screenshot('multica-issues-domain-change-mobile')
  await navigateLink(() => link(issueX).click(), updatedX)
  assert.deepEqual(externalReads, [originalX, originalY, updatedX])
  assert.deepEqual(errors, [])
  console.log('RequirementCard Multica issues: empty state, multiple links, null URL, keyboard, and refreshed URL passed.')
} finally {
  await browser?.close()
  await server.close()
}
