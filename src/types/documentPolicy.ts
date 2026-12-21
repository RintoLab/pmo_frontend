import type { ApiDocumentBlock, BlockOperation, DocRevisionSummary, DocumentKind, DocumentLifecycleStatus, PendingChange } from './docs'
import type { DocumentActionPermissions, PendingBlocker, PendingResolutionReceipt } from './pendingResolutions'

export type DocumentContentFormat = 'legacy' | 'blocks_v2'
export type PublishMode = 'direct' | 'manual' | 'read_only'
export type NativeScope = { scope: 'native'; scope_binding_id: string | null }
export type RequirementScope = { scope: 'requirement'; scope_binding_id: string | null; expected_requirement_id: string }
export type ScopePrecondition = NativeScope | RequirementScope
export type HeadPrecondition = ScopePrecondition & { base_revision_id: string }
export type RequirementHead = RequirementScope & { base_revision_id: string }
export type RequirementMetadataPrecondition = RequirementHead & (
  | { expected_status: 'draft'; expected_mode: 'direct' }
  | { expected_status: 'formal'; expected_mode: 'manual' }
)

export type RevisionScopeProjection = { scope_binding_id: string | null; publish_mode: PublishMode; content_format?: DocumentContentFormat } & (
  | { scope: 'native'; category_id: string | null; locked: boolean }
  | { scope: 'requirement'; requirement_id: string; status: DocumentLifecycleStatus }
)
export type DocumentScopeProjection = RevisionScopeProjection & (
  | { scope: 'native' }
  | { scope: 'requirement'; kind: DocumentKind }
)

export type DocumentProjection = DocumentScopeProjection & {
  id: string
  archived_at: string | null
  pin: boolean
  latest_revision: DocRevisionSummary & { creator_id?: string | null }
  creator_id?: string | null
  last_updated_by_id?: string | null
}

export type ContentBlock = ApiDocumentBlock
export type RevisionProjection = DocRevisionSummary & { creator_id: string | null; blocks: ContentBlock[] }
export type DocumentDetailProjection = DocumentProjection & { latest_revision: RevisionProjection }

export type BlockPredecessor =
  | { after_block_id: string | null; after_client_ref?: never }
  | { after_client_ref: string; after_block_id?: never }
export type ScopedBlockOperation =
  | { op: 'update'; block_id: string; content: string }
  | { op: 'delete'; block_id: string }
  | ({ op: 'move_after'; block_id: string } & BlockPredecessor)
  | ({ op: 'insert_after'; client_ref: string; content: string; block_id?: never } & BlockPredecessor)

type ContentChanges<Op> = { title: string; block_ops?: Op[] } | { title?: string; block_ops: Op[] }
type Direct = {
  intent: 'publish_now'; expected_mode: 'direct'
  working_copy_id?: never; working_copy_version?: never; resolve_pending_ids?: never
}
type Manual = { intent: 'proposal_only'; expected_mode: 'manual'; working_copy_version: number; resolve_pending_ids?: string[] }
type ManualChanges<Op> = ContentChanges<Op> | { resolve_pending_ids: [string, ...string[]]; title?: string; block_ops?: Op[] }
export type PublishNowContentUpdate = HeadPrecondition & Direct & ContentChanges<ScopedBlockOperation>
export type ProposalOnlyContentUpdate = HeadPrecondition & Manual & { working_copy_id: string | null } & ManualChanges<ScopedBlockOperation>
export type RequirementLegacyContentUpdate = RequirementHead & (
  | (Direct & ContentChanges<BlockOperation>)
  | (Manual & { working_copy_id?: never } & ManualChanges<BlockOperation>)
)
export type ScopedContentUpdate = PublishNowContentUpdate | ProposalOnlyContentUpdate | RequirementLegacyContentUpdate

export type WorkingCopyProjection = {
  id: string | null
  actor_id: string
  base_revision_id: string
  version: number | null
  persisted: boolean
  title: string
  blocks: { block_id: string; content: string; role?: 'title' | 'body' }[]
  pending: PendingChange[]
}
export type ContentContext = { document_id: string; current_revision_id: string; scope_binding_id: string | null; publish_mode: PublishMode; content_format?: DocumentContentFormat } & (
  | { scope: 'native'; locked?: boolean; action_permissions?: DocumentActionPermissions }
  | { scope: 'requirement'; requirement_id: string; status: DocumentLifecycleStatus }
)
export type WorkingCopiesProjection = ContentContext & { working_copies: WorkingCopyProjection[] }
export type PublishedContentProjection = ContentContext & { revision_id: string; title: string; creator_id?: string | null; markdown: string; blocks: ContentBlock[] }
export type ScopedContentUpdateResult =
  | { outcome: 'unchanged'; current_revision_id: string }
  | { outcome: 'published'; revision: RevisionProjection; previous_revision_id: string; inserted_block_ids?: Record<string, string> }
  | { outcome: 'working_copy_saved'; current_revision_id: string; working_copy: WorkingCopyProjection; inserted_block_ids?: Record<string, string>; pending_resolutions?: PendingResolutionReceipt[] }

export type PublishLockInput = NativeScope & { base_revision_id: string; expected_locked: boolean; locked: boolean }
export type ScopeTransferInput = HeadPrecondition & { expected_mode: 'direct' | 'manual'; requirement_id: string | null } & (
  | { scope: 'native'; expected_requirement_id: null; expected_status?: never }
  | { scope: 'requirement'; expected_status: 'draft' | 'formal' }
)

export type DocumentCategory = { id: string; name: string; position: number }
export type CategoryInput = { name: string; position?: number }

export type PublicationEntry = HeadPrecondition & {
  expected_mode: 'manual'
  proposal_ids: string[]
  confirm_annotation_ids?: string[]
}
export type ExpectedSelection = {
  proposal_id: string
  actor_id: string
  working_copy_id: string
  working_copy_version: number
  // Opaque server representation: map neither anchor nor diff into a new request shape.
  diff: { operation: string; anchor: unknown; before: unknown; after: unknown }
}
export type PublicationConfirmationEntry = PublicationEntry & { expected_selection: ExpectedSelection[] }
export type BatchPublicationEntry = PublicationEntry & { document_id: string }
export type BatchPublicationConfirmationEntry = PublicationConfirmationEntry & { document_id: string }
export type PublicationPreview = {
  preview_match: string
  previews: { expected_selection: ExpectedSelection[]; document_id?: string; [key: string]: unknown }[]
}
export type PublicationResult = { publications: { document_id: string; [key: string]: unknown }[] }

export type UnpublishedChanges = NativeScope & {
  current_revision_id: string
  publish_mode: 'manual'
  locked: true
  proposal_count: number
  pending_count: number
  blockers: PendingBlocker[]
}
