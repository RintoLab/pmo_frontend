// Run after pnpm build: node scripts/check-knowledge-confirmation.mjs
// Uses only a loopback HTTP fixture; no PMO credentials or services required.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const root = resolve('dist')
const timestamp = '2026-11-29T06:40:00.000Z'
const source = { channel: 'mcp', topic_id: 'actual-topic', source: 'caller-issue' }
const habit = { id: 'h1', body: 'Preserve verification evidence', reference: 'SCENE-42', registered_at: timestamp, registered_via: source,
  archived_at: timestamp, archived_by: 'agent-record', confirmed_at: null, confirmed_by: null,
  skills: [{ id: 's1', name: 'Recorded skill', artifact_ref: 'https://example.test/skill' }] }
const project = { id: 'p1', slug: 'sandbox', name: 'Test project', status: 'active', description: '' }
const secondProject = { ...project, id: 'p2', slug: 'another', name: 'Another project' }
const archivedProject = { ...project, id: 'p3', slug: 'retired', name: 'Retired project', status: 'archived' }
const revision = (id, base, confirmed = false) => ({
  id, base_revision_id: base, statement: `Statement ${id}`, evidence: `https://example.test/${id}`,
  proposed_at: timestamp, proposed_via: source, state: confirmed ? 'current' : 'pending', confirmed_at: confirmed ? timestamp : null, confirmed_by: confirmed ? 'human-1' : null,
})
const fact = (id, subject, current, pending) => ({
  id, subject, project_id: project.id, applies_to: '0.8.5', registered_via: source,
  current_revision_id: current?.id ?? null, current, pending, history: [], archived_at: null, archived_by: null,
})
const first = fact('first', 'First registration example', null, [revision('F', null)])
const concurrent = fact('parallel', 'Parallel correction example', revision('A', null, true), [revision('B', 'A'), revision('C', 'A')])
concurrent.history.push({ ...revision('H', null, true), state: 'historical' })
const facts = [first, concurrent]
const second = { ...fact('second', 'Parallel fact in another project', revision('Other', null, true), [revision('Other-pending', 'Other')]),
  project_id: secondProject.id }
const archived = { ...fact('retired-fact', 'Historical reference', revision('Retired', null, true), []),
  project_id: archivedProject.id, archived_at: timestamp, history: [{ ...revision('Retired-history', null, true), state: 'historical' }] }
