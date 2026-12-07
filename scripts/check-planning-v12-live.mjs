// Invoked by fixtures/planning_live_test.exs with the real v1.2.2 backend.
import assert from 'node:assert/strict'
import {
  boardFor, button, dayFor, launchChrome, makePage, pending, planningServer, resultOf, scheduled, screenshot,
} from './planning-browser-helpers.mjs'

const [port, monday, today, friday, holiday, explicit, autoLondon, autoShanghai, long, noCapacity] = process.argv.slice(2)
assert.match(port, /^\d{1,5}$/)
const target = `http://127.0.0.1:${port}`
const server = await planningServer('planning-v12-live', target)
const auth = { Authorization: 'Bearer test-actor-token', 'Content-Type': 'application/json' }
const isoOffset = (date, days) => new Date(Date.parse(date) + 86_400_000 * days).toISOString().slice(0, 10)
const afterHoliday = isoOffset(holiday, 1)
const byDate = (from, to) => api(`requirements?parent_id=all&scheduled_from=${from}&scheduled_to=${to}`)
async function api(path, method = 'GET', body) {
  const response = await fetch(`${target}/api/v1/${path}`, { method, headers: auth, body: body && JSON.stringify(body) })
  assert.equal(response.status, 200, `${method} ${path}`)
  return (await response.json()).data
}

let browser
const pages = []
async function openPage(options) {
  const page = await makePage(browser, options)
  pages.push(page)
  await page.clock.setFixedTime(new Date(`${monday}T17:00:00Z`))
  await page.goto(`${server.url}planning?tab=schedule`)
  const highlight = boardFor(page).locator('[aria-current="date"]')
  await highlight.getByText('Today', { exact: true }).waitFor()
  assert.equal(await highlight.getAttribute('datetime'), today)
  return page
}
function drop(page, id, day) {
  return pending(page, id).locator('[draggable="true"]').first().dragTo(dayFor(page, day))
}

try {
  await server.listen()
  browser = await launchChrome()
  const london = await openPage({ timezoneId: 'Europe/London', height: 1080 })
  const shanghai = await openPage({ timezoneId: 'Asia/Shanghai', width: 390, height: 844 })
  assert.equal(await london.evaluate(() => new Date().getDay()), 1)
  assert.equal(await shanghai.evaluate(() => new Date().getDay()), 2)
  const liveResponse = await fetch(`${target}/api/v1/requirement-schedule`, { headers: auth })
  assert.equal((await liveResponse.json()).today, today)

  let result = resultOf(london, explicit, 'POST')
  await drop(london, explicit, monday)
  const explicitResponse = await result
  assert.equal(explicitResponse.status(), 200, await explicitResponse.text())
  assert.deepEqual(explicitResponse.request().postDataJSON(), { planned_start_on: monday })
  assert.equal((await explicitResponse.json()).data.added_count, 1)
  assert((await byDate(monday, monday)).some(row => row.id === explicit), 'service keeps explicit entry on Monday')
  await scheduled(dayFor(london, monday), explicit).getByText('15m allocated', { exact: true }).waitFor()
  await shanghai.reload()
  await scheduled(dayFor(shanghai, monday), explicit).getByText('15m allocated', { exact: true }).waitFor()
  assert.deepEqual((await byDate(monday, monday)).find(row => row.id === explicit)?.allocations,
    [{ requirement_id: explicit, day: monday, minutes: 15 }])

  for (const [page, id, name] of [[london, autoLondon, 'London automatic'], [shanghai, autoShanghai, 'Shanghai automatic']]) {
    if (page === shanghai) await button(page, 'Show context panel').click()
    result = resultOf(page, id, 'POST')
    await button(pending(page, id), `Auto-schedule: ${name}`).click()
    const response = await result
    assert.deepEqual(response.request().postDataJSON(), {})
    assert.equal((await response.json()).data.planned_start_on, today)
    await scheduled(dayFor(page, today), id).getByText('10m allocated', { exact: true }).waitFor()
  }
  await screenshot(london, 'v122-london-desktop')
  await screenshot(shanghai, 'v122-shanghai-mobile')

  result = resultOf(london, long, 'POST')
  await drop(london, long, friday)
  assert.equal((await result).status(), 200)
  await scheduled(dayFor(london, friday), long).getByText('480m allocated', { exact: true }).waitFor()
  await scheduled(dayFor(london, afterHoliday), long).getByText('120m allocated', { exact: true }).waitFor()
  assert.equal(await scheduled(dayFor(london, holiday), long).count(), 0)
  assert.deepEqual((await byDate(friday, afterHoliday)).find(row => row.id === long)?.allocations.map(row => [row.day, row.minutes]),
    [[friday, 480], [afterHoliday, 120]])

  result = resultOf(london, noCapacity, 'POST')
  await button(pending(london, noCapacity), 'Auto-schedule: Too large for the search window').click()
  const skipped = (await (await result).json()).data
  assert.deepEqual(skipped.skipped, [{ requirement_id: noCapacity, reason: 'no_capacity' }])
  await london.getByText('Too large for the search window: No complete slot within 52 weeks of the requested start', { exact: true }).waitFor()
  assert.equal(await scheduled(boardFor(london), noCapacity).count(), 0)

  // Shrinking the day after scheduling exposes the persisted conflict without relocating the leaf.
  await api(`calendar/days/${monday}/leave`, 'PUT', { minutes: 475, name: 'Test after-the-fact leave' })
  await london.reload()
  const conflictDay = dayFor(london, monday)
  await scheduled(conflictDay, explicit).getByText('15m allocated', { exact: true }).waitFor()
  await conflictDay.getByText(/Over capacity by/).waitFor()
  assert.equal(await boardFor(london).getByText(/Over capacity by/).count(), 2)
  assert.deepEqual((await byDate(monday, monday)).find(row => row.id === explicit)?.allocations,
    [{ requirement_id: explicit, day: monday, minutes: 15 }])
  await screenshot(london, 'v122-calendar-conflict')
  console.log(`PASS: London desktop and Shanghai narrow use real service today ${today}; fixed browser instant ${monday}T17:00:00Z; explicit Monday survives both views, auto uses business day, 480+120 skips holiday, no-slot reason and live overcapacity shown without moving appointments.`)
} catch (error) {
  for (const page of pages) console.error((await page.locator('body').innerText())?.slice(0, 2400))
  throw error
} finally {
  await browser?.close()
  await server.close()
}
