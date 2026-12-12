// Invoked by fixtures/planning_live_test.exs against real Phoenix and calendar data.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  boardFor, button, dayFor, launchChrome, makePage, pending, planningServer, resultOf, scheduled, screenshot,
} from './planning-browser-helpers.mjs'

const [port, mode, wednesday, ...ids] = process.argv.slice(2)
assert.match(port, /^\d{1,5}$/)
const target = `http://127.0.0.1:${port}`
const server = await planningServer('planning-v11-live', target)
const at = offset => new Date(Date.parse(wednesday) + offset * 86_400_000).toISOString().slice(0, 10)
const headers = { Authorization: 'Bearer test-actor-token', 'Content-Type': 'application/json' }
async function api(path, method = 'GET', body, status = 200) {
  const response = await fetch(`${target}/api/v1/${path}`, { headers, method, body: body && JSON.stringify(body) })
  assert.equal(response.status, status, `${method} ${path}`)
  if (status !== 204) return (await response.json()).data
}
const range = `from=${at(-2)}&to=${at(4)}`
const boardRows = async () => (await api(`requirement-schedule?${range}`)).flatMap(week => week.days.flatMap(day => day.allocations))
const listed = async () => api(`requirements?parent_id=all&scheduled_from=${at(-2)}&scheduled_to=${at(4)}`)
const detail = id => api(`requirements/${id}`)
const expectNoAllocations = async ids => {
  assert(!(await boardRows()).some(row => ids.includes(row.requirement_id)))
  assert(!(await listed()).some(row => ids.includes(row.id)))
}

let browser
async function openPage(viewport) {
  const page = await makePage(browser, viewport)
  if (mode === 'week') {
    // Drive this historical Wednesday view while retaining actual service allocations and calendar data.
    await page.route('**/api/v1/requirement-schedule*', async route => {
      const url = new URL(route.request().url())
      if (url.searchParams.has('weeks')) {
        url.search = new URLSearchParams({ from: at(-2), to: at(25) }).toString()
      }
      const response = await route.fetch({ url: url.href })
      await route.fulfill({ response, json: { ...await response.json(), today: wednesday } })
    })
  }
  await page.goto(`${server.url}planning?tab=schedule`)
  await boardFor(page).waitFor().catch(async error => {
    console.error((await page.locator('body').innerText())?.slice(0, 2400))
    throw error
  })
  return page
}

async function checkWeek([group, a, b, missing, narrow, mondayLeaf, tuesdayLeaf, wednesdayLeaf]) {
  const page = await openPage({ width: 1440, height: 1080 })
  const summary = n => `Working days left this week: ${n}`
  await boardFor(page).getByText(summary(2), { exact: true }).waitFor()
  assert.equal(await boardFor(page).getByText('Whole-week capacity', { exact: true }).count(), 1)
  const response = resultOf(page, group, 'POST')
  await pending(page, group).locator('[draggable="true"]').first().dragTo(boardFor(page).getByRole('heading').first())
  const added = await response
  assert.deepEqual(added.request().postDataJSON(), { planned_start_on: wednesday })
  const { added: leaves, skipped } = (await added.json()).data
  assert.deepEqual(new Set(leaves.map(row => row.requirement_id)), new Set([a, b]))
  assert.deepEqual(skipped, [{ requirement_id: missing, reason: 'unestimated' }])
  const friday = dayFor(page, at(2))
  await scheduled(friday, a).getByText('30m allocated', { exact: true }).waitFor()
  await scheduled(friday, b).getByText('60m allocated', { exact: true }).waitFor()
  await page.getByText('Unestimated leaf: Missing estimate', { exact: true }).waitFor()
  assert.equal(await scheduled(boardFor(page), group).count(), 0)
  for (const [offset, leaf] of [[-2, mondayLeaf], [-1, tuesdayLeaf], [0, wednesdayLeaf]]) {
    const day = dayFor(page, at(offset))
    await scheduled(day, leaf).waitFor()
    for (const id of [a, b]) assert.equal(await scheduled(day, id).count(), 0)
  }
  const rows = (await boardRows()).filter(row => [a, b].includes(row.requirement_id))
  assert(rows.every(row => row.day === at(2)))
  assert.equal(rows.reduce((sum, row) => sum + row.minutes, 0), 90)
  await friday.getByText('240m leave', { exact: true }).waitFor()
  await screenshot(page, 'v11-desktop-wednesday')

  // Touch/narrow equivalent: the existing date picker defaults to the same Wednesday.
  const mobile = await openPage({ width: 390, height: 844 })
  await boardFor(mobile).getByText(summary(2), { exact: true }).waitFor()
  await button(mobile, 'Show context panel').click()
  await button(pending(mobile, narrow), 'Choose date: Mobile leaf').click()
  const dialog = mobile.getByRole('dialog')
  assert.equal(await dialog.getByLabel('Earliest start date').inputValue(), wednesday)
  const mobileResponse = resultOf(mobile, narrow, 'POST')
  await button(dialog, 'Confirm').click()
  assert.deepEqual((await mobileResponse).request().postDataJSON(), { planned_start_on: wednesday })
  await scheduled(dayFor(mobile, at(2)), narrow).getByText('10m allocated', { exact: true }).waitFor()
  await boardFor(mobile).getByText(summary(2), { exact: true }).waitFor()
  await screenshot(mobile, 'v11-mobile-wednesday')

  // The same imported make-up workday counts after the full-day leave is removed.
  await api(`calendar/days/${at(3)}/leave`, 'DELETE', undefined, 204)
  await mobile.reload()
  await boardFor(mobile).getByText(summary(3), { exact: true }).waitFor()
  console.log('PASS: Wednesday header and mobile date write Wednesday, full Wednesday counts, holiday and full leave do not, partial leave and an available make-up day count. Past cards stay and only leaves occupy the board.')
}

