import { afterEach, describe, expect, it, vi } from 'vitest'
import { mcpTokens } from './mcpTokens'

vi.mock('./apiToken', () => ({ getApiToken: () => 'browser-fixture' }))
const root = '/api/v1/mcp-tokens'
const actor = { id: 'agent-id', name: 'Agent' }
const credential = { id: 'public-id', actor, status: 'active', issued_at: '2026-12-03T00:00:00Z', revoked_at: null, capability_keys: [] }
const input = { actor_id: actor.id, capability_keys: [] }
const json = (value: unknown, status = 200) => Response.json(value, { status })
function serve(response: Response) {
  const fetcher = vi.fn().mockResolvedValueOnce(response)
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}
afterEach(() => vi.unstubAllGlobals())

describe('trusted webpage MCP credentials', () => {
  it('loads the live catalog with aliases and empty resource families unchanged', async () => {
    const tool = { key: 'tool:workset_list', kind: 'tool', name: 'workset_list', description: 'Worksets', aliases: ['review_list'] }
    const actors = [{ id: 'owner', name: 'Owner', kind: 'human' }, { ...actor, kind: 'agent' }]
    const prompt = { key: 'prompt:planning-estimate_requirement', kind: 'prompt', name: 'planning-estimate_requirement', description: 'Estimate a leaf', aliases: [] }
    const catalog = { actors, prompts: [prompt], tools: [tool], resources: [], resource_templates: [] }
    const fetcher = serve(json(catalog))
    const signal = new AbortController().signal
    await expect(mcpTokens.catalog(signal)).resolves.toEqual(catalog)
    expect(fetcher).toHaveBeenCalledWith(root + '/catalog', expect.objectContaining({ method: 'GET', signal, headers: expect.objectContaining({ Authorization: 'Bearer browser-fixture' }), cache: 'no-store' }))
  })

  it.each([
    { agents: [actor] }, // v3 is not an A1 catalog
    { actors: [actor] },
    { actors: [{ ...actor, kind: 'other' }] },
    { actors: [{ name: 'Owner', kind: 'human' }] },
  ])('rejects an incompatible actor directory', async directory => {
    serve(json({ ...directory, prompts: [], tools: [], resources: [], resource_templates: [] }))
    await expect(mcpTokens.catalog()).rejects.toMatchObject({ status: 200, code: 'invalid_response' })
  })

  it.each([
    { prompts: undefined }, { prompts: null }, { prompts: {} },
    { prompts: [{ kind: 'tool', key: 'tool:one', name: 'one', aliases: [], description: '' }] },
  ])(
    'rejects a malformed prompt directory rather than treating grants as retired ($prompts)', async ({ prompts }) => {
      serve(json({ actors: [], prompts, tools: [], resources: [], resource_templates: [] }))
      await expect(mcpTokens.catalog()).rejects.toMatchObject({ status: 200, code: 'invalid_response' })
    },
  )

  it('lists only public fields, including unavailable and revoked entries', async () => {
    const rows = [credential, { ...credential, status: 'actor_unavailable' }, { ...credential, status: 'revoked', revoked_at: credential.issued_at }]
    serve(json({ tokens: rows.map(row => ({ ...row, token: 'ignored', actor: { ...actor, extra: 'ignored' } })) }))
    await expect(mcpTokens.list()).resolves.toEqual(rows)
  })

  it('signs once with only actor and explicit scope; plaintext is separate from metadata', async () => {
    const fetcher = serve(json({ credential: { ...credential, digest: 'ignored' }, token: 'one-time-fixture' }, 201))
    const form = { ...input, token: 'must-not-be-sent' }
    await expect(mcpTokens.issue(form)).resolves.toEqual({ credential, token: 'one-time-fixture' })
    expect(fetcher).toHaveBeenCalledWith(root, expect.objectContaining({ method: 'POST', body: JSON.stringify(input), redirect: 'error', cache: 'no-store' }))
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it.each([[401, 'unauthorized'], [404, 'not_found'], [422, 'invalid_mcp_token_request'], [422, 'invalid_capability_keys'], [422, 'ineligible_actor'], [503, 'mcp_token_store_unavailable']] as const)('preserves issue failure %i %s without attaching the body or retrying', async (status, code) => {
    const fetcher = serve(json({ error: code, message: 'sensitive-fixture', details: { token: 'sensitive-fixture' } }, status))
    const result = mcpTokens.issue(input)
    await expect(result).rejects.toMatchObject({ status, code, body: null, details: undefined, fieldErrors: {} })
    await expect(result).rejects.not.toThrow('sensitive-fixture')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('does not replay POST after a lost response', async () => {
    const fetcher = vi.fn().mockRejectedValue(new TypeError('fetch failed'))
    vi.stubGlobal('fetch', fetcher)
    await expect(mcpTokens.issue(input)).rejects.toMatchObject({ status: 0, code: 'network_error' })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('rejects a malformed one-time response without exposing parser context', async () => {
    serve(new Response('sensitive-fixture', { status: 201, headers: { 'Content-Type': 'application/json' } }))
    const result = mcpTokens.issue(input)
    await expect(result).rejects.toMatchObject({ status: 201, code: 'invalid_response', body: null })
    await expect(result).rejects.not.toThrow('sensitive-fixture')
  })

  it.each([{ keys: ['tool:one'] }, { keys: [] }])('replaces one grant set by public ID, including clearing it ($keys)', async ({ keys }) => {
    const id = 'public/id'
    const updated = { ...credential, id, capability_keys: keys }
    const signal = new AbortController().signal
    const fetcher = serve(json({ credential: { ...updated, digest: 'ignored' }, token: 'ignored' }))
    await expect(mcpTokens.replaceCapabilities(id, keys, signal)).resolves.toEqual(updated)
    expect(fetcher).toHaveBeenCalledWith(root + '/public%2Fid', expect.objectContaining({ method: 'PATCH', signal,
      headers: expect.objectContaining({ Authorization: 'Bearer browser-fixture', 'Content-Type': 'application/json' }),
      body: JSON.stringify({ capability_keys: keys }), redirect: 'error', cache: 'no-store' }))
  })

  it.each([[401, 'unauthorized'], [404, 'not_found'], [422, 'invalid_capability_keys'], [422, 'invalid_mcp_token_update_request'], [503, 'mcp_token_store_unavailable']] as const)('preserves PATCH failure %i %s without exposing response details', async (status, code) => {
    const fetcher = serve(json({ error: code, details: { token: 'sensitive-fixture' } }, status))
    await expect(mcpTokens.replaceCapabilities(credential.id, [])).rejects.toMatchObject({ status, code, body: null, details: undefined })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('rejects an update result for a different credential', async () => {
    serve(json({ credential: { ...credential, id: 'different-id' } }))
    await expect(mcpTokens.replaceCapabilities(credential.id, [])).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('revokes by public identifier without a request or response body', async () => {
    const fetcher = serve(new Response(null, { status: 204 }))
    await expect(mcpTokens.revoke('public/id')).resolves.toBeUndefined()
    expect(fetcher).toHaveBeenCalledWith(root + '/public%2Fid', expect.objectContaining({ method: 'DELETE', body: undefined }))
  })

  it.each([[404, 'not_found'], [503, 'mcp_token_store_unavailable']] as const)('rejects failed DELETE %i', async (status, code) => {
    serve(json({ error: code }, status))
    await expect(mcpTokens.revoke(credential.id)).rejects.toMatchObject({ status, code, body: null })
  })

  it('does not treat a 200 fallback page as confirmed revocation', async () => {
    serve(new Response('SPA fallback'))
    await expect(mcpTokens.revoke(credential.id)).rejects.toMatchObject({ code: 'invalid_response' })
  })
})
