import { randomUUID } from 'node:crypto'

// The real-mode browser-issued secrets are used only in memory, against the loopback MCP endpoint.
export async function sandboxRpc(endpoint, token, method, params = {}) {
  const version = '2026-07-28'
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      'Mcp-Protocol-Version': version,
      'Mcp-Method': method,
      ...(params.name || params.uri ? { 'Mcp-Name': params.name || params.uri } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: randomUUID(), method, params: {
      ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': version, 'io.modelcontextprotocol/clientCapabilities': {} },
    } }),
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
  })
  if (response.status !== 200) {
    await response.body?.cancel()
    return { status: response.status }
  }
  const body = await response.text()
  const data = response.headers.get('content-type')?.includes('text/event-stream')
    ? body.split('\n').find((line) => line.startsWith('data: '))?.slice(6) : body
  return { status: response.status, ...JSON.parse(data) }
}
