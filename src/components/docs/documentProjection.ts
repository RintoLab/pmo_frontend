import { isContentContext, scopePrecondition } from '@/lib/documentPolicy'
import type { ContentContext, DocumentProjection, WorkingCopiesProjection } from '@/types/documentPolicy'
import type { Document } from '@/types/docs'

// Legacy reader and demo rows remain displayable, but are never evidence for a scoped write.
export function projectionOf(doc: Document | DocumentProjection | null): DocumentProjection | null {
  if (!doc || !scopePrecondition(doc) || !doc.latest_revision?.id || !('publish_mode' in doc)) return null
  if (doc.publish_mode !== 'direct' && doc.publish_mode !== 'manual' && doc.publish_mode !== 'read_only') return null
  if (doc.archived_at !== null && typeof doc.archived_at !== 'string') return null
  if (doc.scope === 'native') {
    if (typeof doc.locked !== 'boolean' || !(doc.category_id === null || typeof doc.category_id === 'string')) return null
    if (!doc.archived_at && doc.publish_mode !== 'read_only' && doc.locked !== (doc.publish_mode === 'manual')) return null
  } else if (doc.status !== 'draft' && doc.status !== 'formal' && doc.status !== 'applied') return null
  else if (doc.publish_mode !== 'read_only' && (doc.status === 'applied' || (doc.status === 'draft') !== (doc.publish_mode === 'direct'))) return null
  return doc
}

export function matchesDocument(doc: DocumentProjection, row: unknown): row is ContentContext {
  return isContentContext(row) && row.document_id === doc.id && row.scope === doc.scope &&
    row.scope_binding_id === doc.scope_binding_id && row.current_revision_id === doc.latest_revision.id &&
    row.publish_mode === doc.publish_mode && (doc.scope === 'native' ||
      (row.scope === 'requirement' && row.requirement_id === doc.requirement_id && row.status === doc.status))
}

export function contentFormat(source: object) {
  if (!('content_format' in source)) return null
  const format = source.content_format
  return format === 'legacy' || format === 'blocks_v2' ? format : null
}

export function editingSession(doc: DocumentProjection, read: WorkingCopiesProjection, actorId: string) {
  const format = 'content_format' in read ? contentFormat(read) : contentFormat(doc)
  const [copy] = read.working_copies
  if (!matchesDocument(doc, read) || doc.archived_at || doc.publish_mode === 'read_only' ||
      !format || (doc.scope === 'native' && format !== 'blocks_v2') ||
      ('content_format' in doc && format !== contentFormat(doc)) ||
      read.working_copies.length !== 1 || !copy || !actorId || copy.actor_id !== actorId ||
      copy.base_revision_id !== read.current_revision_id || typeof copy.title !== 'string' ||
      !copy.blocks.every(block => block.block_id && typeof block.content === 'string') ||
      new Set(copy.blocks.map(block => block.block_id)).size !== copy.blocks.length ||
      copy.pending.some(p => !p.id) || new Set(copy.pending.map(p => p.id)).size !== copy.pending.length) return null
  // Legacy WorkingCopies.view has id/version but no persisted flag. Only the
  // explicit requirement/legacy projection permits the original null/0 view.
  if (read.publish_mode === 'direct' && (copy.id !== null || copy.pending.length > 0 ||
      (copy.persisted !== false && !(format === 'legacy' && copy.persisted === undefined && copy.version === 0)))) return null
  if (read.publish_mode === 'manual' && (!Number.isSafeInteger(copy.version) || copy.version === null || copy.version < 0 ||
      (format === 'blocks_v2' && (copy.version === 0 ? copy.id !== null || copy.persisted !== false : !copy.id || !copy.persisted)))) return null
  return { read, format, copy } as const
}

export function nativeStatusKey(doc: DocumentProjection & { scope: 'native' }) {
  if (doc.archived_at || doc.publish_mode === 'read_only') return doc.locked ? 'pub.lockedReadOnly' : 'pub.unlockedReadOnly'
  return doc.locked ? 'pub.locked' : 'pub.unlocked'
}

export function proposalCounts(meta: { proposal_count: number; pending_count: number }) {
  if (!meta || ![meta.proposal_count, meta.pending_count].every(x => Number.isSafeInteger(x) && x >= 0)) return null
  return { proposals: meta.proposal_count, pending: meta.pending_count }
}
