// Invoked by fixtures/planning_live_test.exs with a disposable real Phoenix service.
import assert from 'node:assert/strict'
import {
  boardFor, button, chooseDate, dayFor, launchChrome, makePage, pending, planningServer, railFor, resultOf, scheduled, screenshot,
} from './planning-browser-helpers.mjs'

const [port, actual, parent, middle, split, missing, existing, closed, hidden, zero, friday, monday, tuesday, businessDay] = process.argv.slice(2)
assert.match(port, /^\d{1,5}$/)
const target = `http://127.0.0.1:${port}`
const server = await planningServer('planning-live', target)
const headers = { Authorization: 'Bearer test-actor-token', 'Content-Type': 'application/json' }
async function api(path, method = 'GET', body) {
  const response = await fetch(`${target}/api/v1/${path}`, { headers, method, body: body && JSON.stringify(body) })
  assert.equal(response.status, 200, `${method} ${path}`)
  return (await response.json()).data
}
const leaf = id => api(`requirements/${id}`)
const byDate = (from, to) => api(`requirements?parent_id=all&scheduled_from=${from}&scheduled_to=${to}`)
async function allocations(id, from, to) {
  const weeks = await api(`requirement-schedule?from=${from}&to=${to}`)
  const rows = weeks.flatMap(week => week.days.flatMap(day => day.allocations)).filter(item => item.requirement_id === id && item.day >= from && item.day <= to)
  const listed = (await byDate(from, to)).filter(row => row.id === id)
  assert.equal(listed.length, rows.length ? 1 : 0)
  assert.deepEqual(listed[0]?.allocations ?? [], rows)
  return rows.map(({ day, minutes }) => [day, minutes])
}
const drag = (source, target) => source.locator('[draggable="true"]').first().dragTo(target)

