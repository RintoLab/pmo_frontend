import { apiResponse, type RequestOptions } from './client'
import { ApiError, mapErrorCode } from './errors'
import { getActiveLocale, translate } from '@/i18n'

export interface McpActorRef { id: string; name: string }
export interface McpCatalogActor extends McpActorRef { kind: 'human' | 'agent' }
export interface McpCapability {
  key: string
  kind: 'tool' | 'prompt' | 'resource' | 'resource_template' | 'permission'
  name: string
  description: string
  aliases: string[]
}
export interface McpTokenCatalog {
  catalog_version: string
  mapping_version: string
  completion_enabled: boolean
  cells: { resource: string; operation: string; capability_keys: string[] }[]
  actors: McpCatalogActor[]
  tools: McpCapability[]
  prompts: McpCapability[]
  resources: McpCapability[]
  resource_templates: McpCapability[]
  permissions: McpCapability[]
}
export interface McpCredential {
  id: string
  actor: McpActorRef
  status: 'active' | 'actor_unavailable' | 'revoked'
  capability_keys: string[]
  retired_capability_keys: string[]
  unknown_capability_keys: string[]
  grant_revision: string
  baseline: string
  write_block: null | 'unknown_key' | 'duplicate_key' | 'restricted'
  issued_at: string
  revoked_at: string | null
}
export interface McpTokenList { tokens: McpCredential[]; complete: boolean; catalog_version: string }
export interface McpTokenInput { actor_id: string; capability_keys: readonly string[]; catalog_version: string }
export interface McpTokenChange extends McpTokenInput {
  intent: 'replace' | 'complete'
  grant_revision: string
  baseline: string
}
export interface IssuedMcpToken { credential: McpCredential; token: string }

