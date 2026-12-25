import { describe, expect, it } from 'vitest'
import type { DocumentProjection, PublicationEntry, WorkingCopiesProjection } from '@/types/documentPolicy'
import { editingSession, matchesDocument, nativeStatusKey, projectionOf, proposalCounts } from './documentProjection'
import { previewPlan, publishedVersion } from './publicationReceipt'

const native = { id: 'd', pin: false, scope: 'native', category_id: null, scope_binding_id: null, locked: true,
  archived_at: null, publish_mode: 'manual', latest_revision: { id: 'h', title: '', document_id: 'd', parent_id: null,
    inserted_at: '', change_summary: null } } satisfies DocumentProjection
const copy = { id: null, version: 0, persisted: false, actor_id: 'me', base_revision_id: 'h', title: '',
  blocks: [{ block_id: 'b', content: '# Body' }], pending: [] }
const view = { document_id: 'd', current_revision_id: 'h', scope: 'native', scope_binding_id: null, publish_mode: 'manual',
  working_copies: [copy] } satisfies WorkingCopiesProjection
const entry: PublicationEntry = { scope: 'native', scope_binding_id: null, base_revision_id: 'h', expected_mode: 'manual', proposal_ids: ['p'] }

describe('reader write gates', () => {
  it('requires explicit format, actor, copy identity and binding even on the same head', () => {
    const read = { ...view, content_format: 'blocks_v2' } satisfies WorkingCopiesProjection
    expect(editingSession(native, read, 'me')?.copy).toBe(copy)
    expect(editingSession(native, view, 'me')).toBeNull()
    expect(editingSession(native, read, 'other')).toBeNull()
    expect(editingSession(native, { ...read, working_copies: [{ ...copy, version: 1 }] }, 'me')).toBeNull()
    expect(editingSession({ ...native, scope_binding_id: 'rebound' }, read, 'me')).toBeNull()
    expect(editingSession({ ...native, archived_at: 'today' }, read, 'me')).toBeNull()
    expect(matchesDocument(native, { ...view, document_id: 'other' })).toBe(false)
    expect(projectionOf({ ...native, locked: false })).toBeNull()
  })
  it('requires blocks_v2 and matching requirement_id for requirement editing sessions', () => {
    const doc = { ...native, scope: 'requirement', requirement_id: 'r', status: 'formal', kind: 'task' } satisfies DocumentProjection
    const read = { ...view, scope: 'requirement', requirement_id: 'r', status: 'formal' } satisfies WorkingCopiesProjection
    const blocks = { ...read, content_format: 'blocks_v2' } satisfies WorkingCopiesProjection
    expect(editingSession(doc, read, 'me')).toBeNull()
    expect(editingSession(doc, blocks, 'me')?.format).toBe('blocks_v2')
    expect(editingSession({ ...doc, requirement_id: 'other' }, blocks, 'me')).toBeNull()
    expect(projectionOf({ ...doc, status: 'applied' })).toBeNull()
  })
  it('shows the actual lock without advertising publication for read-only documents', () => {
    expect(nativeStatusKey(native)).toBe('pub.locked')
    expect(nativeStatusKey({ ...native, archived_at: 'today' })).toBe('pub.lockedReadOnly')
    expect(nativeStatusKey({ ...native, locked: false, publish_mode: 'read_only' })).toBe('pub.unlockedReadOnly')
    expect(nativeStatusKey({ ...native, locked: false, publish_mode: 'direct' })).toBe('pub.unlocked')
  })
  it('keeps zero proposals distinct from zero pending and failed counts', () => {
    expect(proposalCounts({ proposal_count: 0, pending_count: 1 })).toEqual({ proposals: 0, pending: 1 })
    expect(proposalCounts({ proposal_count: 0, pending_count: -1 })).toBeNull()
  })
})

describe('publication receipt', () => {
  const item = { document_id: 'd', current_revision_id: 'h', expected_selection: [{ proposal_id: 'p',
    actor_id: 'a', working_copy_id: 'c', working_copy_version: 1, diff: { operation: 'title', anchor: null, before: 'A', after: 'B' } }],
    before: { title: 'A', markdown: '# Source\n' }, after: { title: 'B', markdown: '# Source\n' },
    remaining: [{ actor_id: 'other', pending: ['pending'], pending_count: 1, proposal_count: 0 }] }
  it('keeps the full server body and remaining changes, refuses incomplete previews', () => {
    const preview = { preview_match: 'opaque', previews: [item] }
    expect(previewPlan('d', entry, preview)?.after).toEqual(item.after)
    expect(previewPlan('other', entry, preview)).toBeNull()
    expect(previewPlan('d', entry, { ...preview, previews: [{ ...item, after: undefined }] })).toBeNull()
    expect(previewPlan('d', entry, { ...preview, previews: [{ ...item, current_revision_id: 'later' }] })).toBeNull()
  })
  it('only treats an exact selection and successor with creator as confirmed', () => {
    const result = { ...item, current_revision_id: 'next', previous_revision_id: 'h', creator_id: 'owner', accepted: ['p'] }
    expect(publishedVersion('d', entry, { publications: [result] })?.current_revision_id).toBe('next')
    expect(publishedVersion('d', entry, { publications: [{ ...result, accepted: ['other'] }] })).toBeNull()
    expect(publishedVersion('d', entry, { publications: [{ ...result, creator_id: null }] })).toBeNull()
  })
})
