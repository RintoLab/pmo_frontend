import { describe, expect, it } from 'vitest'
import { ApiError } from '@/api/errors'
import { parseNativeDocumentImport } from '@/lib/documentImport'
import { confirmPublication, documentWriteFailure, publicationEntry, requirementMetadataPrecondition, scopePrecondition, unpublishedChanges } from '@/lib/documentPolicy'
import { scopedBlockOperations, scopedContentUpdate } from '@/lib/documentReview'
import type { PublicationPreview, WorkingCopiesProjection } from '@/types/documentPolicy'

const payload = {
  scope: 'native', scope_binding_id: 'bind', document_id: 'd', current_revision_id: 'H', publish_mode: 'direct',
  working_copies: [{ id: null, actor_id: 'me', base_revision_id: 'H', version: null, persisted: false,
    title: '', pending: [], blocks: [{ block_id: 'a', content: '# Title\n\n' }] }],
} satisfies WorkingCopiesProjection

it('keeps H1, leading and trailing whitespace and line endings in native import', () => {
  const markdown = '\r\n# Title\r\n\r\n```md\r\n  x\r\n```\r\n'
  expect(parseNativeDocumentImport(markdown, 'Title.md')).toEqual({ title: 'Title', markdown })
})

it('uses request-local predecessors for multiple new blocks', () => {
  const block = (id: string) => ({ block_id: id, content: id })
  const a = block('A'), z = block('Z'), x = block('X'), y = block('Y')
  const ops = scopedBlockOperations([z, a], [a, x, y, z])
  expect(ops).toEqual([
    { op: 'move_after', block_id: 'A', after_block_id: null },
    { op: 'insert_after', client_ref: 'X', after_block_id: 'A', content: 'X' },
    { op: 'insert_after', client_ref: 'Y', after_client_ref: 'X', content: 'Y' },
  ])
})

it('preserves explicit legacy null binding, but does not fill in a missing binding or infer a branch', () => {
  expect(scopePrecondition({ scope: 'requirement', requirement_id: 'r', scope_binding_id: null })).toEqual({
    scope: 'requirement', expected_requirement_id: 'r', scope_binding_id: null,
  })
  expect(scopePrecondition({ scope: 'requirement', requirement_id: 'r' })).toBeNull()
  expect(scopePrecondition({ requirement_id: 'r', scope_binding_id: null })).toBeNull()
})

it('does not derive missing or contradictory requirement mode from lifecycle status', () => {
  const row = { scope: 'requirement', requirement_id: 'R', scope_binding_id: 'B', latest_revision: { id: 'H' },
    archived_at: null, status: 'draft', publish_mode: 'direct' }
  expect(requirementMetadataPrecondition(row)).toMatchObject({ expected_status: 'draft', expected_mode: 'direct' })
  expect(requirementMetadataPrecondition({ ...row, publish_mode: undefined })).toBeNull()
  expect(requirementMetadataPrecondition({ ...row, status: 'formal' })).toBeNull()
  expect(requirementMetadataPrecondition({ ...row, publish_mode: 'read_only' })).toBeNull()
  expect(requirementMetadataPrecondition({ ...row, archived_at: 'archived' })).toBeNull()
  expect(requirementMetadataPrecondition({ ...row, scope_binding_id: undefined })).toBeNull()
})

it('publishes the native title against the read head without sending any working-copy keys', () => {
  expect(scopedContentUpdate(payload, 'Title', payload.working_copies[0].blocks, [], 'blocks_v2')).toEqual({
    scope: 'native', scope_binding_id: 'bind', base_revision_id: 'H', intent: 'publish_now', expected_mode: 'direct', title: 'Title', block_ops: [],
  })
  expect(scopedContentUpdate(payload, '', payload.working_copies[0].blocks, [], 'blocks_v2')).toBeNull()
})

