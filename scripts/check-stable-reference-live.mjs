// Run after pnpm build against a fresh disposable backend with RINTO_FRONTEND_ORIGIN
// set to https://127.0.0.1:<REFERENCE_PORT>. Requires a local test TLS key/cert.
// Env: REFERENCE_SANDBOX=1, API_PROXY_TARGET=http://127.0.0.1:<port>, API_TOKEN,
// REFERENCE_PORT, REFERENCE_KEY, REFERENCE_CERT (optional: CHROME_PATH).
// This creates synthetic objects across all 6 stable-link types, issues temporary
// sandbox MCP tokens (revoked in finally), and deletes a block in a new revision.
// Never run against shared data.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { sandboxRpc } from './sandbox-mcp.mjs'

const { REFERENCE_SANDBOX, REFERENCE_PORT, REFERENCE_KEY, REFERENCE_CERT, API_PROXY_TARGET, API_TOKEN } = process.env
assert(REFERENCE_SANDBOX === '1' && /^http:\/\/127\.0\.0\.1:\d+$/.test(API_PROXY_TARGET) && API_TOKEN && Number(REFERENCE_PORT) > 0)
const origin = `https://127.0.0.1:${Number(REFERENCE_PORT)}`
const temporaryTokenIds = []

async function rawApi(method, path, body, expected) {
  const res = await fetch(`${API_PROXY_TARGET}/api/v1${path}`, {
    method, redirect: 'error',
    headers: { Authorization: `Bearer ${API_TOKEN}`, 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (expected !== undefined) assert.equal(res.status, expected, `${method} ${path}: HTTP ${res.status}`)
  else assert.ok(res.ok, `${method} ${path}: HTTP ${res.status}`)
  return res.status === 204 ? null : res.json()
}

const api = async (path, body) => (await rawApi(body ? 'POST' : 'GET', path, body)).data

async function issueTempToken(catalog, actorId, capabilityKeys) {
  const issued = await rawApi('POST', '/mcp-tokens', {
    actor_id: actorId,
    capability_keys: capabilityKeys,
    catalog_version: catalog.catalog_version,
  }, 201)
  temporaryTokenIds.push(issued.credential.id)
  return issued.token
}

async function convertViaMcp(token, input) {
  const response = await sandboxRpc(`${API_PROXY_TARGET}/mcp`, token, 'tools/call', {
    name: 'link-convert',
    arguments: { input },
  })
  assert.equal(response.status, 200)
  assert.ok(response.result && !response.result.isError, JSON.stringify(response))
  assert.equal(response.result.content.length, 1)
  assert.equal(response.result.content[0].type, 'text')
  const parsed = JSON.parse(response.result.content[0].text)
  assert.deepEqual(Object.keys(parsed).sort(), ['id', 'type', 'uri', 'web_url'])
  assert.deepEqual(response.result.structuredContent, parsed)
  return parsed
}

let browser
let source
let server
try {
  const catalog = await rawApi('GET', '/mcp-tokens/catalog', undefined, 200)
  assert.equal(catalog.mapping_version, 'r8.2')
  const actor = catalog.actors.find(a => a.kind === 'human') ?? catalog.actors[0]
  assert.ok(actor, 'Sandbox catalog must include an eligible actor')

  const converterToken = await issueTempToken(catalog, actor.id, ['tool:link-convert'])
  const writerToken = await issueTempToken(catalog, actor.id, ['tool:document-update_content'])

  const draftBookTitle = 'Stable link draft book'
  const draftBook = await api('/worksets', { title: draftBookTitle })

  const requirementTitle = 'Stable link requirement'
  const requirement = await api('/requirements', { title: requirementTitle })

  const docTitle = 'Stable link browser test'
  const blockText = 'Open this exact block.'
  const doc = await api('/documents', { title: docTitle, markdown: `# Overview\n\n${blockText}` })
  const { latest_revision } = await api(`/documents/${doc.id}`)
  const block = latest_revision.blocks.find(row => row.content.includes(blockText)).block_id

  const annotationText = 'Stable link annotation note.'
  const annotation = await api(`/documents/${doc.id}/annotations`, {
    actor_id: actor.id,
    content: annotationText,
    block_id: block,
    block_text: blockText,
    selected_text: blockText,
  })

  const proposalDoc = await api('/documents', {
    title: 'Stable link proposal document',
    markdown: '# Proposal Base\n\nOriginal paragraph for proposal.',
  })
  const { latest_revision: proposalRev } = await api(`/documents/${proposalDoc.id}`)
  const proposalBlock = proposalRev.blocks.find(row => row.content.includes('Original paragraph for proposal.')).block_id
  await rawApi('POST', `/documents/${proposalDoc.id}/formalize`, {})
  const updatedText = 'Updated paragraph proposed via MCP.'
  const wcResult = await sandboxRpc(`${API_PROXY_TARGET}/mcp`, writerToken, 'tools/call', {
    name: 'document-update_content',
    arguments: {
      document_id: proposalDoc.id,
      base_revision_id: proposalRev.id,
      block_ops: [{ op: 'update', block_id: proposalBlock, content: updatedText }],
    },
  })
  assert.ok(wcResult.result && !wcResult.result.isError, JSON.stringify(wcResult))
  const proposals = await api(`/documents/${proposalDoc.id}/proposals`)
  const proposal = proposals.find(p => p.operation === 'update') ?? proposals[0]
  assert.ok(proposal, 'Expected at least one proposal on formalized document')

  const cases = [
    {
      type: 'draft_book',
      id: draftBook.id,
      target: `/draft-books/${draftBook.id}`,
      verify: async page => { await page.getByText(draftBookTitle).first().waitFor() },
    },
    {
      type: 'requirement',
      id: requirement.id,
      target: `/requirements/${requirement.id}`,
      verify: async page => { await page.getByText(requirementTitle).first().waitFor() },
    },
    {
      type: 'document',
      id: doc.id,
      target: `/documents/${doc.id}`,
      verify: async page => { await page.getByText(blockText, { exact: true }).waitFor() },
    },
    {
      type: 'block',
      id: block,
      target: `/documents/${doc.id}?block=${block}`,
      verify: async page => {
        await page.waitForFunction(id => document.activeElement?.getAttribute('data-block-id') === id, block)
        assert.ok(await page.locator(`[data-block-id="${block}"][aria-current="location"]`).isVisible())
      },
      verifyAfterReload: async page => {
        await page.locator(`[data-block-id="${block}"][aria-current="location"]`).waitFor()
      },
    },
    {
      type: 'annotation',
      id: annotation.id,
      target: `/documents/${doc.id}?annotation=${annotation.id}`,
      verify: async page => { await page.getByText(annotationText).first().waitFor() },
    },
    {
      type: 'proposal',
      id: proposal.id,
      target: `/documents/${proposalDoc.id}/proposals/${proposal.id}`,
      verify: async page => { await page.getByText(updatedText).first().waitFor() },
    },
  ]

  // Convert all 6 URIs via MCP link-convert (only tool:link-convert granted) and verify format parity with REST resolve.
  const convertedByType = new Map()
  for (const item of cases) {
    const uri = `rinto://${item.type}/${item.id}`
    const converted = await convertViaMcp(converterToken, uri)
    assert.deepEqual(converted, {
      type: item.type,
      id: item.id,
      uri,
      web_url: `${origin}/r/${item.type}/${item.id}`,
    })
    convertedByType.set(item.type, converted)
  }
  const restResolved = await api('/references/resolve', { uris: cases.map(c => `rinto://${c.type}/${c.id}`) })
  for (const item of cases) {
    const match = restResolved.find(r => r.uri === `rinto://${item.type}/${item.id}`)
    assert.equal(match?.web_url, convertedByType.get(item.type).web_url)
  }

  server = await preview({ preview: { host: '127.0.0.1', port: Number(REFERENCE_PORT), strictPort: true,
    https: { key: readFileSync(REFERENCE_KEY), cert: readFileSync(REFERENCE_CERT) },
  } })
  // Stand-in for an external document: ordinary anchors on another origin, no PMO credentials.
  source = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    const links = cases.map(c => `<a href="${convertedByType.get(c.type).web_url}">Open ${c.type}</a>`).join('\n')
    res.end(links)
  })
  await new Promise(resolve => source.listen(0, '127.0.0.1', resolve))
  const start = `http://127.0.0.1:${source.address().port}/`
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ ignoreHTTPSErrors: true, locale: 'en-US' })
  page.setDefaultTimeout(15000)
  await page.addInitScript(() => localStorage.setItem('pmo-locale', 'en-US'))
  let reads = 0
  page.on('request', req => { if (new URL(req.url()).pathname === `/api/v1/documents/${doc.id}`) reads++ })

  async function openLink(type, id) {
    const webUrl = convertedByType.get(type).web_url
    await page.goto(start)
    const [entry, result] = await Promise.all([
      page.waitForResponse(res => res.url() === webUrl && res.request().isNavigationRequest()),
      page.waitForResponse(res => new URL(res.url()).pathname === `/api/v1/references/target/${type}/${id}`),
      page.getByRole('link', { name: `Open ${type}`, exact: true }).click(),
    ])
    assert.equal(entry.status(), 200)
    assert.equal(await entry.request().headerValue('authorization'), null)
    assert.match(await entry.headerValue('content-type'), /text\/html/)
    assert.equal(await result.headerValue('location'), null)
    assert.match(await result.headerValue('cache-control'), /no-store/)
    return result
  }

  for (const item of cases) {
    const resolved = await openLink(item.type, item.id)
    assert.equal(resolved.status(), 200)
    assert.deepEqual(await resolved.json(), { target_path: item.target })
    await page.waitForURL(origin + item.target)
    await item.verify(page)
    await page.reload()
    await page.waitForURL(origin + item.target)
    await (item.verifyAfterReload ?? item.verify)(page)
    await page.goBack()
    assert.equal(page.url(), start)
  }

  const blockWebUrl = convertedByType.get('block').web_url
  const beforeFailure = reads
  async function refused(status) {
    const response = await openLink('block', block)
    assert.equal(response.status(), status)
    assert.equal(await response.headerValue('location'), null)
    assert.ok(!('target_path' in await response.json()))
    await page.getByRole('alert').waitFor()
    assert.equal(page.url(), blockWebUrl)
    assert.equal(await page.getByText(blockText, { exact: true }).count(), 0)
    assert.equal(reads, beforeFailure)
  }
  for (const apiToken of ['', 'invalid-sandbox-credential']) {
    // Swap only the browser credential. All auth and resource decisions use the real API.
    await page.route('**/config.json', route => route.fulfill({ json: { apiToken, resourceLinkAllowedHosts: [] } }))
    await refused(401)
    await page.unroute('**/config.json')
  }
  await rawApi('PUT', `/documents/${doc.id}/content`, { base_revision_id: latest_revision.id, block_ops: [{ op: 'delete', block_id: block }] })
  await refused(404)
  // Pure link conversion still returns the exact 4-field pair after block deletion.
  assert.deepEqual(await convertViaMcp(converterToken, `rinto://block/${block}`), convertedByType.get('block'))
  console.log('PASS: MCP link-convert → 6 stable URLs (draft_book, requirement, document, block, annotation, proposal) → SPA → authenticated API (no-store, no Location) → landing, reload, Back; 401 and deleted-block 404 verified.')
} finally {
  for (const id of temporaryTokenIds) {
    await rawApi('DELETE', `/mcp-tokens/${id}`, undefined).catch(() => {})
  }
  await browser?.close()
  source?.close()
  if (server) await new Promise(resolve => server.httpServer.close(resolve))
}