const root = '/mcp-tokens'
const errorCodes = new Set([
  'grant_target_unavailable', 'grant_conflict', 'grant_blocked', 'invalid_completion',
  'catalog_changed', 'completion_disabled',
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
  const json = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === 'application/json'
  if (res.status === 401 || res.status === 403) {
    // The status is sufficient. Don't leave credentials visible while a body stalls.
    const code = res.status === 401 ? 'unauthorized' : 'forbidden'
    throw new ApiError({ status: res.status, code, message: translate(getActiveLocale(), 'mcpTokens.unauthorized') })
  }
  if (!res.ok) {
    // Do not put a response body, message, details, or an arbitrary server string into an exception.
    const body: unknown = json ? await res.json().catch(() => null) : null
    const envelope = record(body) && typeof body.message === 'string' &&
      record(body.details) && Object.keys(body.details).length === 0
    const code = record(body) && (options.method !== 'PATCH' || envelope) &&
      typeof body.error === 'string' && errorCodes.has(body.error)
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

const nonempty = (x: unknown): x is string => typeof x === 'string' && !!x.trim()
const uuid = (x: unknown): x is string => typeof x === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)
const instant = (x: unknown): x is string => typeof x === 'string' &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(x) && Number.isFinite(Date.parse(x))

function actorRef(x: unknown, status: number): McpActorRef {
  if (!record(x) || !uuid(x.id) || !nonempty(x.name)) return invalid(status)
  return { id: x.id, name: x.name }
}

function catalogActor(x: unknown): McpCatalogActor {
  if (!record(x) || (x.kind !== 'human' && x.kind !== 'agent')) return invalid(200)
  return { ...actorRef(x, 200), kind: x.kind }
}

function capabilities(xs: unknown, kind: McpCapability['kind']): McpCapability[] {
  if (!Array.isArray(xs)) return invalid(200)
  return xs.map((x: unknown) => {
    if (!record(x) || x.kind !== kind || !nonempty(x.key) || !nonempty(x.name) ||
        typeof x.description !== 'string' || !strings(x.aliases)) return invalid(200)
    return { key: x.key, kind, name: x.name, description: x.description, aliases: x.aliases }
  })
}

function credential(x: unknown, status: number): McpCredential {
  if (!record(x) || !uuid(x.id) || !strings(x.capability_keys) || !instant(x.issued_at) ||
      !strings(x.retired_capability_keys) || !strings(x.unknown_capability_keys) ||
      !(x.write_block === null || x.write_block === 'restricted' || x.write_block === 'unknown_key' || x.write_block === 'duplicate_key') ||
      !nonempty(x.baseline) || !nonempty(x.grant_revision) || !/^[1-9]\d{0,18}$/.test(x.grant_revision) ||
      !(x.revoked_at === null || instant(x.revoked_at)) || (x.status === 'revoked') !== (x.revoked_at !== null) ||
      !(x.status === 'active' || x.status === 'revoked' || x.status === 'actor_unavailable')) return invalid(status)
  return {
    id: x.id, actor: actorRef(x.actor, status), status: x.status, issued_at: x.issued_at, revoked_at: x.revoked_at,
    capability_keys: x.capability_keys, retired_capability_keys: x.retired_capability_keys,
    unknown_capability_keys: x.unknown_capability_keys, write_block: x.write_block,
    baseline: x.baseline, grant_revision: x.grant_revision,
  }
}

function credentialPath(id: string) {
  if (!uuid(id)) throw new TypeError('Invalid credential id')
  return '/' + encodeURIComponent(id)
}

export const mcpTokens = {
  async catalog(signal?: AbortSignal): Promise<McpTokenCatalog> {
    const data = await request('/catalog', 200, { signal })
    if (!record(data) || !Array.isArray(data.actors) || !Array.isArray(data.cells) ||
        !nonempty(data.catalog_version) || !nonempty(data.mapping_version) ||
        typeof data.completion_enabled !== 'boolean' || Object.keys(data).some(key =>
          !['actors', 'cells', 'catalog_version', 'mapping_version', 'completion_enabled',
            'tools', 'prompts', 'resources', 'resource_templates', 'permissions'].includes(key))) return invalid(200)
    return {
      catalog_version: data.catalog_version, mapping_version: data.mapping_version,
      completion_enabled: data.completion_enabled,
      cells: data.cells.map((x: unknown) => {
        if (!record(x) || !nonempty(x.resource) || !nonempty(x.operation) || !strings(x.capability_keys)) return invalid(200)
        return { resource: x.resource, operation: x.operation, capability_keys: x.capability_keys }
      }),
      actors: data.actors.map(catalogActor),
      tools: capabilities(data.tools, 'tool'),
      prompts: capabilities(data.prompts, 'prompt'),
      resources: capabilities(data.resources, 'resource'),
      resource_templates: capabilities(data.resource_templates, 'resource_template'),
      permissions: capabilities(data.permissions, 'permission'),
    }
  },
  async list(signal?: AbortSignal): Promise<McpTokenList> {
    const data = await request('', 200, { signal })
    if (!record(data) || !Array.isArray(data.tokens) || !nonempty(data.catalog_version) ||
        typeof data.complete !== 'boolean') return invalid(200)
    const tokens = data.tokens.map(x => credential(x, 200))
    if (new Set(tokens.map(x => x.id)).size !== tokens.length) return invalid(200)
    return { tokens, complete: data.complete, catalog_version: data.catalog_version }
  },
  async issue({ actor_id, capability_keys, catalog_version }: McpTokenInput, signal?: AbortSignal): Promise<IssuedMcpToken> {
    const data = await request('', 201, { method: 'POST', body: { actor_id, capability_keys, catalog_version }, signal })
    if (!record(data) || !nonempty(data.token)) return invalid(201)
    return { credential: credential(data.credential, 201), token: data.token }
  },
  async replaceCapabilities(id: string, change: McpTokenChange, signal?: AbortSignal): Promise<McpCredential> {
    const { actor_id, intent, capability_keys, grant_revision, baseline, catalog_version } = change
    const data = await request(credentialPath(id), 200, { method: 'PATCH', signal,
      body: { actor_id, intent, capability_keys, grant_revision, baseline, catalog_version } })
    if (!record(data)) return invalid(200)
    const updated = credential(data.credential, 200)
    if (updated.id !== id) return invalid(200)
    return updated
  },
  async revoke(id: string, signal?: AbortSignal): Promise<void> {
    await request(credentialPath(id), 204, { method: 'DELETE', signal })
  },
}
