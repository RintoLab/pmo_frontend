// Browser contract check: real composer, local PMO and cross-origin storage doubles.
// No workspace credentials. Run: CHROME_PATH=... node scripts/check-chat-images.mjs
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const html = `<main id="root"></main><script type="module">
import React from 'react'; import {createRoot} from 'react-dom/client';
import {MemoryRouter} from 'react-router-dom';
import {ConversationChatPanel} from '/src/components/chat/ConversationChatPanel.tsx';
import {I18nContext} from '/src/i18n/context.ts'; import {translate} from '/src/i18n/index.ts';
import {loadRuntimeConfig} from '/src/config.ts'; import '/src/index.css';
await loadRuntimeConfig(); const h=React.createElement;
createRoot(root).render(h(MemoryRouter,null,h(I18nContext.Provider,{value:{locale:'en-US',t:k=>translate('en-US',k)}},h(ConversationChatPanel,{splitLayout:true}))));
</script>`
const server = await createServer({mode:'test', server:{host:'127.0.0.1', port:0}, plugins:[{
  name:'chat-images-check', configureServer(vite) { vite.middlewares.use(async (req,res,next) => {
    if (req.url !== '/check') return next()
    res.setHeader('Content-Type','text/html'); res.end(await vite.transformIndexHtml('/check', html))
  }) },
}]})
const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII=','base64')
const storage = 'https://staging.example.test'
const oldId = '375f82ef-45bd-4443-ada7-591f4c387a19'
const session = {id:'session-a', agent_id:'a', status:'active', title:'Image test', updated_at:new Date().toISOString()}
const history = [{id:'legacy', role:'user', content:`<rinto://attachment/${oldId}>`, chat_session_id:session.id}]
const files = new Map(), grants = [], writes = [], receipts = new Map(), problems = []
let bound = false, browser, page
try {
  await server.listen()
  browser = await chromium.launch({executablePath:process.env.CHROME_PATH})
  page = await browser.newPage()
  page.setDefaultTimeout(12_000)
  page.on('pageerror', err => problems.push(err.message))
  await page.route('**/config.json', route => route.fulfill({json:{apiToken:'fixture-only',resourceLinkAllowedHosts:[]}}))
  await page.route(`${storage}/**`, async route => {
    const req = route.request(), key = new URL(req.url()).pathname.slice(1)
    const bytes = req.postDataBuffer()
    assert.equal(req.method(), 'PUT'); assert.ok(grants.includes(key))
    assert.equal(req.headers()['x-test-signed'], 'fixed'); assert.ok(!req.headers().authorization)
    assert.ok(!req.headers().cookie); assert.ok(!req.headers().referer)
    files.set(key, bytes)
    await route.fulfill({status:200, headers:{'access-control-allow-origin':'*'}})
  })
  await page.route('**/api/v1/**', route => {
    const req = route.request(), path = new URL(req.url()).pathname.replace('/api/v1','')
    const data = value => route.fulfill({json:{data:value}})
    const error = (code,status) => route.fulfill({status,json:{error:code}})
    assert.equal(req.headers().authorization, 'Bearer fixture-only')
    if (path === '/chat/agents') return data([{id:'a', name:'Agent', source:'multica', kind:'agent', description:null, avatar_url:null, archived_at:null}])
    if (path === '/actors') return data([{id:'u', name:'User', source:'human', kind:'human', enabled:true}])
    if (path === '/prompt_shortcuts') return data([])
    if (path === '/chat/sessions') return data([session])
    if (path === '/chat/sessions/session-a') return data(session)
    if (path === '/chat/attachments/uploads') {
      assert.equal(req.method(), 'POST'); const meta = req.postDataJSON()
      assert.deepEqual(Object.keys(meta).sort(), ['content_type','filename'])
      assert.equal(meta.content_type, 'image/png')
      const key = `${crypto.randomUUID()}.png`; grants.push(key)
      const expires = new Date(Date.now()+300_000).toISOString()
      return data({res_key:key, uri:`rinto://attachment/${key}`, upload_expires_at:expires, bind_expires_at:expires,
        upload:{method:'PUT',url:`${storage}/${key}?signature=fake`,headers:{'x-test-signed':'fixed'}}})
    }
    if (path === '/references/resolve') return data(req.postDataJSON().uris.map(uri => ({uri, type:'attachment',state:'ok',title:'Attachment'})))
    if (path === '/chat/sessions/session-a/messages') {
      if (req.method() === 'GET') return data({messages:history,has_more:false,next_cursor:null})
      const payload = req.postDataJSON(); writes.push(payload)
      if (receipts.has(payload.submission_id)) return data(receipts.get(payload.submission_id))
      assert.deepEqual(payload.refs,[{type:'attachment',id:grants[0]}])
      const content = `${payload.content}\n\n<rinto://attachment/${grants[0]}>`
      history.push({id:'saved',role:'user',content,chat_session_id:session.id})
      receipts.set(payload.submission_id,{message_id:'saved',task_id:'task'})
      return error('chat_timeout',504) // Already saved; PMO reconciles the original id.
    }
    if (path === `/attachments/${oldId}/content`) return route.fulfill({contentType:'image/png',body:tinyPng})
    if (grants.length && path === `/attachments/${grants[0]}/content`) return bound
      ? route.fulfill({contentType:'image/png',body:files.get(grants[0])}) : error('attachment_processing',409)
    problems.push(`${req.method()} ${path}`); return error('unexpected',500)
  })
  await page.routeWebSocket('**/socket/websocket?**', ws => ws.onMessage(raw => {
    const [joinRef,ref,topic,event] = JSON.parse(raw)
    ws.send(JSON.stringify([joinRef,ref,topic,'phx_reply',{status:'ok',response:event==='phx_join'?{realtime:'ready'}:{}}]))
  }))
  // Real PNG, large by pixels/entropy rather than appended junk. Each edge < 8000.
  await page.goto(new URL('/check',server.resolvedUrls.local[0]).href)
  await page.getByRole('button',{name:/Image test/}).click()
  const png = await page.evaluate(async () => {
    const canvas=document.createElement('canvas'); canvas.width=2900; canvas.height=2500
    const ctx=canvas.getContext('2d'), pixels=ctx.createImageData(canvas.width,canvas.height)
    for(let i=0;i<pixels.data.length;i+=65536) crypto.getRandomValues(pixels.data.subarray(i,i+65536))
    ctx.putImageData(pixels,0,0)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  const largePng=Buffer.from(png,'base64'); assert.ok(largePng.length>20_000_000)
  const picker=page.locator('input[type=file]'), composer=page.getByRole('textbox')
  const send=page.getByRole('button',{name:'Send message'})
  // A forged MIME type does not grant a preview or a credential.
  await picker.setInputFiles({name:'not-an-image.png',mimeType:'image/png',buffer:Buffer.from('not PNG')})
  await page.getByText('Upload failed',{exact:true}).waitFor()
  assert.equal(grants.length,0)
  await page.getByRole('button',{name:'Remove image'}).click()
  const overDimension = await page.evaluate(() => {
    const c=document.createElement('canvas'); c.width=8001; c.height=1
    return c.toDataURL().split(',')[1]
  })
  await picker.setInputFiles({name:'too-wide.png',mimeType:'image/png',buffer:Buffer.from(overDimension,'base64')})
  await page.getByText('Upload failed',{exact:true}).waitFor()
  assert.equal(grants.length,0)
  await page.getByRole('button',{name:'Remove image'}).click()
  await picker.setInputFiles({name:'large.png',mimeType:'image/png',buffer:largePng})
  await composer.fill('Review this image'); await send.click()
  assert.equal(createHash('sha256').update(files.get(grants[0])).digest('hex'),createHash('sha256').update(largePng).digest('hex'))
  await page.getByRole('button',{name:/Attachment processing/}).waitFor()
  await page.getByRole('button',{name:'Retry this message'}).click()
  await page.getByRole('button',{name:'Retry this message'}).waitFor({state:'hidden'})
  assert.deepEqual(writes[0],writes[1]); assert.equal(receipts.size,1)
  await page.reload(); await page.getByRole('button',{name:/Image test/}).click()
  const pending=page.getByRole('button',{name:/Attachment processing/}); await pending.waitFor()
  bound=true; await pending.click()
  const pictures=page.locator('[data-message-role="user"] button img[src^="blob:"]')
  await pictures.nth(1).waitFor(); await pictures.evaluateAll(images=>Promise.all(images.map(img=>img.decode())))
  assert.equal(await pictures.count(),2); assert.equal(writes.length,2,'preview retry must not submit')
  // Pasting shares the validated upload flow. Removing a draft does not DELETE on PMO.
  await composer.evaluate((el,b64)=>{
    const transfer=new DataTransfer(); transfer.items.add(new File([Uint8Array.from(atob(b64),s=>s.charCodeAt(0))],'clipboard.png',{type:'image/png'}))
    el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}))
  },tinyPng.toString('base64'))
  await composer.fill('Unsent'); await page.waitForFunction(()=>!document.querySelector('button[aria-label="Send message"]').disabled)
  assert.equal(files.size,2); await page.getByRole('button',{name:'Remove image'}).click()
  assert.equal(writes.length,2); assert.deepEqual(problems,[])
  console.log(`PASS: ${largePng.length} bytes direct PUT, paste/remove, timeout reconciliation, reload, read-only preview retry and legacy image (test doubles).`)
} catch (error) {
  console.error(problems, await page?.locator('body').innerText()); throw error
} finally { await browser?.close(); await server.close() }
