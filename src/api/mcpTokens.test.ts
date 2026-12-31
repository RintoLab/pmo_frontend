import { afterEach, describe, expect, it, vi } from 'vitest'
import { mcpTokens } from './mcpTokens'

vi.mock('./apiToken', () => ({ getApiToken: () => 'browser-fixture' }))
const root = '/api/v1/mcp-tokens'
const actor = { id: '01a27d9b-4ecc-7ca1-ad7e-1cc70c00a8c6', name: 'Agent' }
const credential = { id: '01a27d9a-b39e-7b80-9051-b9fe68c53e37',
  baseline: 'b', grant_revision: '1', retired_capability_keys: [], unknown_capability_keys: [], write_block: null, actor, status: 'active', issued_at: '2026-12-03T00:00:00Z', revoked_at: null, capability_keys: [] }
const input = { actor_id: actor.id, capability_keys: [], catalog_version: 'v' }
const patch = { ...input, intent: 'replace' as const, grant_revision: '1', baseline: 'b' }
const meta = { mapping_version: 'r8.8', catalog_version: 'v', completion_enabled: false, cells: [] }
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
    const actors = [{ id: credential.id, name: 'Owner', kind: 'human' }, { ...actor, kind: 'agent' }]
    const prompt = { key: 'prompt:planning-estimate_requirement', kind: 'prompt', name: 'requirement-estimate', description: 'Estimate a leaf', aliases: [] }
    const catalog = { ...meta, actors, prompts: [prompt], tools: [tool], resources: [], resource_templates: [], permissions: [] }
    const fetcher = serve(json(catalog))
    const signal = new AbortController().signal
    await expect(mcpTokens.catalog(signal)).resolves.toEqual(catalog)
    expect(fetcher).toHaveBeenCalledWith(root + '/catalog', expect.objectContaining({ method: 'GET', signal, headers: expect.objectContaining({ Authorization: 'Bearer browser-fixture' }), cache: 'no-store' }))
  })

  it('requires the permissions family and decodes individual published permissions', async () => {
    const base = { ...meta, actors: [], tools: [], prompts: [], resources: [], resource_templates: [] }
    const permission = { kind: 'permission', key: 'permission:case-document_label_bind',
      name: 'case-document_label_bind', aliases: [], description: '' }
    serve(json({ ...base, permissions: [permission] }))
    await expect(mcpTokens.catalog()).resolves.toMatchObject({ permissions: [permission] })
    serve(json(base))
    await expect(mcpTokens.catalog()).rejects.toMatchObject({ code: 'invalid_response' })
    serve(json({ ...base, permissions: [{ ...permission, kind: 'tool' }] }))
    await expect(mcpTokens.catalog()).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it.each([
    { retired: ['tool:reference-resolve'] },
    { extra: true },
  ])('rejects any extra top-level field in the catalog response (%j)', async extra => {
    serve(json({ ...meta, ...extra, actors: [], prompts: [], tools: [], resources: [], resource_templates: [], permissions: [] }))
    await expect(mcpTokens.catalog()).rejects.toMatchObject({ status: 200, code: 'invalid_response' })
  })

  it.each([
    { agents: [actor] }, // v3 is not an A1 catalog
    { actors: [actor] },
    { actors: [{ ...actor, kind: 'other' }] },
    { actors: [{ name: 'Owner', kind: 'human' }] },
  ])('rejects an incompatible actor directory', async directory => {
    serve(json({ ...meta, ...directory, prompts: [], tools: [], resources: [], resource_templates: [], permissions: [] }))
    await expect(mcpTokens.catalog()).rejects.toMatchObject({ status: 200, code: 'invalid_response' })
  })

  it.each([
    { prompts: undefined }, { prompts: null }, { prompts: {} },
    { prompts: [{ kind: 'tool', key: 'tool:one', name: 'one', aliases: [], description: '' }] },
  ])(
    'rejects a malformed prompt directory rather than treating grants as retired ($prompts)', async ({ prompts }) => {
      serve(json({ ...meta, actors: [], prompts, tools: [], resources: [], resource_templates: [], permissions: [] }))
      await expect(mcpTokens.catalog()).rejects.toMatchObject({ status: 200, code: 'invalid_response' })
    },
  )

  it('lists only public fields, including unavailable and revoked entries', async () => {
    const rows = [credential, { ...credential, id: actor.id, status: 'actor_unavailable' }, { ...credential, id: '01a27d9b-4ecc-7ca1-ad7e-1cc70c00a8c7', status: 'revoked', revoked_at: credential.issued_at }]
    serve(json({ complete: true, catalog_version: 'v', tokens: rows.map(row => ({ ...row, token: 'ignored', actor: { ...actor, extra: 'ignored' } })) }))
    await expect(mcpTokens.list()).resolves.toEqual({ complete: true, catalog_version: 'v', tokens: rows })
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

  it.each([401, 403])('handles %i without waiting for an error body', async status => {
    const response = json({}, status)
    const parse = vi.spyOn(response, 'json')
    serve(response)
    await expect(mcpTokens.catalog()).rejects.toMatchObject({ status })
    expect(parse).not.toHaveBeenCalled()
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
    const id = credential.id
    const updated = { ...credential, id, capability_keys: keys }
    const signal = new AbortController().signal
    const fetcher = serve(json({ credential: { ...updated, digest: 'ignored' }, token: 'ignored' }))
    await expect(mcpTokens.replaceCapabilities(id, { ...patch, capability_keys: keys }, signal)).resolves.toEqual(updated)
    expect(fetcher).toHaveBeenCalledWith(root + '/' + credential.id, expect.objectContaining({ method: 'PATCH', signal,
      headers: expect.objectContaining({ Authorization: 'Bearer browser-fixture', 'Content-Type': 'application/json' }),
      body: JSON.stringify({ actor_id: actor.id, intent: patch.intent, capability_keys: keys, grant_revision: '1', baseline: 'b', catalog_version: 'v' }), redirect: 'error', cache: 'no-store' }))
  })

  it.each([[401, 'unauthorized'], [404, 'not_found'], [422, 'invalid_capability_keys'], [422, 'invalid_mcp_token_update_request'], [503, 'mcp_token_store_unavailable']] as const)('preserves PATCH failure %i %s without exposing response details', async (status, code) => {
    const fetcher = serve(json({ error: code, message: 'sensitive-fixture', details: {} }, status))
    await expect(mcpTokens.replaceCapabilities(credential.id, patch)).rejects.toMatchObject({ status, code, body: null, details: undefined })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('rejects an update result for a different credential', async () => {
    serve(json({ credential: { ...credential, id: actor.id } }))
    await expect(mcpTokens.replaceCapabilities(credential.id, patch)).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('revokes by public identifier without a request or response body', async () => {
    const fetcher = serve(new Response(null, { status: 204 }))
    await expect(mcpTokens.revoke(credential.id)).resolves.toBeUndefined()
    expect(fetcher).toHaveBeenCalledWith(root + '/' + credential.id, expect.objectContaining({ method: 'DELETE', body: undefined }))
  })

  it.each([[404, 'not_found'], [503, 'mcp_token_store_unavailable']] as const)('rejects failed DELETE %i', async (status, code) => {
    serve(json({ error: code }, status))
    await expect(mcpTokens.revoke(credential.id)).rejects.toMatchObject({ status, code, body: null })
  })

  it.each([
    { error: 'grant_conflict' }, { error: 'grant_conflict', message: '', details: null },
    { error: 'grant_target_unavailable', message: 'secret', details: { token: 'secret' } },
  ])('does not trust a malformed local refusal', async body => {
    serve(json(body, 409))
    await expect(mcpTokens.replaceCapabilities(credential.id, patch)).rejects.toMatchObject({ code: 'http_409', body: null })
  })

  it.each([{ tokens: [credential, credential] }, { tokens: [{ ...credential, baseline: undefined }] },
    { tokens: [{ ...credential, retired_capability_keys: null }] }, { tokens: [{ ...credential, grant_revision: '01' }] },
    { tokens: [credential], complete: undefined }])('rejects ambiguous lists', async fields => {
    serve(json({ complete: true, catalog_version: 'v', ...fields }))
    await expect(mcpTokens.list()).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('does not treat a 200 fallback page as confirmed revocation', async () => {
    serve(new Response('SPA fallback'))
    await expect(mcpTokens.revoke(credential.id)).rejects.toMatchObject({ code: 'invalid_response' })
  })
})
