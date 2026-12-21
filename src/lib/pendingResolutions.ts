import type { ContentContext, PublishedContentProjection, WorkingCopiesProjection } from '@/types/documentPolicy'
import type {
  DocumentActionPermissions, NativePendingChange, PendingBlocker, PendingCounts, PendingImpact, PendingMergeEdit,
  PendingResolutionCarrier, PendingResolutionConfirmation, PendingResolutionDecision, PendingResolutionHistoryPage,
  PendingResolutionHistoryQuery, PendingResolutionHistoryRecord, PendingResolutionInput, PendingResolutionPlan, PendingResolutionPreview,
  PendingResolutionReceipt, PendingResolutionSource, PendingResolutionTarget, PendingSourceIdentity,
} from '@/types/pendingResolutions'

export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
export function pendingUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)
}
export function pendingBinding(value: unknown): value is string | null {
  return value === null || pendingUuid(value)
}
function nonempty(value: unknown): value is string { return typeof value === 'string' && !!value.trim() }
function count(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 }
function version(value: unknown): value is number { return count(value) && value > 0 }
function textOrNull(value: unknown) { return value === null || typeof value === 'string' }

export function actionPermissionsOf(value: unknown): DocumentActionPermissions | null {
  if (!record(value) || typeof value.review_all_pending !== 'boolean' || typeof value.resolve_pending !== 'boolean' ||
      typeof value.unlock !== 'boolean' || typeof value.save_own_pending_with_receipt !== 'boolean' ||
      (value.read_resolution_history !== 'all' && value.read_resolution_history !== 'own' && value.read_resolution_history !== 'none')) return null
  return { review_all_pending: value.review_all_pending, resolve_pending: value.resolve_pending, unlock: value.unlock,
    save_own_pending_with_receipt: value.save_own_pending_with_receipt, read_resolution_history: value.read_resolution_history }
}

export function nativeActionPermissions(read: ContentContext | null | undefined) {
  if (read?.scope !== 'native' || read.content_format !== 'blocks_v2' || !pendingUuid(read.document_id) ||
      !pendingUuid(read.current_revision_id) || !pendingBinding(read.scope_binding_id) || typeof read.locked !== 'boolean' ||
      (read.publish_mode !== 'read_only' && read.publish_mode !== 'direct' && read.publish_mode !== 'manual') ||
      (read.publish_mode !== 'read_only' && read.locked !== (read.publish_mode === 'manual'))) return null
  return actionPermissionsOf(read.action_permissions)
}

function isSourceIdentity<T>(value: T): value is T & PendingSourceIdentity {
  return record(value) && pendingUuid(value.actor_id) && pendingUuid(value.base_revision_id) &&
    pendingUuid(value.source_copy_id) && version(value.source_copy_version)
}

function isSource(value: unknown): value is PendingResolutionSource {
  if (!record(value) || !isSourceIdentity(value) || !nonempty(value.reason) || !textOrNull(value.before) || !textOrNull(value.after)) return false
  if (value.operation === 'title') return value.block_id === null
  if (!pendingUuid(value.block_id)) return false
  switch (value.operation) {
    case 'update': case 'delete': return true
    case 'insert': return pendingBinding(value.after_block_id) && (!('before_after_block_id' in value) || pendingBinding(value.before_after_block_id))
    case 'move': return pendingBinding(value.before_after_block_id) && pendingBinding(value.after_block_id)
    default: return false
  }
}

export function isNativePendingChange(value: unknown): value is NativePendingChange {
  return record(value) && pendingUuid(value.id) && isSource(value)
}

function isCarrier<T>(value: T): value is T & PendingResolutionCarrier {
  return record(value) && pendingUuid(value.actor_id) && pendingUuid(value.working_copy_id) && version(value.working_copy_version)
}
function isCounts<T>(value: T): value is T & PendingCounts {
  return record(value) && count(value.proposal_count) && count(value.pending_count)
}
function sameCounts(left: PendingCounts, right: PendingCounts) {
  return left.proposal_count === right.proposal_count && left.pending_count === right.pending_count
}
function isImpact(value: unknown): value is PendingImpact {
  return record(value) && isCounts(value) && Array.isArray(value.blockers) && value.blockers.every(record)
}

