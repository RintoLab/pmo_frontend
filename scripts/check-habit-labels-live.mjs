// From a built checkout, against a disposable migrated RINTO-93 backend only:
// HABIT_LABEL_SANDBOX=1 API_PROXY_TARGET=http://127.0.0.1:<port> API_TOKEN=<sandbox token> node scripts/check-habit-labels-live.mjs
// Creates two habits and one label. Destroy the disposable DB afterwards.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const { HABIT_LABEL_SANDBOX, API_PROXY_TARGET, API_TOKEN } = process.env
assert(HABIT_LABEL_SANDBOX === '1' && /^http:\/\/127\.0\.0\.1:\d+$/.test(API_PROXY_TARGET) && API_TOKEN,
  'An explicit disposable loopback backend and its sandbox token are required')
const stamp = randomUUID()
const pair = `project=${stamp}`
const headers = { Authorization: `Bearer ${API_TOKEN}`, 'Content-Type': 'application/json' }
async function request(path, body) {
  const response = await fetch(`${API_PROXY_TARGET}/api/v1${path}`, {
    method: body ? 'POST' : 'GET', body: JSON.stringify(body), headers, redirect: 'error',
  })
  assert(response.ok, `${path}: HTTP ${response.status}`)
  return response.json()
}

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
let browser
try {
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`
  const seed = suffix => request('/habits', { body: `${stamp}-${suffix}`, request_id: `${stamp}-${suffix}` })
  const { habit_id: a } = await seed('A')
  const { habit_id: b } = await seed('B')
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ locale: 'en-US' })
  page.setDefaultTimeout(10000)
  const button = name => page.getByRole('button', { name, exact: true })
  const option = name => page.getByRole('menuitemradio', { name, exact: true })
  const habitLink = suffix => page.getByRole('link').filter({ hasText: `${stamp}-${suffix}` })
  const remove = button(`Unbind: ${pair}`)
  for (const legacy of ['/projects', '/projects/obsolete?tab=settings', '/projects/obsolete/unknown']) {
    await page.goto(origin + legacy)
    await page.waitForURL(url => url.pathname === '/')
    assert.equal(await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Projects' }).count(), 0)
  }
  // Resource links nested under old paths keep the resource identity, rather than falling through to home.
  await page.goto(`${origin}/projects/obsolete/documents/${stamp}?block=test`)
  await page.waitForURL(url => url.pathname === `/documents/${stamp}` && url.searchParams.get('block') === 'test')
  await page.goto(`${origin}/projects/obsolete/requirements/${stamp}`)
  await page.waitForURL(url => url.pathname === '/' && url.searchParams.get('requirement') === stamp)
  await page.goto(`${origin}/habits/${a}`)
  await page.getByLabel('Label name').fill('project')
  await page.getByLabel('Label value').fill(stamp)
  await button('Create and bind').click()
  await remove.waitFor()
  const [label] = await request(`/habits/${a}/labels`)
  assert.deepEqual(label, { id: label.id, name: 'project', value: stamp })
  await page.goto(`${origin}/habits/${b}`)
  await button('Existing label').click()
  await option(pair).click()
  await button('Bind').click()
  await remove.waitFor()
  assert.deepEqual(await request(`/habits/${b}/labels`), [label])

  await page.goto(`${origin}/habits?confirmed=false&archived=false`)
  await button('Filter by label').click()
  await option(pair).click()
  await habitLink('B').waitFor()
  await habitLink('A').click()
  await remove.click()
  await page.getByText('No labels bound', { exact: true }).waitFor()
  await page.getByRole('link', { name: 'Back to list', exact: true }).click()
  await page.reload()
  await habitLink('B').waitFor()
  assert.equal(await habitLink('A').count(), 0)
  assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), {
    label_id: label.id, confirmed: 'false', archived: 'false',
  })
  await habitLink('B').click()
  await remove.click()
  await page.getByText('No labels bound', { exact: true }).waitFor()
  assert.deepEqual(await request(`/habits?label_id=${label.id}`), [])
  assert((await request('/labels')).some(item => item.id === label.id))
  await page.getByRole('link', { name: 'Back to list', exact: true }).click()
  await button('Filter by label').click()
  await option('All').click()
  await habitLink('A').waitFor()
  assert(!new URL(page.url()).searchParams.has('label_id'))
  console.log('PASS: persisted pair/ID binding, unbinding without deletion, combined filter and return navigation')
} finally {
  await browser?.close()
  await server.close()
}