async function checkClosure([terminal, parent, child, reopenable, outside, blocked]) {
  const page = await openPage()
  const board = boardFor(page)
  for (const id of [child, reopenable, outside]) await scheduled(board, id).waitFor()
  const transition = (id, sequence, status) => api(`requirements/${id}/transitions`, 'POST', {
    command_id: randomUUID(), expected_sequence: sequence, to_status: status,
  })
  const readWednesday = async () => (await api(`requirement-schedule?${range}`))
    .flatMap(week => week.days).find(day => day.day === wednesday)
  const childRows = async () => (await boardRows()).filter(row => row.requirement_id === child)
  const before = await readWednesday()
  assert.deepEqual(before.allocations, [{ requirement_id: child, day: wednesday, minutes: 90 }])
  assert.equal(before.allocated, 90)
  assert.equal(before.conflict_minutes, 0)
  const initialLog = await api(`requirements/${child}/status-log`)
  await transition(parent, 1, terminal)
  await transition(reopenable, 1, terminal)
  assert.deepEqual(await readWednesday(), before)
  const currentLog = await api(`requirements/${child}/status-log`)
  assert.deepEqual(currentLog.entries, initialLog.entries)
  assert.equal(currentLog.status_sequence, initialLog.status_sequence)
  assert.equal(currentLog.status, initialLog.status)
  assert.equal((await detail(child)).planned_start_on, wednesday)
  assert.equal((await detail(outside)).planned_start_on, at(1))
  assert.equal((await detail(reopenable)).planned_start_on, null)
  await expectNoAllocations([reopenable, blocked])
  for (const method of ['PATCH', 'DELETE']) {
    const response = await fetch(`${target}/api/v1/requirements/${child}/schedule`, { headers, method,
      body: method === 'PATCH' ? JSON.stringify({ planned_start_on: at(1) }) : undefined })
    assert.equal(response.status, 400)
    const { error, details } = await response.json()
    assert.equal(error, 'bad_request')
    assert.deepEqual(details.id, ['must belong to an open hierarchy'])
  }
  await page.reload()
  const card = scheduled(dayFor(page, wednesday), child)
  await card.getByText(/An ancestor has ended/).waitFor()
  await card.getByText('90m allocated', { exact: true }).waitFor()
  assert.equal(await card.getAttribute('draggable'), 'false')
  const held = page.locator(`[data-blocked-requirement-id="${blocked}"]`)
  await held.waitFor()
  assert.equal(await held.locator('[draggable="true"]').count(), 0)
  assert.equal(await pending(page, blocked).count(), 0)

  // Re-estimation is independent of a user-initiated move under a closed ancestor.
  const estimate = minutes => ({ optimistic: minutes, likely: minutes, pessimistic: minutes, difficulty: 1, complexity: 1 })
  await api(`requirements/${child}/estimate`, 'PUT', estimate(100))
  assert.equal((await detail(child)).planned_start_on, wednesday)
  assert.equal((await readWednesday()).allocated, 100)
  const rejected = await fetch(`${target}/api/v1/requirements/${child}/estimate`, {
    method: 'PUT', headers, body: JSON.stringify(estimate(130000)),
  })
  assert.equal(rejected.status, 422)
  assert.equal((await rejected.json()).error, 'schedule_no_capacity')
  assert.equal((await readWednesday()).allocated, 100)
  assert.equal((await detail(child)).tracking.estimate.expected, 100)
  await transition(reopenable, 2, 'todo')
  await transition(parent, 2, 'todo')
  await api(`requirements/${child}/schedule`, 'PATCH', { planned_start_on: at(1) })
  await transition(parent, 3, terminal)
  assert.deepEqual(await childRows(), [{ requirement_id: child, day: at(1), minutes: 100 }])
  await page.reload()
  await scheduled(board, outside).waitFor()
  await pending(page, reopenable).waitFor()
  assert.equal((await detail(reopenable)).planned_start_on, null)
  await expectNoAllocations([reopenable, blocked])
  console.log(`PASS: ${terminal} parent preserves Wednesday 90m and log, blocks move/remove and unscheduled sibling; re-estimate is atomic; reschedule without duplication; reopened leaf stays unscheduled.`)
}

try {
  await server.listen()
  browser = await launchChrome()
  if (mode === 'week') await checkWeek(ids)
  else if (mode === 'closure') await checkClosure(ids)
  else throw new Error(`Unknown v1.1 browser fixture: ${mode}`)
} finally {
  await browser?.close()
  await server.close()
}