export function pendingBlockers(value: unknown): (PendingCounts & { blockers: PendingBlocker[] }) | null {
  if (!record(value) || !isCounts(value) || !Array.isArray(value.blockers)) return null
  const blockers: PendingBlocker[] = []
  const seen = new Set<string>(), copies = new Set<string>(), actors = new Set<string>()
  for (const row of value.blockers) {
    if (!record(row) || !isCarrier(row) || !isCounts(row) || !Array.isArray(row.pending_ids) ||
        row.pending_count !== row.pending_ids.length || !row.pending_ids.every(pendingUuid) ||
        copies.has(row.working_copy_id) || actors.has(row.actor_id) || row.proposal_count + row.pending_count === 0) return null
    copies.add(row.working_copy_id)
    actors.add(row.actor_id)
    for (const id of row.pending_ids) {
      if (seen.has(id)) return null
      seen.add(id)
    }
    blockers.push({ actor_id: row.actor_id, working_copy_id: row.working_copy_id, working_copy_version: row.working_copy_version,
      proposal_count: row.proposal_count, pending_count: row.pending_count, pending_ids: row.pending_ids })
  }
  const total = blockers.reduce((acc, row) => ({ proposal_count: acc.proposal_count + row.proposal_count,
    pending_count: acc.pending_count + row.pending_count }), { proposal_count: 0, pending_count: 0 })
  return sameCounts(total, value) ? { ...total, blockers } : null
}

function sameSource(a: PendingSourceIdentity, b: PendingSourceIdentity) {
  return a.actor_id === b.actor_id && a.base_revision_id === b.base_revision_id && a.source_copy_id === b.source_copy_id &&
    a.source_copy_version === b.source_copy_version
}
function sourceFingerprint(item: PendingResolutionSource) {
  return JSON.stringify([item.actor_id, item.base_revision_id, item.source_copy_id, item.source_copy_version, item.operation,
    item.block_id, item.before, item.after, item.reason, 'after_block_id' in item && item.after_block_id,
    'before_after_block_id' in item ? item.before_after_block_id : null])
}

/** Pin the exact item read under the same head. A blocker URL is not itself a write precondition. */
export function pendingResolutionTarget(head: PublishedContentProjection, read: WorkingCopiesProjection,
  location: { working_copy_id: string; working_copy_version: number; pending_id: string }, operatorId: string): PendingResolutionTarget | null {
  const permissions = nativeActionPermissions(head)
  if (head.scope !== 'native' || !permissions?.resolve_pending || !permissions.review_all_pending || !pendingUuid(operatorId) ||
      head.revision_id !== head.current_revision_id || head.publish_mode !== 'manual' || !head.locked ||
      read.scope !== 'native' || read.content_format !== 'blocks_v2' || read.publish_mode !== 'manual' || read.locked !== true ||
      read.current_revision_id !== head.current_revision_id || read.document_id !== head.document_id ||
      read.scope_binding_id !== head.scope_binding_id || !pendingUuid(location.pending_id) ||
      !pendingUuid(location.working_copy_id) || !version(location.working_copy_version)) return null
  const copies = read.working_copies.filter(copy => copy.id === location.working_copy_id)
  const [copy] = copies
  if (copies.length !== 1 || !copy.persisted || copy.version !== location.working_copy_version || copy.base_revision_id !== read.current_revision_id) return null
  const matching = copy.pending.filter(item => item.id === location.pending_id)
  const [item] = matching
  if (matching.length !== 1 || !isNativePendingChange(item) || item.actor_id !== copy.actor_id) return null
  const ids = head.blocks.filter(block => block.role === 'body').map(block => block.block_id)
  if (!ids.every(pendingUuid) || new Set(ids).size !== ids.length) return null
  const titles = head.blocks.filter(block => block.role === 'title')
  const titleId = titles.length === 1 && pendingUuid(titles[0].block_id) && !ids.includes(titles[0].block_id) ? titles[0].block_id : null
  return { document_id: head.document_id, operator_id: operatorId, pending: { ...item }, title_block_id: titleId, body_block_ids: ids,
    preconditions: { scope: 'native', scope_binding_id: head.scope_binding_id, base_revision_id: head.current_revision_id,
      expected_mode: 'manual', working_copy_id: location.working_copy_id, working_copy_version: location.working_copy_version,
      expected_source_actor_id: item.actor_id } }
}

function mergeEdit(value: unknown): PendingMergeEdit | null {
  if (!record(value)) return null
  switch (value.operation) {
    case 'set_title': return typeof value.title === 'string' ? { operation: value.operation, title: value.title } : null
    case 'update_block': return typeof value.content === 'string' ? { operation: value.operation, content: value.content } : null
    case 'delete_block': return { operation: value.operation }
    case 'move_block': return pendingBinding(value.after_block_id) ? { operation: value.operation, after_block_id: value.after_block_id } : null
    case 'insert_block': return typeof value.content === 'string' && pendingBinding(value.after_block_id) && nonempty(value.client_ref)
      ? { operation: value.operation, content: value.content, after_block_id: value.after_block_id, client_ref: value.client_ref } : null
    default: return null
  }
}

