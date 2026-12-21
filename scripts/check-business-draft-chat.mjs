// Run: node scripts/check-business-draft-chat.mjs
// Mounts the real app shell and chat dock. All authorization, REST and realtime are synthetic.
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'

const link = 'https://example.test/worksets/book/documents/item?revision=v2'
const html = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script type="module">
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from '/src/components/layout/AppShell.tsx';
import { useBusinessDraftChat } from '/src/hooks/BusinessDraftChatContext.ts';
import { I18nContext } from '/src/i18n/context.ts';
import { translate } from '/src/i18n/index.ts';
import { ThemeProvider } from '/src/theme/ThemeProvider.tsx';
import { FlashProvider } from '/src/components/ui/flash.tsx';
import '/src/index.css';
const h = React.createElement;
const candidate = { href: ${JSON.stringify(link)}, targetKey: 'book/item/v2', authorizationGeneration: 1 };
function Fixture() {
  const chat = useBusinessDraftChat();
  const [result, setResult] = useState('');
  return h('section', null,
    ...['Allow append', 'Cancel append', 'Lose access during confirm'].map(action => h('button', { key: action, onClick: async () => {
      let authorized = true;
      const outcome = await chat.openWithDraft({
        async authorize() { return authorized ? candidate : null },
        async confirmAppend() { if (action === 'Lose access during confirm') authorized = false; return action !== 'Cancel append' },
      });
      setResult(outcome);
    } }, action)),
    h('button', { onClick: () => chat.clearDraftLink(candidate.targetKey) }, 'Revoke prefilled link'),
    h('output', { 'aria-label': 'Prefill outcome' }, result));
}
createRoot(document.getElementById('root')).render(h(MemoryRouter, {initialEntries:['/worksets']},
  h(I18nContext.Provider, {value:{locale:'en-US', setLocale(){}, t:(key, params)=>translate('en-US',key,params)}},
    h(ThemeProvider, null, h(FlashProvider, null,
      h(Routes, null, h(Route, {element:h(AppShell)}, h(Route, {path:'/worksets', element:h(Fixture)}))))))));
</script></html>`

const server = await createServer({ mode: 'test', server: { host: '127.0.0.1', port: 0 }, plugins: [{
  name: 'business-draft-chat-check', configureServer(vite) { vite.middlewares.use(async (req, res, next) => {
    if (req.url !== '/business-draft-chat-check') return next()
    res.setHeader('Content-Type', 'text/html')
    res.end(await vite.transformIndexHtml(req.url, html))
  }) },
}] })
const stamp = '2026-12-21T12:00:00Z'
const session = { id: 'test-session', agent_id: 'agent-a', status: 'active', title: 'Fixture topic', created_at: stamp, updated_at: stamp }
const history = { messages: [], has_more: false, next_cursor: null }
const writes = []
let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/config.json', route => route.fulfill({ json: {} }))
  await page.route('**/api/v1/**', (route) => {
    const { pathname } = new URL(route.request().url())
    if (route.request().method() !== 'GET') { writes.push(pathname); return route.fulfill({ status: 500, json: { error: 'unexpected_write' } }) }
    const reply = data => route.fulfill({ json: { data } })
    if (pathname.endsWith('/chat/sessions')) return reply([session])
    if (pathname.endsWith(`/chat/sessions/${session.id}`)) return reply(session)
    if (pathname.endsWith(`/chat/sessions/${session.id}/messages`)) return reply(history)
    if (pathname.endsWith('/chat/agents')) return reply([{ id: 'agent-a', name: 'Agent A', kind: 'agent', source: 'multica', archived_at: null }])
    return reply([])
  })
  await page.routeWebSocket('**/socket/websocket?**', ws => ws.onMessage(raw => {
    const [joinRef, ref, topic, event] = JSON.parse(raw)
    ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: { realtime: 'ready' } }]))
    if (event === 'phx_join') ws.send(JSON.stringify([joinRef, null, topic, 'snapshot', { history, pending: null }]))
  }))
  await page.goto(new URL('/business-draft-chat-check', server.resolvedUrls.local[0]).href)
  const fixture = page.getByLabel('Prefill outcome')
  const click = name => page.getByRole('button', { name, exact: true }).click()
  const message = page.locator('.workbench-chat').getByRole('textbox', { name: 'Message', exact: true })
  await click('Allow append')
  await fixture.getByText('unavailable', { exact: true }).waitFor()
  await click('New topic')
  await message.fill('A local draft survives closing the dock')
  await click('Close')
  await click('Topics')
  assert.equal(await message.innerText(), 'A local draft survives closing the dock')
  await click('Allow append')
  assert.equal(await fixture.innerText(), 'unavailable', 'An unsent draft is not an existing session')
  await page.reload()
  await page.getByText('Fixture topic', { exact: true }).click()
  await message.waitFor()
  await click('Allow append')
  await fixture.getByText('prefilled', { exact: true }).waitFor()
  assert.equal(await message.innerText(), link)
  await message.fill('Existing text')
  await click('Cancel append')
  await fixture.getByText('cancelled', { exact: true }).waitFor()
  assert.equal(await message.innerText(), 'Existing text')
  await click('Lose access during confirm')
  await fixture.getByText('changed', { exact: true }).waitFor()
  assert.equal(await message.innerText(), 'Existing text')
  await click('Allow append')
  await fixture.getByText('prefilled', { exact: true }).waitFor()
  assert.equal(await message.innerText(), `Existing text\n${link}`)
  await click('Revoke prefilled link')
  assert.equal(await message.innerText(), 'Existing text')
  assert.deepEqual(writes, [], 'Prefill must neither create a session nor submit a message')
  assert.deepEqual(errors, [])
  console.log('Business draft chat passed: existing session only, empty/nonempty input, refusal, mid-confirmation denial, prefill removal, and draft retention.')
} finally {
  await browser?.close()
  await server.close()
}
