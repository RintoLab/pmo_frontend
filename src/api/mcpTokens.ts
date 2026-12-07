import { apiResponse, type RequestOptions } from './client'
import { ApiError, mapErrorCode } from './errors'
import { getActiveLocale, translate } from '@/i18n'

export interface McpActorRef { id: string; name: string }
export interface McpCatalogActor extends McpActorRef { kind: 'human' | 'agent' }
export interface McpCapability {
  key: string
  kind: 'tool' | 'prompt' | 'resource' | 'resource_template'
  name: string
  description: string
  aliases: string[]
}
export interface McpTokenCatalog {
  actors: McpCatalogActor[]
  tools: McpCapability[]
  prompts: McpCapability[]
  resources: McpCapability[]
  resource_templates: McpCapability[]
}
export interface McpCredential {
  id: string
  actor: McpActorRef
  status: 'active' | 'actor_unavailable' | 'revoked'
  capability_keys: string[]
  issued_at: string
  revoked_at: string | null
}
export interface McpTokenInput { actor_id: string; capability_keys: string[] }
export interface IssuedMcpToken { credential: McpCredential; token: string }

const root = '/mcp-tokens'
const errorCodes = new Set([
  'unauthorized', 'not_found', 'invalid_mcp_token_request',
  'invalid_mcp_token_update_request', 'invalid_capability_keys', 'ineligible_actor', 'mcp_token_store_unavailable',
])
const record = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every(v => typeof v === 'string')

function invalid(status: number): never {
  throw new ApiError({ status, code: 'invalid_response', message: translate(getActiveLocale(), 'error.network.invalidJson') })
}

async function request(suffix: string, status: number, options: RequestOptions): Promise<unknown> {
  const res = await apiResponse(root + suffix, { ...options, cache: 'no-store', redirect: 'error' })
  const json = res.headers.get('content-type')?.includes('application/json')
  if (!res.ok) {
    // Do not put a response body, message, details, or an arbitrary server string into an exception.
    const body: unknown = json ? await res.json().catch(() => null) : null
    const code = record(body) && typeof body.error === 'string' && errorCodes.has(body.error)
      ? body.error : `http_${res.status}`
    const fallback = translate(getActiveLocale(), 'error.http.fallback', { status: res.status })
    throw new ApiError({ status: res.status, code, message: mapErrorCode(code, fallback) })
  }
  if (res.status !== status) return invalid(res.status)
  if (status === 204) return undefined
  if (!json) return invalid(status)
  // JSON.parse errors can quote fragments of a malformed signing response.
  return res.json().catch(() => invalid(status))
}

function actorRef(x: unknown, status: number): McpActorRef {
  if (!record(x) || typeof x.id !== 'string' || typeof x.name !== 'string') return invalid(status)
  return { id: x.id, name: x.name }
}

function catalogActor(x: unknown): McpCatalogActor {
  if (!record(x) || (x.kind !== 'human' && x.kind !== 'agent')) return invalid(200)
  return { ...actorRef(x, 200), kind: x.kind }
}

function capabilities(xs: unknown, kind: McpCapability['kind']): McpCapability[] {
  if (!Array.isArray(xs)) return invalid(200)
  return xs.map((x: unknown) => {
    if (!record(x) || x.kind !== kind || typeof x.key !== 'string' || typeof x.name !== 'string' ||
        typeof x.description !== 'string' || !strings(x.aliases)) return invalid(200)
    return { key: x.key, kind, name: x.name, description: x.description, aliases: x.aliases }
  })
}

function credential(x: unknown, status: number): McpCredential {
  if (!record(x) || typeof x.id !== 'string' || !strings(x.capability_keys) || typeof x.issued_at !== 'string' ||
      !(x.revoked_at === null || typeof x.revoked_at === 'string') ||
      !(x.status === 'active' || x.status === 'revoked' || x.status === 'actor_unavailable')) return invalid(status)
  // Project only public fields, including when this object came from the one-time response.
  return { id: x.id, actor: actorRef(x.actor, status), status: x.status, capability_keys: x.capability_keys, issued_at: x.issued_at, revoked_at: x.revoked_at }
}

function credentialPath(id: string) {
  if (!id || id === '.' || id === '..') throw new TypeError('Invalid credential id')
  return `/${encodeURIComponent(id)}`
}

export const mcpTokens = {
  async catalog(signal?: AbortSignal): Promise<McpTokenCatalog> {
    const data = await request('/catalog', 200, { signal })
    if (!record(data) || !Array.isArray(data.actors)) return invalid(200)
    return {
      actors: data.actors.map(catalogActor),
      tools: capabilities(data.tools, 'tool'),
      prompts: capabilities(data.prompts, 'prompt'),
      resources: capabilities(data.resources, 'resource'),
      resource_templates: capabilities(data.resource_templates, 'resource_template'),
    }
  },
  async list(signal?: AbortSignal): Promise<McpCredential[]> {
    const data = await request('', 200, { signal })
    if (!record(data) || !Array.isArray(data.tokens)) return invalid(200)
    return data.tokens.map(x => credential(x, 200))
  },
  /** Call only on explicit submission; a lost response must be reconciled via list(), not retried. */
  async issue({ actor_id, capability_keys }: McpTokenInput, signal?: AbortSignal): Promise<IssuedMcpToken> {
    const data = await request('', 201, { method: 'POST', body: { actor_id, capability_keys }, signal })
    if (!record(data) || typeof data.token !== 'string' || !data.token) return invalid(201)
    return { credential: credential(data.credential, 201), token: data.token }
  },
  async replaceCapabilities(id: string, capability_keys: readonly string[], signal?: AbortSignal): Promise<McpCredential> {
    const data = await request(credentialPath(id), 200, { method: 'PATCH', body: { capability_keys }, signal })
    if (!record(data)) return invalid(200)
    const updated = credential(data.credential, 200)
    if (updated.id !== id) return invalid(200)
    return updated
  },
  async revoke(id: string, signal?: AbortSignal): Promise<void> {
    await request(credentialPath(id), 204, { method: 'DELETE', signal })
  },
}