function allowedEdit(target: PendingResolutionTarget, edit: PendingMergeEdit) {
  const p = target.pending
  const exists = p.block_id !== null && target.body_block_ids.includes(p.block_id)
  if ('after_block_id' in edit && edit.after_block_id !== null &&
      (!target.body_block_ids.includes(edit.after_block_id) || edit.after_block_id === p.block_id)) return false
  switch (p.operation) {
    case 'title': return edit.operation === 'set_title' && target.title_block_id !== null
    case 'insert': return edit.operation === 'insert_block' && !exists
    case 'delete': return edit.operation === 'delete_block' && exists
    case 'update': return edit.operation === (exists ? 'update_block' : 'insert_block')
    case 'move': return edit.operation === (exists ? 'move_block' : 'insert_block')
  }
}

export function pendingPreviewInput(target: PendingResolutionTarget, decision: PendingResolutionDecision): Extract<PendingResolutionInput, { action: 'preview' }> | null {
  const pre = target.preconditions
  if (decision.decision === 'discard') return 'resolution' in decision ? null : { ...pre, action: 'preview', decision: 'discard' }
  const edit = mergeEdit(decision.resolution)
  if (!edit || Object.keys(edit).length !== Object.keys(decision.resolution).length || !allowedEdit(target, edit)) return null
  return { ...pre, action: 'preview', decision: 'merge_publish', resolution: edit }
}

function isBody(value: unknown): value is { title: string; markdown: string } {
  return record(value) && typeof value.title === 'string' && typeof value.markdown === 'string'
}
function sameBody(a: { title: string; markdown: string }, b: { title: string; markdown: string }) {
  return a.title === b.title && a.markdown === b.markdown
}
function matchesContext(target: PendingResolutionTarget, document: unknown, pending: unknown, head: unknown, binding: unknown) {
  return document === target.document_id && pending === target.pending.id && head === target.preconditions.base_revision_id &&
    binding === target.preconditions.scope_binding_id
}
function matchesCarrier(target: PendingResolutionTarget, carrier: unknown) {
  return isCarrier(carrier) && carrier.actor_id === target.pending.actor_id &&
    carrier.working_copy_id === target.preconditions.working_copy_id && carrier.working_copy_version === target.preconditions.working_copy_version
}

function mergeTargetBlock(target: PendingResolutionTarget, operation: PendingMergeEdit['operation']) {
  // Title changes describe a field in the source, but publish to the stable title block of the head.
  return operation === 'set_title' ? target.title_block_id : target.pending.block_id
}

export function isPendingPreview(value: unknown, target: PendingResolutionTarget, input: PendingResolutionPlan['input']): value is PendingResolutionPreview {
  if (!record(value) || !matchesContext(target, value.document_id, value.pending_id, value.current_revision_id, value.scope_binding_id) ||
      value.locked !== true || value.decision !== input.decision || !isSource(value.source) ||
      sourceFingerprint(value.source) !== sourceFingerprint(target.pending) || !matchesCarrier(target, value.carrier) ||
      !record(value.operator) || value.operator.actor_id !== target.operator_id || !isBody(value.before) || !isBody(value.after) ||
      !isImpact(value.remaining) || !nonempty(value.preview_match) || !record(value.effect)) return false
  if (input.decision === 'discard') {
    return value.effect.operation === 'drop_pending' && value.effect.pending_id === target.pending.id && sameBody(value.before, value.after)
  }
  const effect = mergeEdit(value.effect)
  if (!effect || !allowedEdit(target, effect) || effect.operation !== input.resolution.operation ||
      ('block_id' in value.effect && (!pendingUuid(value.effect.block_id) || value.effect.block_id !== mergeTargetBlock(target, effect.operation)))) return false
  // Text can be normalized by the server. The chosen operation, predecessor and insert reference cannot change.
  if ('after_block_id' in effect && (!('after_block_id' in input.resolution) || effect.after_block_id !== input.resolution.after_block_id)) return false
  return effect.operation !== 'insert_block' || (input.resolution.operation === 'insert_block' && effect.client_ref === input.resolution.client_ref)
}

export function pendingConfirmationInput(plan: PendingResolutionPlan, live: PendingResolutionTarget | null): Extract<PendingResolutionInput, { action: 'confirm' }> | null {
  if (!live || !isPendingPreview(plan.preview, live, plan.input) ||
      (plan.preview.decision === 'merge_publish' && plan.preview.effect.operation === 'set_title' && live.title_block_id !== plan.target.title_block_id)) return null
  const liveInput = pendingPreviewInput(live, plan.input)
  if (!liveInput || JSON.stringify(liveInput) !== JSON.stringify(plan.input)) return null
  return { ...plan.input, action: 'confirm', preview_match: plan.preview.preview_match }
}

