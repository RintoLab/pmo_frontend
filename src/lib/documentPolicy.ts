import { ApiError } from '@/api/errors'
import { getActiveLocale, translate } from '@/i18n'
import { pendingBinding, pendingBlockers, pendingUuid } from '@/lib/pendingResolutions'
import type {
  BatchPublicationConfirmationEntry, BatchPublicationEntry, ContentContext, DocumentProjection,
  ExpectedSelection, HeadPrecondition, PublicationConfirmationEntry,
  PublicationEntry, PublicationPreview, PublishLockInput, RequirementHead, RequirementMetadataPrecondition, ScopePrecondition, UnpublishedChanges,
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

/** Bind classification to the actual requirement projection, not a mode guessed from status. */
export function requirementMetadataPrecondition(doc: Parameters<typeof requirementPrecondition>[0] & {
  archived_at: string | null
  status?: unknown
  publish_mode?: unknown
}): RequirementMetadataPrecondition | null {
  const head = requirementPrecondition(doc)
  if (!head || doc.archived_at !== null) return null
  if (doc.status === 'draft' && doc.publish_mode === 'direct') {
    return { ...head, expected_status: 'draft', expected_mode: 'direct' }
  }
  if (doc.status === 'formal' && doc.publish_mode === 'manual') {
    return { ...head, expected_status: 'formal', expected_mode: 'manual' }
  }
  return null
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
  if (entryIdentity(original) !== entryIdentity(current) || !validPreview(preview, 1)) return null
  const selected = matchingSelection(original, preview.previews[0]?.expected_selection)
  return selected ? { ...original, preview_match: preview.preview_match, expected_selection: selected } : null
}

function validPreview(preview: PublicationPreview, size: number) {
  return typeof preview?.preview_match === 'string' && !!preview.preview_match &&
    Array.isArray(preview.previews) && preview.previews.length === size
}

function matchingSelection(entry: PublicationEntry, value: unknown): ExpectedSelection[] | null {
  if (!Array.isArray(value) || !entry.proposal_ids.length || value.length !== entry.proposal_ids.length ||
      !value.every(item => isRecord(item) && typeof item.proposal_id === 'string' && entry.proposal_ids.includes(item.proposal_id) &&
        typeof item.actor_id === 'string' && !!item.actor_id && typeof item.working_copy_id === 'string' && !!item.working_copy_id &&
        isCount(item.working_copy_version) && item.working_copy_version > 0 && isRecord(item.diff) &&
        typeof item.diff.operation === 'string' && 'anchor' in item.diff && 'before' in item.diff && 'after' in item.diff) ||
      new Set(value.map(item => item.proposal_id)).size !== value.length) return null
  return value
}

/** One confirmation for the exact reviewed batch; never loop single-document publishes. */
export function confirmPublicationBatch(
  original: readonly BatchPublicationEntry[],
  current: readonly BatchPublicationEntry[],
  preview: PublicationPreview,
): { preview_match: string; commits: BatchPublicationConfirmationEntry[] } | null {
  if (!original.length || original.length !== current.length || !validPreview(preview, original.length) ||
      new Set(original.map(entry => entry.document_id)).size !== original.length) return null
  const commits: BatchPublicationConfirmationEntry[] = []
  for (const [i, entry] of original.entries()) {
    const live = current[i]
    const item = preview.previews[i]
    if (!entry.document_id || entry.document_id !== live.document_id || entryIdentity(entry) !== entryIdentity(live) ||
        item?.document_id !== entry.document_id || item.current_revision_id !== entry.base_revision_id) return null
    const expected_selection = matchingSelection(entry, item.expected_selection)
    if (!expected_selection) return null
    commits.push({ ...entry, expected_selection })
  }
  return { preview_match: preview.preview_match, commits }
}

export function documentWriteFailure(error: unknown): 'refresh' | 'unknown' | 'rejected' {
  if (!(error instanceof ApiError) || error.status === 0 || error.status >= 500 || (error.code === 'invalid_response' || error.code === 'invalid_json')) return 'unknown'
  if (error.status === 409 || error.status === 401 || error.status === 403 || error.status === 404 || error.code === 'intent_required') return 'refresh'
  return 'rejected'
}

export function restrictedDocumentAccess(error: unknown) {
  return error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404)
}

export function pendingRequestFailure(error: unknown, phase: 'read' | 'write'): 'clear_access' | 'unknown' | 'refresh' | 'rejected' {
  if (restrictedDocumentAccess(error)) return 'clear_access'
  const failure = documentWriteFailure(error)
  return failure === 'unknown' && phase === 'read' ? 'rejected' : failure
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

export function isUnpublishedChanges(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 409 && error.code === 'unpublished_changes'
}

export function unpublishedChanges(error: unknown, expected?: PublishLockInput): UnpublishedChanges | null {
  if (!isUnpublishedChanges(error)) return null
  const detail = error.details
  if (!isRecord(detail) || detail.scope !== 'native' || detail.publish_mode !== 'manual' || detail.locked !== true ||
      !pendingUuid(detail.current_revision_id) || !pendingBinding(detail.scope_binding_id) ||
      (expected && (expected.locked || !expected.expected_locked || detail.current_revision_id !== expected.base_revision_id ||
        detail.scope_binding_id !== expected.scope_binding_id))) return null
  const counts = pendingBlockers(detail)
  if (!counts || !counts.blockers.length) return null
  return { scope: 'native', scope_binding_id: detail.scope_binding_id, current_revision_id: detail.current_revision_id,
    publish_mode: 'manual', locked: true, ...counts }
}
