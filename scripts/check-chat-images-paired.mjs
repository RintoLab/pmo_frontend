// Mutating check for a DISPOSABLE, empty PMO test chat, not a deployed workspace.
// API_PROXY_TARGET and S3 must be on loopback. API_TOKEN is the sandbox PMO token.
// Set PMO_CHAT_TEST_SESSION to its UUID and PMO_CHAT_TEST_TITLE to its unique title.
// With a timeout-after-save upstream fixture, set PMO_CHAT_EXPECT_PENDING=1.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { chatImageServer } from './fixtures/chat-image-vite.mjs'

const { API_PROXY_TARGET, API_TOKEN, PMO_CHAT_TEST_SESSION: session, PMO_CHAT_TEST_TITLE: title } = process.env
assert.match(API_PROXY_TARGET ?? '', /^http:\/\/127\.0\.0\.1:\d+$/)
assert.ok(API_TOKEN && title && /^[a-f0-9-]{36}$/i.test(session ?? ''), 'Supply a dedicated sandbox token and test session')
const sessionPath = `/api/v1/chat/sessions/${session}`
const auth = { Authorization: `Bearer ${API_TOKEN}` }
const initial = await fetch(`${API_PROXY_TARGET}${sessionPath}/messages`, { headers: auth })
assert.ok(initial.ok); assert.deepEqual((await initial.json()).data.messages, [], 'Test session must start empty')
const server = await chatImageServer()
let browser, page
try {
  await server.listen()
  const origin = new URL(server.resolvedUrls.local[0]).origin
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  page = await browser.newPage()
  page.setDefaultTimeout(20_000)
  let posts = 0, puts = 0
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url())
    if (!['blob:', 'data:'].includes(url.protocol) && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
      errors.push('Non-loopback request'); return route.abort()
    }
    if (req.method() === 'PUT') {
      puts++; assert.notEqual(url.origin, origin); assert.equal(req.headers()['content-type'], 'image/png')
      assert.ok(!req.headers().authorization && !req.headers().cookie)
    }
    if (req.method() === 'POST' && url.pathname === `${sessionPath}/messages`) posts++
    await route.continue()
  })
  const open = () => page.getByRole('button', { name: new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).click()
  await page.goto(`${origin}/check`); await open()
  const grant = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/chat/attachments/uploads')
  const size = await page.locator('input[type=file]').evaluate(async input => {
    const c = document.createElement('canvas'); c.width = 2900; c.height = 2500
    const ctx = c.getContext('2d'), pixels = ctx.createImageData(c.width, c.height)
    for (let i = 0; i < pixels.data.length; i += 65536) crypto.getRandomValues(pixels.data.subarray(i, i + 65536))
    ctx.putImageData(pixels, 0, 0)
    const blob = await new Promise(resolve => c.toBlob(resolve, 'image/png'))
    const transfer = new DataTransfer(); transfer.items.add(new File([blob], 'pairing.png', { type: 'image/png' }))
    input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true })); return blob.size
  })
  assert.ok(size > 20_000_000)
  const application = await grant; assert.equal(application.status(), 201)
  assert.deepEqual(application.request().postDataJSON(), { filename: 'pairing.png', content_type: 'image/png' })
  const { data: { res_key: key } } = await application.json()
  const caption = 'RINTO-151 isolated image'
  await page.getByRole('textbox').fill(caption)
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `${sessionPath}/messages`),
    page.getByRole('button', { name: 'Send message' }).click(),
  ])
  const body = response.request().postDataJSON(), { data } = await response.json()
  assert.deepEqual(body.refs, [{ type: 'attachment', id: key }]); assert.equal(data.submission_id, body.submission_id)
  const statusPath = `${sessionPath}/submissions/${body.submission_id}`
  const expectPending = process.env.PMO_CHAT_EXPECT_PENDING === '1'
  assert.equal(response.status(), expectPending ? 202 : 201)
  assert.equal(data.status, expectPending ? 'pending_confirmation' : 'saved')
  await page.reload(); await open()
  if (expectPending) {
    const check = page.getByRole('button', { name: 'Check submission status' })
    await check.waitFor()
    const preview = page.getByRole('button', { name: /Attachment processing.*Retry/i }); await preview.waitFor()
    assert.equal(await page.getByRole('button', { name: 'Retry this message' }).count(), 0)
    // Wait for this isolated PMO worker to confirm the original submission, via GET only.
    const deadline = Date.now() + 90_000
    for (;;) {
      const [read] = await Promise.all([page.waitForResponse(r => new URL(r.url()).pathname === statusPath), check.click()])
      assert.equal(read.request().method(), 'GET'); assert.equal(read.status(), 200)
      const { data: status } = await read.json()
      if (status.attachment_status === 'ready') break
      assert.equal(status.attachment_status, 'processing'); assert.ok(Date.now() < deadline, 'Worker did not finish binding')
      await new Promise(resolve => setTimeout(resolve, 1000))
    }
    await check.waitFor({ state: 'hidden' }); await preview.click()
  }
  const image = page.locator('[data-message-role="user"] button img[src^="blob:"]')
  await image.waitFor(); assert.deepEqual(await image.evaluate(async img => { await img.decode(); return [img.naturalWidth,img.naturalHeight] }), [2900,2500])
  const read = async path => (await (await fetch(`${API_PROXY_TARGET}${path}`, { headers: auth })).json()).data
  const confirmed = await read(statusPath), { messages } = await read(`${sessionPath}/messages`)
  assert.equal(confirmed.attachment_status, 'ready'); assert.equal(messages.length, 1)
  assert.equal(confirmed.message_id, messages[0].id); assert.equal(messages[0].content, `${caption}\n\n<rinto://attachment/${key}>`)
  assert.equal(posts, 1); assert.equal(puts, 1)
  if (process.env.PMO_CHAT_CHECK_DISCARD === '1') {
    const composer = page.getByRole('textbox')
    await composer.evaluate(async el => {
      const png = await new Promise(resolve => document.createElement('canvas').toBlob(resolve, 'image/png'))
      const transfer = new DataTransfer(); transfer.items.add(new File([png], 'unsent.png', { type: 'image/png' }))
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
    })
    await composer.fill('not submitted')
    await page.waitForFunction(() => !document.querySelector('button[aria-label="Send message"]').disabled)
    await page.getByRole('button', { name: 'Remove image' }).click()
    assert.equal(puts, 2); assert.equal(posts, 1)
  }
  if (process.env.PMO_CHAT_TEST_LEGACY_TITLE) {
    await page.getByRole('button', { name: new RegExp(process.env.PMO_CHAT_TEST_LEGACY_TITLE) }).click()
    const legacy = page.locator('[data-message-role="user"] button img[src^="blob:"]')
    await page.getByText('Legacy image', { exact: false }).first().waitFor()
    await legacy.waitFor(); assert.deepEqual(await legacy.evaluate(async img => { await img.decode(); return [img.naturalWidth,img.naturalHeight] }), [1,1])
  }
  assert.deepEqual(errors, [])
  console.log(`PASS real PMO: ${response.status()} -> saved/ready, ${size} bytes, sent image: one storage PUT, one message POST, one canonical row; reloaded image decoded.`)
} catch (error) {
  if (page) console.error(await page.locator('body').innerText())
  throw error
} finally { await browser?.close(); await server.close() }
