// Browser interaction regression against controlled responses; run with CHROME_PATH when needed.
import assert from 'node:assert/strict'
import { boardFor, button, dayFor, launchChrome, makePage, pending, planningServer, resultOf, scheduled } from './planning-browser-helpers.mjs'

const iso = date => date.toISOString().slice(0, 10)
const plus = (day, n) => iso(new Date(Date.parse(day) + n * 86_400_000))
const today = iso(new Date())
const monday = plus(today, -((new Date(today).getUTCDay() + 6) % 7))
const friday = plus(monday, 11)
const nextMonday = plus(friday, 3)
const project = { id: 'project', slug: 'project', name: 'Project', status: 'active' }
const row = (id, title, parent_id, expected, child_count = 0) => ({
  id, title, parent_id, child_count, project_id: project.id, project, priority: 2, status: 'waiting_analysis',
  status_sequence: 1, archived_at: null, planned_start_on: null,
  tracking: child_count
    ? { kind: 'aggregate', as_of: new Date().toISOString(), total_leaves: child_count, completed_leaves: 0, cancelled_leaves: 0, missing_estimates: 1, estimate: null, effective_minutes: 0 }
    : { kind: 'leaf', as_of: new Date().toISOString(), status_since: null, effective_minutes: 0,
        estimate: expected === null ? null : { optimistic: expected, likely: expected, pessimistic: expected, expected, difficulty: 1 } },
})
const rows = [row('parent', 'Parent group', null, null, 2), row('ready', 'Ready leaf', 'parent', 10), row('missing', 'Missing leaf', 'parent', null)]
const server = await planningServer('planning-drag')
let browser
try {
  await server.listen()
  browser = await launchChrome()
  const page = await makePage(browser)
  const writes = [], unexpected = [], errors = []
  page.on('pageerror', error => errors.push(error.message))
  let release
  const gate = new Promise(resolve => { release = resolve })
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace('/api/v1', '')
    const data = value => route.fulfill({ json: { data: value } })
    if (path === '/requirements/parent/schedule' && request.method() === 'POST') {
      const body = request.postDataJSON()
      writes.push([request.method(), path, body])
      await gate
      rows[1].planned_start_on = body.planned_start_on
      return data({ requirement_id: 'parent', planned_start_on: body.planned_start_on,
        added: [{ requirement_id: 'ready', planned_start_on: body.planned_start_on }], added_count: 1,
        skipped: [{ requirement_id: 'missing', reason: 'unestimated' }], skipped_count: 1 })
    }
    if (path === '/requirements/ready/schedule' && request.method() === 'PATCH') {
      writes.push([request.method(), path, request.postDataJSON()])
      return route.fulfill({ status: 422, json: { error: 'schedule_no_capacity', message: 'No complete schedule slot was found within 52 weeks.' } })
    }
    if (path === '/requirements/ready/schedule' && request.method() === 'DELETE') {
      writes.push([request.method(), path, request.postDataJSON()])
      rows[1].planned_start_on = null
      return route.fulfill({ status: 204 })
    }
    if (request.method() !== 'GET' || ['/schedule', '/history', '/tasks'].some(prefix => path.startsWith(prefix))) {
      unexpected.push([request.method(), path])
      return route.fulfill({ status: 404 })
    }
    if (path === '/requirements') {
      const from = url.searchParams.get('scheduled_from'), to = url.searchParams.get('scheduled_to')
      if (!from || !to) return data(rows)
      return data(rows.flatMap(row => row.planned_start_on && row.planned_start_on >= from && row.planned_start_on <= to
        ? [{ ...row, allocations: [{ requirement_id: row.id, day: row.planned_start_on, minutes: 10 }] }] : []))
    }
    if (path === '/calendar/days') return route.fulfill({ json: { data: [], imports: [] } })
    if (path === '/requirement-schedule') {
      const days = Array.from({ length: 28 }, (_, index) => {
        const day = plus(monday, index)
        const allocated = rows[1].planned_start_on === day ? 10 : 0
        return { day, capacity: 480, allocated, conflict_minutes: 0, calendar_known: true,
          allocations: allocated ? [{ requirement_id: 'ready', day, minutes: allocated }] : [] }
      })
      return route.fulfill({ json: { today, data: Array.from({ length: 4 }, (_, index) => {
        const weekDays = days.slice(index * 7, index * 7 + 7)
        return { week: weekDays[0].day, capacity: 3360, allocated: weekDays.reduce((sum, day) => sum + day.allocated, 0),
          conflict_minutes: 0, calendar_known: true, days: weekDays }
      }) } })
    }
    return data([])
  })
  await page.goto(`${server.url}planning?tab=schedule`)
  const group = pending(page, 'parent')
  const source = group.locator('[draggable="true"]').first()
  const target = dayFor(page, friday)
  await source.waitFor().catch(async error => {
    console.error((await page.locator('body').innerText())?.slice(0, 2400))
    throw error
  })
  await target.waitFor()
  const request = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/requirements/parent/schedule'))
  // Dispatch two drops in the same browser task, before React could render the busy state.
  await source.evaluate((node, date) => {
    const transfer = new DataTransfer()
    node.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: transfer }))
    const cell = document.querySelector(`[data-plan-date="${date}"]`)
    for (let i = 0; i < 2; i++) cell.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
  }, friday)
  await request
  await group.locator('[aria-busy="true"]').waitFor()
  assert.equal(await button(group, 'Auto-schedule: Parent group').isDisabled(), true)
  release()
  const card = scheduled(target, 'ready')
  await card.getByText('10m allocated').waitFor()
  await page.getByText('Missing leaf: Missing estimate').waitFor()
  assert.deepEqual(writes, [['POST', '/requirements/parent/schedule', { planned_start_on: friday }]])

  const denied = resultOf(page, 'ready', 'PATCH')
  await card.dragTo(dayFor(page, nextMonday))
  assert.equal((await denied).status(), 422)
  await page.getByText(/No complete slot within 52 weeks.*existing plan is unchanged/).waitFor()
  assert.equal(await scheduled(dayFor(page, nextMonday), 'ready').count(), 0)
  await card.getByText('10m allocated').waitFor()

  // The second click, not arming the card or changing focus, sends DELETE.
  const remove = button(card, 'Remove from schedule: Ready leaf')
  const confirm = button(card, 'Confirm removal from schedule: Ready leaf')
  await remove.press('Enter')
  await confirm.waitFor()
  await button(page, 'This week').focus()
  await remove.waitFor()
  await remove.click()
  await page.getByRole('heading', { name: 'Iteration schedule', exact: true }).click()
  await remove.waitFor()
  assert.equal(writes.length, 2)
  await remove.click()
  const deleted = resultOf(page, 'ready', 'DELETE')
  await confirm.press('Space')
  assert.equal((await deleted).status(), 204)
  await card.waitFor({ state: 'detached' })
  await button(group, 'Parent group').click()
  await pending(page, 'ready').waitFor()
  assert.deepEqual(writes, [
    ['POST', '/requirements/parent/schedule', { planned_start_on: friday }],
    ['PATCH', '/requirements/ready/schedule', { planned_start_on: nextMonday }],
    ['DELETE', '/requirements/ready/schedule', null],
  ])
  assert.deepEqual(unexpected, [])
  assert.deepEqual(errors, [])
  console.log('PASS: duplicate drop guarded, drag reschedule rejection preserves the card, focus and click cancel removal, keyboard confirmation writes one DELETE, no Task requests.')
} finally {
  await browser?.close()
  await server.close()
}
