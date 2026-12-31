import type { McpCredential, McpTokenCatalog, McpTokenList } from '@/api/mcpTokens'
import { mcpTokens } from '@/api/mcpTokens'
import { ApiError } from '@/api/errors'
import { approved, cellId, isAction, mappingVersion, protocolName, retired, sameKeys, type Cell } from './permissions'

export interface Snapshot {
  catalog: McpTokenCatalog
  list: McpTokenList
  cells: Cell[]
  directory: Set<string>
  byId: Map<string, McpCredential>
}

export function validateCatalog(catalog: McpTokenCatalog): Pick<Snapshot, 'cells' | 'directory'> | null {
  if (catalog.mapping_version !== mappingVersion) return null
  const directory = new Set<string>()
  const identities = new Set<string>()
  const expected = new Map<string, string>()
  for (const cell of approved) {
    for (const key of cell.capability_keys) {
      expected.set(key.split(':', 1)[0] + ':' + protocolName(key), key)
    }
  }
  for (const item of [...catalog.tools, ...catalog.prompts, ...catalog.resources, ...catalog.resource_templates, ...catalog.permissions]) {
    const { kind, key, name } = item
    if (!key.startsWith(kind + ':') || !key.slice(kind.length + 1).trim() || directory.has(key) ||
        retired.some(k => k === key) || (isAction(key) && name !== protocolName(key)) ||
        (kind === 'permission' && (!isAction(key) || item.aliases.length !== 0))) return null
    for (const n of [name, ...item.aliases]) {
      const identity = kind + ':' + n
      if (!n.trim() || identities.has(identity) || (expected.has(identity) && expected.get(identity) !== key) ||
          retired.some(k => k === identity)) return null
      identities.add(identity)
    }
    directory.add(key)
  }
  const cells: Cell[] = []
  for (const cell of approved) {
    const keys = cell.capability_keys.filter(key => directory.has(key))
    if (!keys.length) continue
    const found = catalog.cells.find(c => c.resource === cell.resource && c.operation === cell.operation)
    if (!found || !sameKeys(keys, found.capability_keys)) return null
    cells.push({ ...cell, capability_keys: keys })
  }
  if (catalog.cells.length !== cells.length) return null
  return { cells, directory }
}

export function snapshot(catalog: McpTokenCatalog, list: McpTokenList): Snapshot | null {
  if (typeof catalog.catalog_version !== 'string' || !catalog.catalog_version.trim() ||
    catalog.catalog_version !== list.catalog_version || !list.complete) return null
  const byId = new Map(list.tokens.map(t => [t.id, t]))
  const validated = validateCatalog(catalog)
  if (!validated || byId.size !== list.tokens.length) return null
  return { catalog, list, byId, ...validated }
}

export function actorFor(data: Snapshot, id: string) {
  const matches = data.catalog.actors.filter(a => a.id === id)
  return matches.length === 1 ? matches[0] : undefined
}

export function editBlock(data: Snapshot, token: McpCredential) {
  if (token.status !== 'active') return token.status
  if (token.write_block) return token.write_block
  if (actorFor(data, token.actor.id)?.name !== token.actor.name) return 'identity'
  const { capability_keys: keys, retired_capability_keys: history, unknown_capability_keys: unknown } = token
  if (unknown.length || keys.some(k => !data.directory.has(k)) ||
      history.some(k => !retired.some(r => r === k))) return 'unknown_key'
  if (new Set(keys).size !== keys.length || new Set(history).size !== history.length) return 'duplicate_key'
  return null
}

export function sameToken(a: McpCredential, b: McpCredential) {
  return a.id === b.id && a.actor.id === b.actor.id && a.actor.name === b.actor.name &&
    a.status === b.status && a.issued_at === b.issued_at && a.revoked_at === b.revoked_at &&
    a.write_block === b.write_block && a.grant_revision === b.grant_revision && a.baseline === b.baseline &&
    sameKeys(a.capability_keys, b.capability_keys) && sameKeys(a.retired_capability_keys, b.retired_capability_keys) &&
    sameKeys(a.unknown_capability_keys, b.unknown_capability_keys)
}

export function sameDirectory(a: Snapshot, b: Snapshot) {
  return a.catalog.catalog_version === b.catalog.catalog_version &&
    a.catalog.completion_enabled === b.catalog.completion_enabled &&
    sameKeys([...a.directory], [...b.directory]) && sameKeys(a.cells.map(cellId), b.cells.map(cellId))
}

export function sameSubject(a: Snapshot, b: Snapshot, id: string) {
  const left = actorFor(a, id)
  const right = actorFor(b, id)
  return left?.kind === right?.kind && left?.name === right?.name
}

export function unchanged(a: Snapshot, b: Snapshot, token?: McpCredential) {
  if (!sameDirectory(a, b) || (!token && a.byId.size !== b.byId.size)) return false
  return (token ? [token] : a.list.tokens).every(original => {
    const live = b.byId.get(original.id)
    return live && sameToken(original, live) && sameSubject(a, b, original.actor.id)
  })
}

export function denied(error: unknown) {
  return error instanceof ApiError && (error.status === 401 || error.status === 403)
}

export const timeout = (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(30_000)])

// Keep the public list available for emergency revocation on a catalog-only failure.
// Never combine a previous successful read with a newer half of a failed one.
export async function readData(signal: AbortSignal) {
  const bounded = timeout(signal)
  const [catalog, list] = await Promise.all([
    mcpTokens.catalog(bounded).catch(error => {
      if (denied(error)) throw error
      return null
    }),
    // Only an authorization failure may short-circuit the pair. A failed list
    // must not hide a later catalog denial (and vice versa).
    mcpTokens.list(bounded).catch((error: unknown) => {
      if (denied(error)) throw error
      return { error }
    }),
  ])
  if ('error' in list) throw list.error
  return { list, data: catalog && snapshot(catalog, list) }
}

export async function readSnapshot(signal: AbortSignal) {
  const { data } = await readData(signal)
  if (!data) throw new Error('Invalid management snapshot')
  return data
}
