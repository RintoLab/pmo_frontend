import type { PendingChange } from './docs'

export type DocumentActionPermissions = {
  review_all_pending: boolean
  resolve_pending: boolean
  unlock: boolean
  read_resolution_history: 'all' | 'own' | 'none'
  save_own_pending_with_receipt: boolean
}

export type PendingSourceIdentity = {
  actor_id: string
  base_revision_id: string
  source_copy_id: string
  source_copy_version: number
}

export type PendingResolutionSource = PendingSourceIdentity & Omit<PendingChange, 'id' | 'operation' | 'block_id'> & (
  | { operation: 'title'; block_id: null }
  | { operation: 'update' | 'delete'; block_id: string }
  | { operation: 'move'; block_id: string; before_after_block_id: string | null; after_block_id: string | null }
  | { operation: 'insert'; block_id: string; after_block_id: string | null }
)
export type NativePendingChange = PendingResolutionSource & { id: string }

export type PendingResolutionCarrier = { actor_id: string; working_copy_id: string; working_copy_version: number }
export type PendingCounts = { proposal_count: number; pending_count: number }
export type PendingBlocker = PendingResolutionCarrier & PendingCounts & { pending_ids: string[] }
// A read-only preview may include newly predicted conflicts which have no durable ID yet.
export type PendingImpact = PendingCounts & { blockers: ReadonlyArray<Record<string, unknown>> }

export type PendingMergeEdit =
  | { operation: 'set_title'; title: string }
  | { operation: 'update_block'; content: string }
  | { operation: 'delete_block' }
  | { operation: 'move_block'; after_block_id: string | null }
  | { operation: 'insert_block'; content: string; after_block_id: string | null; client_ref: string }

export type PendingResolutionDecision =
  | { decision: 'discard'; resolution?: never }
  | { decision: 'merge_publish'; resolution: PendingMergeEdit }

export type PendingResolutionPreconditions = {
  scope: 'native'
  scope_binding_id: string | null
  base_revision_id: string
  expected_mode: 'manual'
  working_copy_id: string
  working_copy_version: number
  expected_source_actor_id: string
}

export type PendingResolutionInput = PendingResolutionPreconditions & PendingResolutionDecision & (
  | { action: 'preview'; preview_match?: never }
  | { action: 'confirm'; preview_match: string }
)

export type PendingResolutionTarget = {
  document_id: string
  operator_id: string
  title_block_id: string | null
  body_block_ids: readonly string[]
  pending: NativePendingChange
  preconditions: PendingResolutionPreconditions
}

type Body = { title: string; markdown: string }
export type PendingResolutionPreview = {
  document_id: string
  current_revision_id: string
  scope_binding_id: string | null
  locked: true
  pending_id: string
  source: PendingResolutionSource
  carrier: PendingResolutionCarrier
  operator: { actor_id: string }
  before: Body
  after: Body
  remaining: PendingImpact
  preview_match: string
} & (
  | { decision: 'discard'; effect: { operation: 'drop_pending'; pending_id: string } }
  | { decision: 'merge_publish'; effect: PendingMergeEdit & { block_id?: string } }
)

export type PendingResolutionResult =
  | { outcome: 'merged_published'; result:
    | { operation: 'set_title' | 'update_block' | 'delete_block'; block_id: string }
    | { operation: 'move_block' | 'insert_block'; block_id: string; after_block_id: string | null } }
  | { outcome: 'discarded'; result: { content_changed: false } }
  | { outcome: 'saved_by_author'; result: { title_changed: boolean; body_changed: boolean } }

export type PendingResolutionReceipt<Source = PendingSourceIdentity> = PendingResolutionResult & {
  document_id: string
  pending_id: string
  scope_binding_id: string | null
  source: Source
  carrier: PendingResolutionCarrier
  resolved_by_actor_id: string
  before_revision_id: string
  after_revision_id: string
  result_working_copy: { id: string; version: number } | null
  remaining_at_resolution: PendingCounts
  resolved_at: string
}
export type PendingResolutionHistoryRecord = PendingResolutionReceipt<PendingResolutionSource>
export type PendingResolutionHistoryPage = { data: PendingResolutionHistoryRecord[]; meta: { next_cursor: string | null } }
export type PendingResolutionHistoryQuery =
  | { pending_id: string; limit?: never; cursor?: never }
  | { pending_id?: never; limit?: number; cursor?: string }

export type PendingResolutionConfirmation = {
  resolution: PendingResolutionReceipt
  previous_revision_id: string
  current_revision_id: string
  locked: true
  remaining: PendingImpact
  inserted_block_ids?: Record<string, string>
}

export type PendingResolutionPlan = {
  target: PendingResolutionTarget
  input: Extract<PendingResolutionInput, { action: 'preview' }>
  preview: PendingResolutionPreview
}
