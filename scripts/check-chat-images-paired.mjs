// Mutating check for a DISPOSABLE, empty PMO test session on loopback only.
// See check-chat-images-isolated.py for the peer, credentials and session fixtures.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chromium } from 'playwright-core'
import { chatImageServer } from './fixtures/chat-image-vite.mjs'

const { API_PROXY_TARGET, API_TOKEN, PMO_CHAT_TEST_SESSION: session, PMO_CHAT_TEST_CASE: mode } = process.env
assert.match(API_PROXY_TARGET ?? '', /^http:\/\/127\.0\.0\.1:\d+$/)
assert.ok(API_TOKEN && /^[a-f0-9-]{36}$/i.test(session ?? ''))
assert.ok(['accepted', 'lost', 'rejected', 'invalid', 'bindfail'].includes(mode))
const accepted = mode === 'accepted', lost = mode === 'lost'
const bound = accepted || lost || mode === 'rejected'
const sessionPath = `/api/v1/chat/sessions/${session}`
const auth = { Authorization: `Bearer ${API_TOKEN}` }
const get = path => fetch(`${API_PROXY_TARGET}${path}`, { headers: auth, redirect: 'error' })
async function rows() {
  const r = await get(`${sessionPath}/messages`); assert.ok(r.ok); return (await r.json()).data.messages
}
assert.deepEqual(await rows(), [], 'Test session must start empty')
const server = await chatImageServer()
let browser, page
try {
  await server.listen()
  const origin = new URL(server.resolvedUrls.local[0]).origin
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  page = await browser.newPage(); page.setDefaultTimeout(20_000)
  let posts = 0, puts = 0
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url())
    if (!['blob:', 'data:'].includes(url.protocol) && !['127.0.0.1', 'localhost'].includes(url.hostname)) {
      errors.push('Non-loopback request'); return route.abort()
    }
    if (req.method() === 'PUT') {
      puts++; assert.notEqual(url.origin, origin); assert.equal(req.headers()['content-type'], 'image/png')
      assert.ok(!req.headers().authorization && !req.headers().cookie)
    }
    if (url.pathname.includes('/submissions/') || req.method() === 'DELETE') errors.push('Unexpected receipt read or delete')
    if (req.method() === 'POST' && url.pathname === `${sessionPath}/messages`) posts++
    await route.continue()
  })
  const open = () => page.getByRole('button', { name: new RegExp(`Pair151 ${mode}`) }).click()
  await page.goto(`${origin}/check`); await open()
  const grant = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/chat/attachments/uploads')
  const filename = mode === 'bindfail' ? 'cannot-bind.png' : 'pairing.png'
  const original = await page.locator('input[type=file]').evaluate(async (input, { filename, large }) => {
    const c = document.createElement('canvas'); c.width = large ? 2900 : 16; c.height = large ? 2500 : 16
    const ctx = c.getContext('2d'), pixels = ctx.createImageData(c.width, c.height)
    for (let i = 0; i < pixels.data.length; i += 65536) crypto.getRandomValues(pixels.data.subarray(i,i+65536))
    ctx.putImageData(pixels,0,0)
    const blob = await new Promise(resolve => c.toBlob(resolve,'image/png'))
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())), b=>b.toString(16).padStart(2,'0')).join('')
    const transfer = new DataTransfer(); transfer.items.add(new File([blob],filename,{type:'image/png'}))
    input.files=transfer.files; input.dispatchEvent(new Event('change',{bubbles:true})); return { size:blob.size, hash }
  }, {filename,large:accepted})
  if (accepted) assert.ok(original.size > 20_000_000)
  const application = await grant; assert.equal(application.status(), 201)
  assert.deepEqual(application.request().postDataJSON(), { filename, content_type: 'image/png' })
  const { data: { res_key: key, upload } } = await application.json()
  // Use only the grant issued by this disposable peer, never PMO credentials, for the staging overwrite check.
  assert.equal(new URL(upload.url).hostname, '127.0.0.1')
  const rewriteStaging = () => fetch(upload.url,{method:'PUT',headers:upload.headers,body:'not an image',redirect:'error'})
  const contentPath = `/api/v1/attachments/${key}/content`
  const caption = `RINTO-151 isolated image ${mode}`
  const composer = page.getByRole('textbox'); await composer.fill(caption)
  await page.waitForFunction(() => !document.querySelector('button[aria-label="Send message"]').disabled)
  assert.equal((await get(contentPath)).ok,false,'upload alone must not expose attachment content')
  if (mode === 'invalid') assert.ok((await rewriteStaging()).ok)
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `${sessionPath}/messages`),
    page.getByRole('button',{name:'Send message'}).click(),
  ])
  const payload=response.request().postDataJSON(); assert.deepEqual(payload.refs,[{type:'attachment',id:key}])
  const messages = await rows(); assert.equal(messages.length,accepted || lost ? 1 : 0)
  if (accepted || lost) assert.equal(messages[0].content,`${caption}\n\n<rinto://attachment/${key}>`)
  if (accepted) {
    assert.equal(response.status(),201); assert.equal((await response.json()).data.message_id,messages[0].id)
  } else {
    assert.ok(response.status() >= 400)
    if (lost) await page.getByText(/Delivery is unconfirmed/).waitFor()
    if (mode === 'rejected') await page.getByText('The chat service did not accept the message.',{exact:true}).waitFor()
    await page.getByRole('button',{name:'Retry this message'}).waitFor() // original chat failure UI; no automatic retry
    // The retry action appears before history refresh finishes and the composer restores its draft.
    await composer.filter({hasText:caption}).waitFor()
    assert.equal(await composer.textContent(),caption)
    await page.locator(`.conv-composer img[alt="${filename}"][src^="blob:"]`).waitFor()
    if (!lost) assert.equal(await page.locator('[data-message-role="user"]').count(),0)
  }
  if (bound) {
    assert.ok((await rewriteStaging()).ok)
    const image=await get(contentPath); assert.equal(image.status,200)
    assert.equal(createHash('sha256').update(new Uint8Array(await image.arrayBuffer())).digest('hex'),original.hash)
  } else assert.equal((await get(contentPath)).ok,false)
  await page.reload(); await open()
  if (accepted || lost) {
    const image=page.locator('[data-message-role="user"] button img[src^="blob:"]'); await image.waitFor()
    assert.deepEqual(await image.evaluate(async img=>{await img.decode();return [img.naturalWidth,img.naturalHeight]}),accepted?[2900,2500]:[16,16])
  }
  assert.equal(posts,1); assert.equal(puts,1)
  if (accepted) {
    await composer.evaluate(async el=>{
      const png=await new Promise(resolve=>document.createElement('canvas').toBlob(resolve,'image/png'))
      const transfer=new DataTransfer(); transfer.items.add(new File([png],'unsent.png',{type:'image/png'}))
      el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}))
    })
    await composer.fill('not submitted')
    await page.waitForFunction(()=>!document.querySelector('button[aria-label="Send message"]').disabled)
    await page.getByRole('button',{name:'Remove image'}).click(); assert.equal(puts,2); assert.equal(posts,1)
    await page.getByRole('button',{name:/Pair151 legacy/}).click()
    const legacy=page.locator('[data-message-role="user"] button img[src^="blob:"]')
    await page.getByText('Legacy image',{exact:false}).first().waitFor(); await legacy.waitFor()
    assert.deepEqual(await legacy.evaluate(async img=>{await img.decode();return [img.naturalWidth,img.naturalHeight]}),[1,1])
  }
  assert.deepEqual(errors,[])
  console.log(`PASS paired ${mode}: HTTP ${response.status()}, ${original.size} bytes, ${messages.length} message(s), bound=${bound}, no receipt reads or automatic resends`)
} catch (error) {
  if (page) console.error(await page.locator('body').innerText())
  throw error
} finally { await browser?.close(); await server.close() }
