// Called only by check-mcp-tokens after it has verified isolation on node B.
// Node A must use the same disposable database. Keep handshake IDs in memory only.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { sandboxRpc } from './sandbox-mcp.mjs'

async function initialize(endpoint, token, resources) {
  let session
  const protocolVersion = '2025-11-25'
  async function rpc(method, params = {}) {
    const notification = method === 'notifications/initialized'
    const response = await fetch(endpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: 'Bearer ' + token, Accept: 'application/json, text/event-stream',
        'Content-Type': 'application/json', 'Mcp-Protocol-Version': protocolVersion,
        ...(session ? { 'Mcp-Session-Id': session } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', method, params, ...(notification ? {} : { id: randomUUID() }) }),
    })
    if (method === 'initialize') session = response.headers.get('mcp-session-id')
    if (response.status !== 200) {
      await response.body?.cancel()
      return { status: response.status }
    }
    const body = await response.text()
    const data = response.headers.get('content-type')?.includes('text/event-stream')
      ? body.split('\n').find(line => line.startsWith('data: {'))?.slice(6) : body
    return { status: 200, ...JSON.parse(data) }
  }
  const info = await rpc('initialize', {
    protocolVersion, capabilities: {}, clientInfo: { name: 'sandbox-grants', version: '1' },
  })
  assert.ok(session && info.result?.capabilities.tools)
  assert.equal(info.result.protocolVersion, protocolVersion)
  assert.equal(Boolean(info.result.capabilities.resources), resources)
  assert.equal((await rpc('notifications/initialized')).status, 202)
  return rpc
}

export async function checkSessions({ backend, bearer, issue, read, complete, clear, revoke, sibling }) {
  const node = process.env.MCP_TEST_NODE_A
  assert.match(node, /^http:\/\/127\.0\.0\.1:\d+$/)
  assert.notEqual(node, backend)
  const endpoint = node + '/mcp'
  async function rest(method, suffix, body) {
    const response = await fetch(backend + '/api/v1' + suffix, {
      method, redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { Authorization: 'Bearer ' + bearer, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    })
    assert.ok(response.ok, method + ' ' + suffix + ': ' + response.status)
    if (response.status !== 204) return (await response.json()).data
  }
  const marker = randomUUID()
  const doc = await rest('POST','/documents',{ title: marker, markdown: marker, kind: 'general' })
  const docPath = '/documents/' + doc.id
  const blockId = (await rest('GET',docPath)).latest_revision.blocks[0].block_id
  const prop = await rest('POST','/properties',{ name: marker, options: [{ value: 'one' }] })
  const labels = docPath + '/labels'
  const binding = labels + '/' + prop.options[0].id
  const documentUri = 'rinto://document/' + doc.id, blockUri = 'rinto://block/' + blockId
  const names = async rpc => (await rpc('tools/list')).result.tools.map(t => t.name)
  const templates = async rpc => (await rpc('resources/templates/list')).result.resourceTemplates.map(t => t.uriTemplate).sort()
  const resource = (rpc,uri) => rpc('resources/read',{ uri })
  const value = async (rpc,uri) => JSON.parse((await resource(rpc, uri)).result.contents[0].text)
  const call = (rpc,name) => rpc('tools/call',{ name, arguments: name === 'document-list' ? {} : { document_id: doc.id } })
  const show = async rpc => JSON.parse((await call(rpc,'document-show')).result.content[0].text)
  const expectDoc = async (rpc,current) => {
    assert.deepEqual(await templates(rpc), ['rinto://block/{id}','rinto://document/{id}','rinto://proposal/{id}'])
    const view = await value(rpc,documentUri)
    assert.equal(view.markdown.trim(),marker)
    assert.deepEqual(view.labels,current)
    assert.ok(!('labels' in await value(rpc,blockUri)))
  }
  for (const withBlock of [false,true]) {
    const keys = ['tool:document-show']
    if (withBlock) keys.push('resource_template:rinto://block/{id}')
    const { credential, token } = await issue(keys)
    const id = credential.id
    const modern = (method,params) => sandboxRpc(endpoint,token,method,params)
    const legacy = await initialize(endpoint,token,withBlock)
    // FastestMCP maps resource-unavailable to different JSON-RPC codes by protocol.
    const unavailable = rpc => rpc === modern ? -31000 : -32002
    const verifySibling = async () => assert.deepEqual(await read(sibling.id),sibling)
    for (const rpc of [legacy,modern]) {
      assert.deepEqual(await names(rpc),['document-show'])
      assert.deepEqual((await show(rpc)).labels,[])
      if (withBlock || rpc === modern) {
        assert.deepEqual(await templates(rpc),withBlock ? ['rinto://block/{id}'] : [])
        assert.equal((await resource(rpc,documentUri)).error.code,unavailable(rpc))
        if (withBlock) assert.ok(!('labels' in await value(rpc,blockUri)))
      }
    }
    await rest('PUT',binding)
    const current = await rest('GET',labels)
    assert.equal(current.length,1)
    for (const rpc of [legacy,modern]) assert.deepEqual((await show(rpc)).labels,current)
    assert.deepEqual(await read(id),credential)
    await verifySibling()
    await complete(id)
    const granted = await read(id)
    assert.equal(granted.capability_keys.length,9)
    assert.equal(granted.grant_revision,'2')
    assert.deepEqual(granted.retired_capability_keys,[])
    for (const rpc of [legacy,modern]) {
      const discovered = await names(rpc)
      for (const name of ['document-list','document-get_content']) {
        assert.ok(discovered.includes(name))
        const { result } = await call(rpc,name)
        assert.ok(result && !result.isError)
      }
      assert.deepEqual((await show(rpc)).labels,current)
    }
    if (!withBlock) {
      assert.equal((await legacy('resources/templates/list')).error.code,-32601)
      assert.equal((await resource(legacy,documentUri)).error.code,-32601)
      assert.ok((await legacy('ping')).result)
    }
    const reader = withBlock ? legacy : await initialize(endpoint,token,true)
    for (const rpc of [reader,modern]) await expectDoc(rpc,current)
    await rest('DELETE',binding)
    for (const rpc of [reader,modern]) await expectDoc(rpc,[])
    assert.deepEqual(await read(id),granted)
    await verifySibling()
    await clear(id)
    const empty = await read(id)
    assert.deepEqual(empty.capability_keys,[])
    assert.equal(empty.grant_revision,'3')
    for (const rpc of [legacy,modern]) {
      assert.deepEqual(await names(rpc),[])
      assert.ok((await call(rpc,'document-show')).error)
    }
    for (const rpc of [reader,modern]) {
      assert.deepEqual(await templates(rpc),[])
      for (const uri of [documentUri,blockUri]) assert.equal((await resource(rpc,uri)).error.code,unavailable(rpc))
    }
    await verifySibling()
    await revoke(id)
    for (const rpc of new Set([legacy,reader,modern])) assert.equal((await rpc('tools/list')).status,401)
    await verifySibling()
    console.log('PASS node B browser changes / node A legacy + modern:', keys.length, '-> 9 -> 0 -> 401')
  }
}
