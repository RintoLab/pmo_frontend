// Invoked by fixtures/planning_live_test.exs against real persisted allocations.
import assert from 'node:assert/strict'
import {
  boardFor, button, chooseDate, dayFor, launchChrome, makePage, pending, planningServer, resultOf, scheduled, screenshot,
} from './planning-browser-helpers.mjs'

const [port, monday, friday, actualDay, backlogId, moveId, missingId] = process.argv.slice(2)
assert.match(port, /^\d{1,5}$/)
const server = await planningServer('planning-placement-live', `http://127.0.0.1:${port}`)
let browser, page

async function assertRevealed(id, minutes) {
  const card = scheduled(dayFor(page, actualDay), id)
  await card.getByText(`${minutes}m allocated`, { exact: true }).waitFor()
  const link = card.getByRole('link')
  await page.waitForFunction(({ id, actualDay }) => {
    const focused = document.activeElement
    const cell = focused?.closest('[data-plan-date]')
    if (cell?.getAttribute('data-plan-date') !== actualDay ||
      focused.getAttribute('href') !== `/requirements/${id}`) return false
    const rect = focused.getBoundingClientRect()
    const board = document.querySelector('.planning-week-scroll').getBoundingClientRect()
    return rect.left >= board.left && rect.right <= board.right + 1 && rect.top >= 0 && rect.bottom <= innerHeight
  }, { id, actualDay })
  assert.equal(await link.getAttribute('href'), `/requirements/${id}`)
}

try {
  await server.listen()
  browser = await launchChrome()
  page = await makePage(browser, { width: 1440, height: 920 })
  const reads = []
  page.on('request', req => {
    const url = new URL(req.url())
    if (req.method() === 'GET' && url.pathname === '/api/v1/requirement-schedule') reads.push(url.search)
  })
  const initialResponse = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/v1/requirement-schedule' && response.request().method() === 'GET')
  await page.goto(`${server.url}planning?tab=schedule`)
  const board = boardFor(page)
  await dayFor(page, friday).waitFor()
  assert.equal(await board.getByRole('heading').count(), 4)
  assert.equal(await dayFor(page, actualDay).count(), 0)
  assert.deepEqual(reads, ['?weeks=4'], 'a fresh board uses one request based on the server calendar')
  const initial = await (await initialResponse).json()
  assert.equal(initial.data[0].week, monday)
  assert.equal(await board.locator('[aria-current="date"]').getAttribute('datetime'), initial.today)

  let result = resultOf(page, backlogId, 'POST')
  await pending(page, backlogId).locator('[draggable="true"]').first().dragTo(dayFor(page, friday))
  const post = await result
  assert.deepEqual(post.request().postDataJSON(), { planned_start_on: friday })
  assert.equal(post.status(), 200)
  assert.equal((await post.json()).data.planned_start_on, friday)
  await assertRevealed(backlogId, 20)
  await screenshot(page, 'f7-add-first-allocated-day')

  await button(page, 'This week').click()
  const oldCard = scheduled(dayFor(page, monday), moveId)
  await oldCard.waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  result = resultOf(page, moveId, 'PATCH')
  await chooseDate(page, oldCard, 'Change date: Late move', friday)
  const patch = await result
  assert.equal(patch.status(), 200)
  assert.equal((await patch.json()).data.planned_start_on, friday)
  await assertRevealed(moveId, 25)
  await screenshot(page, 'f7-move-first-allocated-day')

  await button(page, 'Show context panel').click()
  result = resultOf(page, missingId, 'POST')
  await button(pending(page, missingId), 'Auto-schedule: Unestimated placement').click()
  const skipped = await result
  assert.equal((await skipped.json()).data.added_count, 0)
  await page.getByText('Unestimated placement: Missing estimate', { exact: true }).waitFor()
  await button(pending(page, missingId), 'Auto-schedule: Unestimated placement').waitFor()
  await button(page, 'Hide context panel').click()
  assert.equal(await scheduled(dayFor(page, actualDay), moveId).count(), 1)
  assert.equal(await dayFor(page, friday).count(), 0)
  console.log(`PASS: first board had four weeks and one board request; ${friday} POST/PATCH lands and focuses ${actualDay} on desktop/narrow; skipped add stays on the existing window.`)
} catch (error) {
  console.error((await page?.locator('body').innerText())?.slice(0, 2400))
  throw error
} finally {
  await browser?.close()
  await server.close()
}