const factsByProject = { p1: facts, p2: [second], p3: [archived] }
const projectLabel = { id: '6adbc679-3e4f-4132-93d3-9f6abbb242ab', name: 'project', value: 'sandbox' }
const topicLabel = { id: 'd5bd141a-14b1-4fac-9247-ac3c58ca8f6a', name: 'topic', value: 'verification' }
const unusedLabel = { id: 'fb1bb797-ee0b-48c2-9b83-46f7c7263300', name: 'topic', value: 'unused' }
const labels = [projectLabel, topicLabel, unusedLabel]
const bindings = { [projectLabel.id]: [second.id], [topicLabel.id]: [first.id, archived.id] }
const actions = []
const sessionRequests = []
let rejectHabit = true
let rejectArchive = true
const htmlTypes = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml' }
let origin
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, origin)
    const path = url.pathname.slice('/api/v1'.length)
    if (!url.pathname.startsWith('/api/v1/')) {
      if (url.pathname === '/config.json') {
        res.writeHead(200, { 'content-type': 'application/json' })
        return res.end(JSON.stringify({ apiToken: 'fixture-shared-token', resourceLinkAllowedHosts: [] }))
      }
      const filename = url.pathname.includes('.') ? resolve(root, '.' + url.pathname) : resolve(root, 'index.html')
      assert(filename.startsWith(root + '/'))
      const content = readFileSync(filename)
      res.writeHead(200, { 'content-type': htmlTypes[filename.split('.').at(-1)] ?? 'application/octet-stream' })
      return res.end(content)
    }

    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    const data = (body) => send(200, { data: body })
    const fail = (status, code) => send(status, { error: code })
    if (path === '/confirmation-session') {
      sessionRequests.push(req.method)
      return fail(404, 'not_found')
    }
    if (req.method === 'POST') {
      const buffers = []
      for await (const buffer of req) buffers.push(buffer)
      const input = JSON.parse(Buffer.concat(buffers))
      assert.equal(req.headers['x-csrf-token'], undefined)
      assert.equal(req.headers.cookie, undefined)
      if (req.headers.authorization !== 'Bearer fixture-shared-token') return fail(401, 'unauthorized')
      if (path === '/habits/h1/confirm') {
        assert.deepEqual(input, {})
        if (rejectHabit) {
          rejectHabit = false
          actions.push(['habit-unauthorized'])
          return fail(401, 'unauthorized')
        }
        actions.push(['habit'])
        habit.confirmed_at = timestamp
        return send(200, habit)
      }
      if (path === '/projects/p1/facts/archive') {
        if (input.ids?.[0] === 'first') {
          assert.deepEqual(input, { ids: ['first'] })
          // Synthetic HTTP conflict to exercise recovery regardless of when Phoenix emits 409.
          first.archived_by = 'other-human'
          first.archived_at = timestamp
          actions.push(['archive-conflict'])
          return fail(409, 'fact_archived')
        }
        assert.deepEqual(input, { ids: ['parallel'] })
        if (rejectArchive) {
          rejectArchive = false
          actions.push(['archive-forbidden'])
          return fail(403, 'forbidden')
        }
        actions.push(['archive'])
        concurrent.archived_at = timestamp
        return send(200, [concurrent])
      }
      const target = /^\/projects\/p1\/facts\/([^/]+)\/revisions\/([^/]+)\/confirm$/.exec(path)
      if (target) {
        const [, id, revisionId] = target
        const record = facts.find((item) => item.id === id)
        assert.deepEqual(Object.keys(input), ['expected_current_revision_id'])
        const expected = input.expected_current_revision_id
        actions.push(['fact', revisionId, expected])
        if (expected !== record.current_revision_id) return fail(409, 'fact_revision_conflict')
        const candidate = record.pending.find((item) => item.id === revisionId)
        assert(candidate)
        if (record.current) record.history.push({ ...record.current, state: 'historical' })
        record.history.push(...record.pending.filter((item) => item !== candidate).map((item) => ({ ...item, state: 'stale' })))
        record.current = { ...candidate, state: 'current', confirmed_at: timestamp }
        record.current_revision_id = record.current.id
        record.pending = []
        return send(200, record)
      }
    }
    if (path === '/projects/sandbox') return data(project)
    if (path === '/projects/retired') return data(archivedProject)
    if (path === '/projects') return data([project, secondProject])
    if (path === '/facts') {
      if (req.headers.authorization !== 'Bearer fixture-shared-token') return fail(401, 'unauthorized')
      const labelId = url.searchParams.get('label_id')
      assert(Array.from(url.searchParams.keys()).every(key => key === 'label_id'))
      if (labelId !== null && !/^[a-f\d-]{36}$/i.test(labelId)) return fail(422, 'validation_error')
      const all = Object.values(factsByProject).flat()
      return send(200, labelId === null ? all : all.filter(item => bindings[labelId]?.includes(item.id)))
    }
    if (path.startsWith('/projects/') && !path.includes('/facts')) return fail(404, 'not_found')
    if (path === '/habits') {
      const confirmed = url.searchParams.get('confirmed')
      const archived = url.searchParams.get('archived')
      return send(200, [habit].filter((item) => (confirmed === null || confirmed === Boolean(item.confirmed_at).toString()) &&
        (archived === null || archived === Boolean(item.archived_at).toString())))
    }
    if (path === '/labels') return send(200, labels)
    if (path === '/habits/h1/labels') return send(200, [])
    if (path === '/habits/h1') return send(200, habit)
    if (path === '/skills') return send(200, habit.skills)
    if (path === '/skills/s1') return send(200, { ...habit.skills[0], habits: [habit] })
    const factRoute = /^\/projects\/([^/]+)\/facts(?:\/([^/]+))?$/.exec(path)
    if (factRoute) {
      const [, projectId, target] = factRoute
      const scoped = factsByProject[projectId]
      if (!scoped) return fail(404, 'not_found')
      if (!target) return send(200, url.searchParams.has('state') ? scoped.filter((item) => item.pending.length) : scoped)
      if (target === 'search') {
        const q = url.searchParams.get('q')
        if (q === 'index') return fail(503, 'fact_index_updating')
        if (q === 'offline') return fail(503, 'ai_unavailable')
        return send(200, scoped.filter((item) => item.current && !item.archived_at && item.subject.includes(q))
          .map((item) => ({
            fact_id: item.id, revision_id: item.current.id, subject: item.subject,
            statement: item.current.statement, applies_to: item.applies_to,
            evidence: { fact_id: item.id, revision_id: item.current.id },
          })))
      }
      const record = scoped.find(item => item.id === target)
      return record ? send(200, record) : fail(404, 'not_found')
    }
    return data([])
  } catch (err) {
    console.error(err)
    res.writeHead(500).end()
  }
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
origin = 'http://127.0.0.1:' + server.address().port
let browser
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync),
    headless: true,
  })
  const desktop = { width: 1280, height: 900 }
  const context = await browser.newContext({ locale: 'en-US', viewport: desktop })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const factUrl = (id) => origin + '/projects/sandbox?tab=facts' + (id ? '&fact=' + id : '')
  const checkText = (tab, value) => tab.getByText(value, { exact: true }).first().waitFor()
  const confirm = (tab) => tab.locator('[data-action-id="fact.confirm"]')
  const archive = (tab) => tab.getByRole('button', { name: 'Archive this fact', exact: true })
  const icons = page.getByRole('navigation', { name: 'Main navigation' })
  const panel = page.getByRole('complementary', { name: 'Context panel' })
  const library = (tab) => tab.getByRole('navigation', { name: 'Knowledge library', exact: true })
  const labelPicker = panel.getByRole('button', { name: 'Filter by label' })
  const pickLabel = async (name) => {
    await labelPicker.press('Enter')
    await page.getByRole('menuitemradio', { name, exact: true }).press('Enter')
  }
  const trail = page.getByRole('navigation', { name: 'Workbench path' })
  const capture = (tab, name) => process.env.WORKBENCH_SCREENSHOTS && tab.screenshot({
    path: resolve(process.env.WORKBENCH_SCREENSHOTS, `${name}.png`), animations: 'disabled',
  })
  const saved = 'Action saved.'
  const acknowledgeSaved = async (tab) => {
    const footer = tab.getByRole('contentinfo')
    await checkText(footer, saved)
    assert.equal(await tab.getByRole('main').getByText(saved, { exact: true }).count(), 0)
    await footer.getByRole('button', { name: 'Clear', exact: true }).click()
  }
  const habitConfirm = page.locator('[data-action-id="habit.confirm"]')
  await page.goto(origin + '/skills')
  await icons.getByRole('link', { name: 'Knowledge library', exact: true }).click()
  await panel.getByRole('link', { name: 'Recorded skills' }).waitFor()
  await page.getByRole('link', { name: habit.body }).waitFor()
  await page.getByRole('link', { name: habit.body }).click()
  await trail.getByText(habit.body, { exact: true }).waitFor()
  await checkText(page, 'SCENE-42')
  await checkText(page, 'Archived')
  await checkText(page, 'mcp')
  await checkText(page, 'The habit will stay archived and outside the temporary skill after confirmation.')
  assert.deepEqual(actions, [])
  await capture(page, 'habit-before-confirm')

  await habitConfirm.click()
  await checkText(page, 'HTTP 401 · unauthorized')
  await checkText(page, 'Restore the required authentication and try again.')
  await checkText(page, 'Pending confirmation')
  assert.equal(await page.getByText(saved, { exact: true }).count(), 0)
  assert.equal(await page.getByRole('dialog').count(), 0)
  await habitConfirm.click()
  await acknowledgeSaved(page)
  await checkText(page, 'Confirmed')
  await checkText(page, 'Archived')
  await page.getByText(/^Confirmed · [^·]+$/).waitFor()
  await page.getByText(/^Archived · agent-record · /).waitFor()
  assert.deepEqual(actions, [['habit-unauthorized'], ['habit']])
  await page.getByRole('link', { name: 'Recorded skill', exact: true }).click()
  await page.getByRole('link', { name: habit.body }).click()
  await checkText(page, 'SCENE-42')
  console.log('PASS habit confirmation without a session; 401 is not success; archive state and historical actor remain')

  const knowledgeRequests = []
  page.on('request', request => {
    const { pathname, search } = new URL(request.url())
    if (/^\/api\/v1\/(facts|labels|projects)(\/|$)/.test(pathname)) knowledgeRequests.push(pathname + search)
  })
  const libraryLink = (name) => library(page).getByRole('link', { name, exact: true })
  const checkLibrary = async (current) => {
    await libraryLink(current).and(page.locator('[aria-current="page"]')).waitFor()
    assert.deepEqual(await library(page).getByRole('link').allTextContents(), ['Habits', 'Recorded skills', 'Facts'])
  }
  const main = page.getByRole('main')
  const factRows = () => main.getByRole('list').getByRole('link')
  const backToList = page.getByRole('link', { name: 'Back to list', exact: true })

  await checkLibrary('Habits')
  await libraryLink('Facts').click()
  await checkLibrary('Facts')
  await checkText(main, archived.subject)
  await labelPicker.waitFor()
  assert.equal(await labelPicker.textContent(), 'All')
  assert.equal(await main.getByRole('button', { name: 'Filter by label' }).count(), 0)
  assert.equal(await factRows().count(), 4)
  await checkText(main, 'Archived')
  assert.equal(await main.getByLabel('Select a project').count(), 0)
  assert.equal(await main.getByLabel('Question to look up').count(), 0)
  assert.equal(await main.getByRole('link', { name: 'Pending confirmation' }).count(), 0)
  assert.equal(new URL(page.url()).search, '')
  assert.deepEqual(knowledgeRequests.sort(), ['/api/v1/facts', '/api/v1/labels'])
  await capture(page, 'facts-library-desktop')

  await pickLabel('project=sandbox')
  await page.waitForURL(`**/facts?label_id=${projectLabel.id}`)
  await main.getByRole('link', { name: new RegExp(first.subject) }).waitFor({ state: 'hidden' })
  await main.getByRole('link', { name: new RegExp(second.subject) }).waitFor()
  assert.equal(await factRows().count(), 1)
  assert.equal(new URL(page.url()).search, `?label_id=${projectLabel.id}`)
  assert.equal(knowledgeRequests.at(-1), `/api/v1/facts?label_id=${projectLabel.id}`)
  await factRows().first().click()
  await main.getByRole('heading', { name: second.subject }).waitFor()
  await checkLibrary('Facts')
  assert.equal(knowledgeRequests.at(-1), `/api/v1/projects/p2/facts/${second.id}`)
  await backToList.click()
  await main.getByRole('link', { name: new RegExp(second.subject) }).waitFor()
  assert.equal(new URL(page.url()).search, `?label_id=${projectLabel.id}`)
  assert.equal(await factRows().count(), 1)

  await pickLabel('topic=verification')
  await checkText(main, first.subject)
  await checkText(main, archived.subject)
  assert.equal(await factRows().count(), 2)
  const clearChip = main.getByRole('button', { name: /^Clear label filter:/ })
  const results = main.getByRole('region', { name: 'Facts', exact: true })
  assert.equal(await clearChip.count(), 0)
  await capture(page, 'facts-label-sidebar-desktop')
  await panel.getByRole('button', { name: 'Hide context panel', exact: true }).press('Enter')
  await panel.waitFor({ state: 'hidden' })
  await clearChip.waitFor()
  assert.equal(await clearChip.textContent(), 'topic=verification')
  assert.equal(await factRows().count(), 2)
  await capture(page, 'facts-label-collapsed-desktop')
  await clearChip.press('Enter')
  await main.getByRole('link', { name: new RegExp(second.subject) }).waitFor()
  assert.equal(await factRows().count(), 4)
  assert.equal(await results.evaluate(node => node === document.activeElement), true)
  assert.equal(new URL(page.url()).search, '')
  await page.getByRole('button', { name: 'Show context panel', exact: true }).press('Enter')
  await labelPicker.waitFor()
  assert.equal(await labelPicker.textContent(), 'All')
  await pickLabel('topic=verification')
  await main.getByRole('link', { name: new RegExp(second.subject) }).waitFor({ state: 'hidden' })
  await checkText(main, archived.subject)

  await page.setViewportSize({ width: 390, height: 844 })
  await clearChip.waitFor()
  await capture(page, 'facts-label-collapsed-mobile')
  assert.equal(await main.evaluate(node => node.scrollWidth), await main.evaluate(node => node.clientWidth))
  const factsMobileToggle = page.getByRole('button', { name: 'Context panel', exact: true })
  await factsMobileToggle.press('Enter')
  await labelPicker.waitFor()
  assert.equal(await clearChip.count(), 0)
  assert.equal(await labelPicker.textContent(), 'topic=verification')
  await capture(page, 'facts-label-sidebar-mobile')
  await pickLabel('topic=unused')
  await labelPicker.and(page.locator(':focus')).waitFor()
  await labelPicker.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  await factsMobileToggle.and(page.locator(':focus')).waitFor()
  await checkText(main, 'No matching facts')
  assert.equal(await clearChip.textContent(), 'topic=unused')
  assert.equal(knowledgeRequests.at(-1), `/api/v1/facts?label_id=${unusedLabel.id}`)
  await clearChip.press('Enter')
  await main.getByRole('link', { name: new RegExp(second.subject) }).waitFor()
  assert.equal(await factRows().count(), 4)
  assert.equal(await results.evaluate(node => node === document.activeElement), true)
  assert.equal(new URL(page.url()).search, '')
  await page.setViewportSize(desktop)
  console.log('PASS Facts sidebar filter, collapsed label removal, and mobile panel dismissal/focus')
  assert(!knowledgeRequests.some(path => /^\/api\/v1\/projects(?:\?|$)/.test(path)))

  await libraryLink('Recorded skills').click()
  await checkLibrary('Recorded skills')
  await libraryLink('Habits').click()
  await checkLibrary('Habits')
  await libraryLink('Recorded skills').click()
  await libraryLink('Facts').click()
  await libraryLink('Habits').click()
  await checkLibrary('Habits')

  await page.goto(origin + '/facts?label_id=invalid')
  await checkText(main, 'HTTP 422 · validation_error')
  await pickLabel('All')
  await checkText(main, second.subject)

  await page.goto(origin + '/facts?project=missing&fact=parallel')
  await checkText(main, 'HTTP 404 · not_found')
  await checkLibrary('Facts')
  assert.equal(await factRows().count(), 0)

  await page.goto(origin + `/facts?project=sandbox&facts=search&factQuery=Parallel&fact=${concurrent.id}&evidence=H`)
  await main.getByRole('heading', { name: concurrent.subject }).waitFor()
  await checkLibrary('Facts')
  assert.equal(await main.getByLabel('Select a project').count(), 0)
  await page.locator('details[open]').getByRole('link', { name: 'https://example.test/H' }).waitFor()
  await backToList.click()
  await checkText(main, concurrent.subject)
  assert.equal(await page.getByLabel('Question to look up').inputValue(), 'Parallel')
  assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), { project: 'sandbox', facts: 'search', factQuery: 'Parallel' })
  assert.equal(await main.getByText(second.subject, { exact: true }).count(), 0)

  await page.goto(origin + `/projects/retired?tab=facts&facts=all&fact=${archived.id}&evidence=Retired-history`)
  await page.locator('details[open]').getByRole('link', { name: 'https://example.test/Retired-history' }).waitFor()
  assert.equal(new URL(page.url()).pathname, '/facts')
  await backToList.click()
  await main.getByRole('link', { name: new RegExp(archived.subject) }).waitFor()
  assert.equal(await factRows().count(), 1)
  assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), { project: 'retired', facts: 'all' })
  await libraryLink('Recorded skills').click()
  await checkLibrary('Recorded skills')
  console.log('PASS peer navigation, cross-project total, direct ordinary-label filtering, clear/empty/error, and legacy evidence links')

  await libraryLink('Facts').click()
  await page.getByRole('link', { name: first.subject }).click()
  await checkText(page, 'No current statement')
  await confirm(page).click()
  await acknowledgeSaved(page)
  assert.deepEqual(actions.at(-1), ['fact', 'F', null])
  console.log('PASS first revision confirmation sends explicit null')

  const otherContext = await browser.newContext({ locale: 'en-US', viewport: desktop })
  const other = await otherContext.newPage()
  other.setDefaultTimeout(5000)
  await other.goto(factUrl('parallel'))
  await other.getByLabel('Candidate revision to compare').press('Enter')
  await other.getByRole('menuitemradio', { name: /^C/ }).press('Enter')
  // Wait for Radix to release its dismiss layer before testing Escape on the mobile panel.
  await other.locator('[role="menu"]').waitFor({ state: 'detached' })
  await capture(other, 'fact-comparison')
  await other.setViewportSize({ width: 390, height: 844 })
  const mobileMenu = other.getByRole('button', { name: 'Context panel', exact: true })
  await mobileMenu.click()
  const mobileFacts = library(other).getByRole('link', { name: 'Facts', exact: true })
  await mobileFacts.waitFor()
  assert.equal(await mobileFacts.getAttribute('aria-current'), 'page')
  await capture(other, 'facts-mobile-navigation')
  await mobileFacts.press('Escape')
  await other.getByRole('complementary', { name: 'Context panel' }).waitFor({ state: 'hidden' })
  assert.equal(await mobileMenu.getAttribute('aria-expanded'), 'false')
  await capture(other, 'fact-mobile')
  const currentBox = await other.getByText('Statement A', { exact: true }).boundingBox()
  const candidateBox = await other.getByText('Statement C', { exact: true }).boundingBox()
  assert(currentBox && candidateBox && candidateBox.y >= currentBox.y + currentBox.height)
  await page.getByRole('link', { name: 'Back to list' }).click()
  await page.getByRole('link', { name: concurrent.subject }).click()
  await confirm(page).click()
  await acknowledgeSaved(page)
  await confirm(other).click()
  await checkText(other, 'The current statement changed. Compare the revisions again.')
  assert.equal(await confirm(other).isDisabled(), true)
  assert.equal(await other.getByText(saved, { exact: true }).count(), 0)
  await checkText(other, 'Statement A')
  await checkText(other, 'Statement C')
  await capture(other, 'fact-version-conflict-mobile')
  await other.getByRole('button', { name: 'Reload and compare' }).click()
  await checkText(other, 'Statement B')
  await checkText(other, 'Base revision changed')
  assert.equal(await confirm(other).count(), 0)
  assert.deepEqual(actions.slice(-2), [['fact', 'B', 'A'], ['fact', 'C', 'A']])
  console.log('PASS two tabs keep reviewed A/C on 409 and reload B without retrying the mutation')

  const anonymous = await context.request.post(origin + '/api/v1/projects/p1/facts/archive', {
    data: { ids: ['parallel'] },
  })
  assert.equal(anonymous.status(), 401)
  assert.equal(concurrent.archived_at, null)
  await page.goto(origin + '/facts?project=sandbox&facts=search')
  await page.getByLabel('Question to look up').fill('Parallel')
  await page.locator('form button[type="submit"]').click()
  await page.getByRole('link', { name: 'View matched evidence' }).click()
  assert.equal(new URL(page.url()).searchParams.get('evidence'), 'B')
  await checkText(page, 'Statement B')
  await archive(page).click()
  const dialog = page.getByRole('dialog', { name: 'Archive fact' })
  await checkText(dialog, 'Archiving removes this fact from the project’s default search. The details, history, and evidence remain available.')
  await capture(page, 'fact-archive-prompt')
  const beforeCancel = actions.length
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await archive(page).evaluate((node) => node === document.activeElement), true)
  assert.equal(actions.length, beforeCancel)

  await archive(page).click()
  await dialog.locator('[data-action-id="fact.archive"]').click()
  await checkText(page, 'HTTP 403 · forbidden')
  assert.equal(await page.getByText(saved, { exact: true }).count(), 0)
  assert.equal(await page.getByText('Archived', { exact: true }).count(), 0)
  assert.equal(concurrent.archived_at, null)
  assert.equal(await archive(page).isDisabled(), true)

  await page.reload()
  await archive(page).click()
  await dialog.locator('[data-action-id="fact.archive"]').click()
  await acknowledgeSaved(page)
  await page.getByText(/^Archived · [^·]+$/).waitFor()
  assert.equal(actions.at(-1)?.[0], 'archive')
  await page.getByRole('link', { name: 'Back to list' }).click()
  for (const [q, result] of [
    ['Parallel', 'No facts matched your search'],
    ['index', 'Search index is updating'],
    ['offline', 'Search service is temporarily unavailable'],
  ]) {
    await page.getByLabel('Question to look up').fill(q)
    await page.locator('form button[type="submit"]').click()
    await checkText(page, result)
  }
  await page.goto(factUrl('parallel'))
  await page.getByText(/^Archived · [^·]+$/).waitFor()
  await checkText(page, 'Statement B')
  const previous = page.locator('details').filter({ has: page.getByText('Statement A', { exact: true }) })
  await previous.locator('summary').first().focus()
  await page.keyboard.press('Enter')
  await checkText(page, 'Statement A')
  await previous.getByText(/^Confirmed · human-1 · /).waitFor()
  assert.equal(await previous.getByRole('link', { name: 'https://example.test/A' }).getAttribute('href'), 'https://example.test/A')
  console.log('PASS archive prompt/cancel, forbidden is not success, actorless archive and search exclusion')

  await other.goto(factUrl('first'))
  const acceptArchive = other.locator('[data-action-id="fact.archive"]')
  const openArchive = archive(other)
  await openArchive.click()
  await acceptArchive.click()
  await checkText(other, 'The action conflicted with the current record. Reload before deciding what to do next.')
  assert.equal(await openArchive.isDisabled(), true)
  assert.equal(await other.getByText('Archived', { exact: true }).count(), 0)
  const attempted = actions.length
  await other.getByRole('button', { name: 'Reload record', exact: true }).click()
  await other.getByText(/Archived · other-human/).waitFor()
  assert.equal(await openArchive.count(), 0)
  assert.equal(actions.length, attempted)
  assert.equal(actions.at(-1)?.[0], 'archive-conflict')
  assert.deepEqual(sessionRequests, [])
  console.log('PASS synthetic archive HTTP 409 blocks writes until reread; reread never replays POST')

  await mobileMenu.press('Enter')
  await library(other).getByRole('link', { name: 'Habits', exact: true }).press('Enter')
  await other.waitForURL('**/habits')
  await library(other).waitFor({ state: 'hidden' })
  assert.equal(await mobileMenu.getAttribute('aria-expanded'), 'false')
  assert.equal(await other.evaluate(() => document.querySelector('main').scrollWidth),
    await other.evaluate(() => document.querySelector('main').clientWidth))
  console.log('PASS mobile keyboard navigation from Facts to Habits closes the panel')
} finally {
  await browser?.close()
  await new Promise((done) => server.close(done))
}
