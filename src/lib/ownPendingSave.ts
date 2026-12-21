import type { ScopedContentUpdate, ScopedContentUpdateResult, WorkingCopiesProjection } from '@/types/documentPolicy'
import { isNativePendingChange, isPendingReceipt, nativeActionPermissions, pendingUuid, record } from './pendingResolutions'
import type { NativePendingChange, PendingResolutionReceipt } from '@/types/pendingResolutions'

export type OwnPendingSaveBaseline = { read: WorkingCopiesProjection; actorId: string }

export function ownPendingSaveAttempt(documentId: string, input: ScopedContentUpdate, baseline?: OwnPendingSaveBaseline) {
  if (input.scope !== 'native' || input.intent !== 'proposal_only' || !input.resolve_pending_ids?.length || !baseline) return null
  const { read, actorId } = baseline
  const permissions = nativeActionPermissions(read)
  if (!permissions?.save_own_pending_with_receipt || read.publish_mode !== 'manual' || read.document_id !== documentId ||
      read.current_revision_id !== input.base_revision_id || read.scope_binding_id !== input.scope_binding_id || !pendingUuid(actorId)) return null
  const [copy] = read.working_copies
  if (read.working_copies.length !== 1 || copy.actor_id !== actorId || !copy.persisted || copy.id !== input.working_copy_id ||
      !pendingUuid(copy.id) || copy.version !== input.working_copy_version || copy.version < 1 || !Number.isSafeInteger(copy.version) ||
      copy.base_revision_id !== read.current_revision_id) return null
  const ids = input.resolve_pending_ids
  if (new Set(ids).size !== ids.length || new Set(copy.pending.map(item => item.id)).size !== copy.pending.length) return null
  const sources = new Map<string, NativePendingChange>()
  for (const id of ids) {
    const item = copy.pending.find(p => p.id === id)
    if (!isNativePendingChange(item) || item.actor_id !== actorId) return null
    sources.set(id, item)
  }
  return { documentId, head: read.current_revision_id, binding: read.scope_binding_id, actorId, copyId: copy.id,
    copyVersion: copy.version, sources, remaining: new Set(copy.pending.filter(p => !sources.has(p.id)).map(p => p.id)) }
}

type Attempt = NonNullable<ReturnType<typeof ownPendingSaveAttempt>>

/** Validate this response against the exact IDs sent, not against a newer editor read. */
export function isOwnPendingSaveResult(value: unknown, attempt: Attempt): value is Extract<ScopedContentUpdateResult, { outcome: 'working_copy_saved' }> & { pending_resolutions: PendingResolutionReceipt[] } {
  if (!record(value) || value.outcome !== 'working_copy_saved' || value.current_revision_id !== attempt.head || !record(value.working_copy) ||
      !Array.isArray(value.pending_resolutions) || value.pending_resolutions.length !== attempt.sources.size) return false
  const copy = value.working_copy
  if (copy.actor_id !== attempt.actorId || copy.base_revision_id !== attempt.head || typeof copy.title !== 'string' ||
      !Array.isArray(copy.blocks) || !copy.blocks.every(block => record(block) && pendingUuid(block.block_id) &&
        typeof block.content === 'string' && (block.role === 'title' || block.role === 'body')) ||
      new Set(copy.blocks.map(block => block.block_id)).size !== copy.blocks.length || !Array.isArray(copy.pending) ||
      copy.pending.length !== attempt.remaining.size || new Set(copy.pending.map(p => p?.id)).size !== attempt.remaining.size ||
      !copy.pending.every(p => isNativePendingChange(p) && p.actor_id === attempt.actorId && attempt.remaining.has(p.id)) ||
      !(copy.id === null ? copy.version === 0 && copy.persisted === false && copy.pending.length === 0
        : copy.id === attempt.copyId && copy.version === attempt.copyVersion + 1 && copy.persisted === true)) return false
  const seen = new Set<string>()
  for (const receipt of value.pending_resolutions) {
    if (!isPendingReceipt(receipt) || receipt.outcome !== 'saved_by_author' || receipt.document_id !== attempt.documentId ||
        receipt.scope_binding_id !== attempt.binding || receipt.before_revision_id !== attempt.head ||
        receipt.resolved_by_actor_id !== attempt.actorId || receipt.carrier.working_copy_id !== attempt.copyId ||
        receipt.carrier.working_copy_version !== attempt.copyVersion || seen.has(receipt.pending_id)) return false
    const source = attempt.sources.get(receipt.pending_id)
    if (!source || receipt.source.actor_id !== source.actor_id || receipt.source.base_revision_id !== source.base_revision_id ||
        receipt.source.source_copy_id !== source.source_copy_id || receipt.source.source_copy_version !== source.source_copy_version ||
        (copy.id === null ? receipt.result_working_copy !== null : receipt.result_working_copy?.id !== copy.id ||
          receipt.result_working_copy?.version !== copy.version)) return false
    seen.add(receipt.pending_id)
  }
  return true
}