let browser, page
try {
  await server.listen()
  browser = await launchChrome()
  page = await makePage(browser)
  const paths = new Set(), writes = [], errors = [], queries = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/v1/')) return
    paths.add(url.pathname)
    if (request.method() === 'GET' && url.pathname === '/api/v1/requirements') queries.push(url.searchParams)
    if (request.method() !== 'GET') writes.push([request.method(), url.pathname, request.postDataJSON()])
  })
  const base = server.url
  await page.goto(`${base}planning?project=ignored`)
  await button(railFor(page), 'Iteration schedule').click()
  await boardFor(page).waitFor()
  const rail = railFor(page)
  const status = page.locator('footer').getByRole('status')
  const search = rail.getByRole('searchbox')

  // 1. Read real actual + overwritten estimate, then use the no-date shortcut.
  const actualCard = pending(page, actual)
  for (const text of ['Actual 200m', 'Estimate 10m', 'Over estimate by 190m']) await actualCard.getByText(text, {exact: true}).waitFor()
  await pending(page, zero).getByText('Estimate 0m', {exact: true}).waitFor()
  await screenshot(page, 'desktop-backlog-actual-estimate')
  let response = resultOf(page, actual, 'POST')
  await button(actualCard, 'Auto-schedule: Review actual time').click()
  const added = await response
  assert.deepEqual(added.request().postDataJSON(), {})
  const { planned_start_on: autoDay, added_count } = (await added.json()).data
  assert.equal(added_count, 1)
  assert.equal(autoDay, businessDay)
  const firstWorkday = new Date(`${businessDay}T00:00:00Z`)
  while ([0, 6].includes(firstWorkday.getUTCDay())) firstWorkday.setUTCDate(firstWorkday.getUTCDate() + 1)
  const firstAllocation = firstWorkday.toISOString().slice(0, 10)
  const actualBoard = scheduled(boardFor(page), actual)
  await actualBoard.getByText('10m allocated', {exact: true}).waitFor()
  await actualBoard.getByText('Over estimate by 190m', {exact: true}).waitFor()
  assert.deepEqual(await allocations(actual, autoDay, firstAllocation), [[firstAllocation, 10]])

  // 2/3. A parent under a name + label filter still sends the full subtree, once.
  const group = pending(page, parent)
  await button(group, 'Release checklist').click()
  await pending(page, missing).getByText('Missing estimate', {exact: true}).waitFor()
  await button(pending(page, missing), 'Auto-schedule: Inspect packages').click()
  await status.getByText('Estimate the requirement before scheduling it.', {exact: true}).waitFor()
  assert.equal((await leaf(missing)).planned_start_on, null)
  await search.fill('Release checklist')
  await button(rail, 'Add label').click()
  await button(rail, 'Select key').click()
  await page.getByRole('menuitemradio', { name: 'area', exact: true }).click()
  await button(rail, 'Select value').click()
  await button(page, 'UI').click()
  await rail.getByText('Matched requirements · 1', {exact: true}).waitFor()
  await pending(page, zero).waitFor({state: 'detached'})
  await scheduled(boardFor(page), existing).waitFor()

  response = resultOf(page, parent, 'POST')
  await drag(group, dayFor(page, friday))
  const result = (await (await response).json()).data
  assert.deepEqual(result.added.map(row => row.requirement_id), [split])
  assert.deepEqual(new Map(result.skipped.map(row => [row.requirement_id, row.reason])), new Map([[missing, 'unestimated'], [existing, 'already_scheduled']]))
  const fridayCell = dayFor(page, friday)
  const mondayCard = scheduled(dayFor(page, monday), split)
  await mondayCard.getByText('65m allocated', {exact: true}).waitFor()
  await fridayCell.getByText('0/20m', {exact: true}).waitFor()
  assert.equal(await scheduled(fridayCell, split).count(), 0)
  assert.equal((await leaf(split)).planned_start_on, friday, 'the requested start is not the actual allocation day')
  assert.equal(await mondayCard.getByRole('link').getAttribute('href'), `/requirements/${split}`)
  await page.getByText('Inspect packages: Missing estimate', {exact: true}).waitFor()
  await page.getByText('Already placed: Already scheduled', {exact: true}).waitFor()
  assert.deepEqual(await allocations(split, friday, monday), [[monday, 65]])
  assert.deepEqual(await allocations(split, monday, monday), [[monday, 65]])
  for (const id of [parent, middle, missing, closed, hidden]) assert.equal(await scheduled(boardFor(page), id).count(), 0)
  await screenshot(page, 'desktop-cross-week-and-skips')

  response = resultOf(page, parent, 'POST')
  await drag(group, dayFor(page, tuesday))
  const repeat = (await (await response).json()).data
  assert.equal(repeat.added_count, 0)
  assert.equal(repeat.skipped.find(row => row.requirement_id === split)?.reason, 'already_scheduled')
  await status.getByText('Estimate the requirement before scheduling it.', {exact: true}).waitFor()
  assert.deepEqual(await allocations(split, friday, monday), [[monday, 65]])
  await page.reload()
  await mondayCard.getByText('65m allocated', {exact: true}).waitFor()
  assert.equal(await search.inputValue(), 'Release checklist')

  // 4. Rejection uses the real API, not a fake error. First arm and cancel by keyboard.
  const removeLabel = 'Remove from schedule: Verify manifest'
  const confirmLabel = 'Confirm removal from schedule: Verify manifest'
  const before = writes.length
  await button(mondayCard, removeLabel).press('Enter')
  await button(mondayCard, confirmLabel).waitFor()
  await page.keyboard.press('Escape')
  await button(mondayCard, removeLabel).waitFor()
  assert.equal(writes.length, before)
  const rejectMutation = async route => {
    if (route.request().method() !== 'DELETE') return route.fallback()
    const clean = { ...route.request().headers() }
    delete clean.authorization
    return route.continue({ headers: clean })
  }
  await page.route(`**/requirements/${split}/schedule`, rejectMutation)
  response = resultOf(page, split, 'DELETE')
  await button(mondayCard, removeLabel).click()
  await button(mondayCard, confirmLabel).click()
  assert.equal((await response).status(), 401)
  await status.getByText(/Removed: 0\. Failed: 1\./).waitFor()
  assert.deepEqual(await allocations(split, friday, monday), [[monday, 65]])
  await page.unroute(`**/requirements/${split}/schedule`, rejectMutation)

  // Move from a continuation card by date control on narrow screens.
  await page.setViewportSize({ width: 390, height: 844 })
  await mondayCard.scrollIntoViewIfNeeded()
  response = resultOf(page, split, 'PATCH')
  await chooseDate(page, mondayCard, 'Change date: Verify manifest', tuesday)
  assert.equal((await response).status(), 200)
  const moved = scheduled(dayFor(page, tuesday), split)
  await moved.getByText('65m allocated', {exact: true}).waitFor()
  await mondayCard.waitFor({state: 'detached'})
  assert.deepEqual(await allocations(split, friday, monday), [])
  assert.deepEqual(await allocations(split, tuesday, tuesday), [[tuesday, 65]])

  const writesBeforeConfirm = writes.length
  await button(moved, removeLabel).click()
  await button(moved, confirmLabel).waitFor()
  assert.equal(writes.length, writesBeforeConfirm)
  await screenshot(page, 'mobile-confirm-remove')
  response = resultOf(page, split, 'DELETE')
  await button(moved, confirmLabel).click()
  assert.equal((await response).status(), 204)
  await moved.waitFor({state: 'detached'})
  assert.deepEqual(writes.slice(writesBeforeConfirm), [['DELETE', `/api/v1/requirements/${split}/schedule`, null]])
  await page.reload()
  await button(page, 'Show context panel').click()
  await button(group, 'Release checklist').click()
  await button(pending(page, middle), 'Nested validation').click()
  await pending(page, split).getByRole('link', { name: 'Verify manifest', exact: true }).waitFor()
  assert.equal((await leaf(split)).planned_start_on, null)
  assert.equal((await leaf(existing)).planned_start_on, tuesday)
  assert.equal((await leaf(actual)).tracking.effective_minutes, 200)
  await screenshot(page, 'mobile-backlog-after-refresh')
  await api(`requirements/${missing}/estimate`, 'PUT', { optimistic: 5, likely: 5, pessimistic: 5, difficulty: 1, complexity: 1 })
  assert.equal((await leaf(missing)).planned_start_on, null)
  assert.deepEqual(await allocations(missing, friday, tuesday), [])

  assert(paths.has('/api/v1/requirement-schedule'))
  assert(![...paths].some(path => ['/api/v1/history', '/api/v1/schedule'].includes(path) || path.startsWith('/api/v1/tasks')))
  assert(writes.every(([method, path, body]) => /\/requirements\/[^/]+\/schedule$/.test(path) &&
    (method === 'DELETE' ? body === null : ['POST', 'PATCH'].includes(method) && Object.keys(body).every(key => key === 'planned_start_on'))))
  assert(queries.every(query => query.get('parent_id') === 'all' && !query.has('status')))
  assert.deepEqual(errors, [])
  console.log('PASS: real no-Task leaves; actual 200 / estimate 10 / overrun 190; 65m moves whole to Monday, leaving 20m free on Friday; filtered parent skips; same ID and dates in list and board; real 401, mobile reschedule and confirmed removal; no Task requests.')
} catch (error) {
  console.error((await page?.locator('body').innerText())?.slice(-6000))
  throw error
} finally {
  await browser?.close()
  await server.close()
}