export function isPendingReceipt(value: unknown): value is PendingResolutionReceipt {
  if (!record(value) || !pendingUuid(value.document_id) || !pendingUuid(value.pending_id) || !pendingBinding(value.scope_binding_id) ||
      !isCarrier(value.carrier) || !isSourceIdentity(value.source) || value.carrier.actor_id !== value.source.actor_id ||
      !pendingUuid(value.resolved_by_actor_id) || !pendingUuid(value.before_revision_id) || !pendingUuid(value.after_revision_id) ||
      !isCounts(value.remaining_at_resolution) || !nonempty(value.resolved_at) || !Number.isFinite(Date.parse(value.resolved_at)) ||
      !(value.result_working_copy === null || (record(value.result_working_copy) && pendingUuid(value.result_working_copy.id) && version(value.result_working_copy.version))) ||
      !record(value.result)) return false
  const result = value.result
  const next = value.result_working_copy
  if (value.outcome === 'merged_published') {
    return value.before_revision_id !== value.after_revision_id && (next === null || (next.id !== value.carrier.working_copy_id && next.version === 1)) &&
      pendingUuid(result.block_id) && (result.operation === 'set_title' || result.operation === 'update_block' || result.operation === 'delete_block' ||
        ((result.operation === 'move_block' || result.operation === 'insert_block') && pendingBinding(result.after_block_id)))
  }
  if (value.before_revision_id !== value.after_revision_id || (next !== null && (next.id !== value.carrier.working_copy_id || next.version !== value.carrier.working_copy_version + 1))) return false
  if (value.outcome === 'discarded') return result.content_changed === false
  return value.outcome === 'saved_by_author' && value.resolved_by_actor_id === value.source.actor_id &&
    typeof result.title_changed === 'boolean' && typeof result.body_changed === 'boolean'
}

export function isPendingConfirmation(value: unknown, plan: PendingResolutionPlan): value is PendingResolutionConfirmation {
  if (!record(value) || value.locked !== true || !isImpact(value.remaining) || !isPendingReceipt(value.resolution)) return false
  const r = value.resolution, target = plan.target
  if (!matchesContext(target, r.document_id, r.pending_id, r.before_revision_id, r.scope_binding_id) ||
      !matchesCarrier(target, r.carrier) || !sameSource(r.source, target.pending) || r.resolved_by_actor_id !== target.operator_id ||
      value.previous_revision_id !== r.before_revision_id || value.current_revision_id !== r.after_revision_id ||
      !sameCounts(value.remaining, r.remaining_at_resolution) || !sameCounts(value.remaining, plan.preview.remaining)) return false
  if (plan.preview.decision === 'discard') return r.outcome === 'discarded' && !('inserted_block_ids' in value)
  if (r.outcome !== 'merged_published' || r.result.operation !== plan.preview.effect.operation) return false
  if ('after_block_id' in r.result && (!('after_block_id' in plan.preview.effect) || r.result.after_block_id !== plan.preview.effect.after_block_id)) return false
  if (r.result.operation !== 'insert_block') {
    return !('inserted_block_ids' in value) && r.result.block_id === mergeTargetBlock(target, r.result.operation)
  }
  if (plan.preview.effect.operation !== 'insert_block' || !record(value.inserted_block_ids)) return false
  const entries = Object.entries(value.inserted_block_ids)
  return entries.length === 1 && entries[0][0] === plan.preview.effect.client_ref && entries[0][1] === r.result.block_id &&
    !target.body_block_ids.includes(r.result.block_id) && (target.pending.operation === 'insert'
      ? r.result.block_id === target.pending.block_id : r.result.block_id !== target.pending.block_id)
}

function isHistoryRecord(value: unknown): value is PendingResolutionHistoryRecord {
  return isPendingReceipt(value) && isSource(value.source) && (value.outcome !== 'merged_published' ||
    (value.result.operation === 'set_title') === (value.source.operation === 'title'))
}

export function isPendingHistoryPage(value: unknown, documentId: string, query: PendingResolutionHistoryQuery): value is PendingResolutionHistoryPage {
  if (!record(value) || !record(value.meta) || !(value.meta.next_cursor === null || nonempty(value.meta.next_cursor)) ||
      !Array.isArray(value.data) || !value.data.every(isHistoryRecord)) return false
  const seen = new Set<string>()
  for (const row of value.data) {
    if (row.document_id !== documentId || seen.has(row.pending_id) || (query.pending_id && row.pending_id !== query.pending_id)) return false
    seen.add(row.pending_id)
  }
  return query.pending_id ? value.data.length <= 1 && value.meta.next_cursor === null : value.data.length <= (query.limit ?? 20)
}

/** A persisted terminal record proves the item's state, never ownership of an ambiguous attempt. */
export function pendingRecoveryObservation(page: PendingResolutionHistoryPage, documentId: string, pendingId: string) {
  const [record] = page.data
  return page.data.length === 1 && page.meta.next_cursor === null && record.document_id === documentId && record.pending_id === pendingId
    ? { state: 'item_resolved' as const, record } : { state: 'unknown' as const }
}