describe('requirement projection', () => {
  const draft = { ...payload, scope: 'requirement', scope_binding_id: null, requirement_id: 'R', status: 'draft' } satisfies WorkingCopiesProjection

  it('builds a clean Draft direct body rather than patching an old draft-shaped payload', () => {
    const write = scopedContentUpdate(draft, 'New title', draft.working_copies[0].blocks, [], 'legacy')
    expect(write).toEqual({ scope: 'requirement', scope_binding_id: null, expected_requirement_id: 'R',
      base_revision_id: 'H', intent: 'publish_now', expected_mode: 'direct', title: 'New title', block_ops: [] })
    expect(scopedContentUpdate({ ...draft, publish_mode: 'manual' }, 'Title', [], [], 'legacy')).toBeNull()
    expect(scopedContentUpdate({ ...draft, status: 'applied', publish_mode: 'read_only' }, 'Title', [], [], 'legacy')).toBeNull()
  })

  it('uses the actual Formal copy version; D2 needs the identity in addition to version', () => {
    const formal = { ...draft, status: 'formal', publish_mode: 'manual', working_copies: [
      { ...draft.working_copies[0], persisted: true, id: 'W1', version: 1 },
    ] } satisfies WorkingCopiesProjection
    expect(scopedContentUpdate(formal, 'Title', formal.working_copies[0].blocks, [], 'legacy')).toMatchObject({
      intent: 'proposal_only', expected_mode: 'manual', working_copy_version: 1,
    })
    expect(scopedContentUpdate(formal, 'Title', [], [], 'blocks_v2')).toMatchObject({
      working_copy_id: 'W1', working_copy_version: 1,
    })
    const empty = { ...formal, working_copies: [{ ...formal.working_copies[0], id: null, version: 0, persisted: false }] }
    expect(scopedContentUpdate(empty, 'Title', [], [], 'blocks_v2')).toMatchObject({ working_copy_id: null, working_copy_version: 0 })
  })
})

it('keeps server application order and rejects confirmation after same-head scope or selection changes', () => {
  const context = { ...payload, publish_mode: 'manual' } as const
  const entry = publicationEntry(context, ['A', 'B'], ['note'])!
  const result: PublicationPreview = { preview_match: 'server-preview', previews: [{ expected_selection: ['B', 'A'].map(id => ({
    proposal_id: id, actor_id: 'a', working_copy_id: 'W1', working_copy_version: 1,
    diff: { operation: 'title', anchor: null, before: '', after: 'Title' },
  })) }] }
  expect(confirmPublication(entry, entry, result)?.expected_selection.map(s => s.proposal_id)).toEqual(['B', 'A'])
  expect(confirmPublication(entry, { ...entry, scope_binding_id: 'changed' }, result)).toBeNull()
  expect(confirmPublication(entry, { ...entry, confirm_annotation_ids: [] }, result)).toBeNull()
  expect(publicationEntry(context, ['A', 'A'])).toBeNull()
})

it('reports pending-only blockers, never treats withheld details as clean, and distinguishes unknown writes', () => {
  const id = '0193f001-0000-7000-8000-000000000001'
  const details = { scope: 'native', scope_binding_id: null, current_revision_id: id, publish_mode: 'manual', locked: true,
    proposal_count: 0, pending_count: 1, blockers: [{ actor_id: id, working_copy_id: id, working_copy_version: 3,
      proposal_count: 0, pending_count: 1, pending_ids: [id] }] }
  const error = (status: number, code: string, data?: unknown) => new ApiError({ status, code, message: code, details: data })
  expect(unpublishedChanges(error(409, 'unpublished_changes', details))).toEqual(details)
  expect(unpublishedChanges(error(409, 'unpublished_changes'))).toBeNull()
  expect(documentWriteFailure(error(409, 'working_copy_conflict'))).toBe('refresh')
  expect(documentWriteFailure(error(422, 'validation_error'))).toBe('rejected')
  expect(documentWriteFailure(error(503, 'http_503'))).toBe('unknown')
})
