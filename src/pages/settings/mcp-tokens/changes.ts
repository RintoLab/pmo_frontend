import { ApiError } from '@/api/errors'
import { mcpTokens, type McpCredential } from '@/api/mcpTokens'
import { complete, sameKeys } from './permissions'
import { actorFor, denied, editBlock, readSnapshot, sameDirectory, sameSubject, sameToken, timeout, unchanged, type Snapshot } from './snapshot'

export interface Change {
  token: McpCredential
  target: readonly string[]
}

export function completion(data: Snapshot, token: McpCredential) {
  const blocked = editBlock(data, token)
  if (blocked) return { token, reason: blocked }
  if (actorFor(data, token.actor.id)?.kind !== 'agent') return { token, reason: 'personal' as const }
  if (!data.catalog.completion_enabled) return { token, reason: 'disabled' as const }
  const target = complete(token.capability_keys, data.cells)
  if (sameKeys(target, token.capability_keys)) return { token, reason: 'noChange' as const }
  return { token, target, reason: null }
}

export function preview(data: Snapshot, only?: McpCredential) {
  const items = (only ? [only] : data.list.tokens).map(t => completion(data, t))
  return {
    changes: items.flatMap(x => x.reason === null ? [{ token: x.token, target: x.target }] : []),
    skipped: items.filter(x => x.reason !== null),
  }
}

export function rejection(error: unknown) {
  if (!(error instanceof ApiError)) return null
  const { status, code } = error
  if (status === 409) {
    if (code === 'grant_target_unavailable' || code === 'grant_conflict' || code === 'grant_blocked')
      return { reason: code, local: true }
    if (code === 'catalog_changed' || code === 'completion_disabled')
      return { reason: code, local: false }
  }
  if (status === 422) {
    if (code === 'invalid_completion') return { reason: code, local: true }
    if (['invalid_capability_keys', 'invalid_mcp_token_update_request', 'invalid_mcp_token_request', 'ineligible_actor'].includes(code))
      return { reason: 'invalid', local: false }
  }
  return null
}

export type Outcome = { state: 'verified' | 'unknown' | 'pending' } | { state: 'rejected'; reason: string }
export interface Review {
  data: Snapshot
  mode: 'replace' | 'single' | 'batch'
  changes: Change[]
  skipped: ReturnType<typeof preview>['skipped']
}

function verified(data: Snapshot, fresh: Snapshot, change: Change, receipt: McpCredential) {
  const { token, target } = change
  const row = fresh.byId.get(token.id)
  return row && sameDirectory(data, fresh) && sameSubject(data, fresh, token.actor.id) &&
    !editBlock(fresh, row) && sameToken(row, receipt) && row.actor.id === token.actor.id &&
    row.issued_at === token.issued_at && row.baseline !== token.baseline &&
    row.grant_revision === String(BigInt(token.grant_revision) + 1n) &&
    sameKeys(row.capability_keys, target) && sameKeys(row.retired_capability_keys, token.retired_capability_keys)
}

const requests = { read: readSnapshot, patch: mcpTokens.replaceCapabilities }

// Only the confirmed, immutable queue may be sent. A read failure after PATCH
// is never a local refusal, even if the GET happens to return a known code.
export async function execute(review: Review, signal: AbortSignal, stopped: () => boolean,
  report: (id: string, result: Outcome) => void, api = requests) {
  const { data, mode, changes } = review
  if (!changes.length) return
  const completionMode = mode !== 'replace'
  const before = await api.read(signal)
  if (!unchanged(data, before, mode === 'batch' ? undefined : changes[0].token) ||
      (completionMode && !before.catalog.completion_enabled)) throw new Error('Review expired')
  for (const change of changes) {
    if (signal.aborted || stopped()) return
    const { token, target } = change
    const id = token.id
    report(id, { state: 'pending' })
    let receipt: McpCredential
    try {
      receipt = await api.patch(id, {
        actor_id: token.actor.id, intent: completionMode ? 'complete' : 'replace',
        capability_keys: target, catalog_version: data.catalog.catalog_version,
        grant_revision: token.grant_revision, baseline: token.baseline,
      }, timeout(signal))
    } catch (error) {
      if (denied(error)) throw error
      const refused = rejection(error)
      if (!refused) return report(id, { state: 'unknown' })
      report(id, { state: 'rejected', reason: refused.reason })
      if (!refused.local) return
      continue
    }
    if (signal.aborted) return
    try {
      const fresh = await api.read(signal)
      if (!verified(data, fresh, change, receipt)) return report(id, { state: 'unknown' })
      report(id, { state: 'verified' })
    } catch (error) {
      if (denied(error)) throw error
      return report(id, { state: 'unknown' })
    }
  }
}
