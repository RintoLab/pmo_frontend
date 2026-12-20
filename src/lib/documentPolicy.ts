import { ApiError } from '@/api/errors'
import { getActiveLocale, translate } from '@/i18n'
import type {
  ContentContext, DocumentProjection, HeadPrecondition, PublicationConfirmationEntry,
  PublicationEntry, PublicationPreview, PublishLockInput, RequirementHead, ScopePrecondition, UnpublishedChanges,
} from '@/types/documentPolicy'

export function invalidDocumentResponse() {
  return new ApiError({ status: 200, code: 'invalid_response', message: translate(getActiveLocale(), 'error.network.invalidJson') })
}

export function isContentContext(value: unknown): value is ContentContext {
  return isRecord(value) && scopePrecondition(value) !== null &&
    typeof value.document_id === 'string' && typeof value.current_revision_id === 'string' &&
    (value.publish_mode === 'direct' || value.publish_mode === 'manual' || value.publish_mode === 'read_only') &&
    (value.scope !== 'requirement' || value.status === 'draft' || value.status === 'formal' || value.status === 'applied')
}

export function scopePrecondition(source: {
  scope?: unknown; scope_binding_id?: unknown; requirement_id?: unknown
}): ScopePrecondition | null {
  const binding = source.scope_binding_id
  if (binding !== null && (typeof binding !== 'string' || !binding)) return null
  if (source.scope === 'native') return { scope: 'native', scope_binding_id: binding }
  if (source.scope === 'requirement' && typeof source.requirement_id === 'string' && source.requirement_id) {
    return { scope: 'requirement', scope_binding_id: binding, expected_requirement_id: source.requirement_id }
  }
  return null
}

export function headPrecondition(source: ContentContext): HeadPrecondition | null {
  const scope = scopePrecondition(source)
  return scope && source.current_revision_id ? { ...scope, base_revision_id: source.current_revision_id } : null
}

export function requirementPrecondition(doc: {
  scope?: unknown; scope_binding_id?: unknown; requirement_id?: unknown; latest_revision: { id: string }
}): RequirementHead | null {
  const scope = scopePrecondition(doc)
  return scope?.scope === 'requirement' && doc.latest_revision.id
    ? { ...scope, base_revision_id: doc.latest_revision.id } : null
}

export function publishLockInput(doc: DocumentProjection, locked: boolean): PublishLockInput | null {
  const scope = scopePrecondition(doc)
  if (doc.scope !== 'native' || scope?.scope !== 'native' || doc.archived_at ||
      doc.publish_mode === 'read_only' || typeof doc.locked !== 'boolean' || !doc.latest_revision.id) return null
  return { ...scope, base_revision_id: doc.latest_revision.id, expected_locked: doc.locked, locked }
}

export function publicationEntry(context: ContentContext, proposalIds: readonly string[], annotationIds: readonly string[] = []): PublicationEntry | null {
  const head = headPrecondition(context)
  if (!head || context.publish_mode !== 'manual' || !proposalIds.length ||
      new Set(proposalIds).size !== proposalIds.length || !proposalIds.every(Boolean) ||
      new Set(annotationIds).size !== annotationIds.length || !annotationIds.every(Boolean)) return null
  return { ...head, expected_mode: 'manual', proposal_ids: [...proposalIds], confirm_annotation_ids: [...annotationIds] }
}

function entryIdentity(entry: PublicationEntry) {
  return JSON.stringify([
    entry.scope, entry.scope_binding_id, entry.scope === 'requirement' ? entry.expected_requirement_id : null,
    entry.base_revision_id, entry.expected_mode, [...entry.proposal_ids].sort(), [...(entry.confirm_annotation_ids ?? [])].sort(),
  ])
}

/** Bind a preview to what was requested; call the server to recheck other authors' changes. */
export function confirmPublication(
  original: PublicationEntry,
  current: PublicationEntry,
  preview: PublicationPreview,
): ({ preview_match: string } & PublicationConfirmationEntry) | null {
  if (entryIdentity(original) !== entryIdentity(current) || !preview.preview_match || preview.previews.length !== 1) return null
  const selected = preview.previews[0].expected_selection
  if (!Array.isArray(selected) || selected.length !== original.proposal_ids.length ||
      new Set(selected.map(s => s.proposal_id)).size !== selected.length ||
      selected.some(s => !original.proposal_ids.includes(s.proposal_id))) return null
  return { ...original, preview_match: preview.preview_match, expected_selection: selected }
}

export function documentWriteFailure(error: unknown): 'refresh' | 'unknown' | 'rejected' {
  if (!(error instanceof ApiError) || error.status === 0 || error.status >= 500 || (error.code === 'invalid_response' || error.code === 'invalid_json')) return 'unknown'
  if (error.status === 409 || error.status === 401 || error.status === 403 || error.status === 404 || error.code === 'intent_required') return 'refresh'
  return 'rejected'
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

export function unpublishedChanges(error: unknown): UnpublishedChanges | null {
  if (!(error instanceof ApiError) || error.status !== 409 || error.code !== 'unpublished_changes') return null
  const detail = error.details
  if (!isRecord(detail) || typeof detail.current_revision_id !== 'string' || !isCount(detail.proposal_count) ||
      !isCount(detail.pending_count) || !Array.isArray(detail.blockers)) return null
  const blockers: UnpublishedChanges['blockers'] = []
  for (const item of detail.blockers) {
    if (!isRecord(item) || typeof item.actor_id !== 'string' || typeof item.working_copy_id !== 'string' ||
        !isCount(item.working_copy_version) || item.working_copy_version === 0 ||
        !isCount(item.proposal_count) || !isCount(item.pending_count)) return null
    blockers.push({ actor_id: item.actor_id, working_copy_id: item.working_copy_id, working_copy_version: item.working_copy_version,
      proposal_count: item.proposal_count, pending_count: item.pending_count })
  }
  return { current_revision_id: detail.current_revision_id, proposal_count: detail.proposal_count, pending_count: detail.pending_count, blockers }
}
