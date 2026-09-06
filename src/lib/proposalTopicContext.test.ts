import { describe, expect, it } from 'vitest'
import { proposalTopicIds, withProposalTopicRefs } from '@/lib/proposalTopicContext'
import { shownPromptShortcuts } from '@/lib/promptShortcuts'
import type { BlockProposal } from '@/types/docs'
import type { PromptShortcut } from '@/types/promptShortcuts'

function proposal(id: string, overrides: Partial<BlockProposal> = {}): BlockProposal {
  return {
    id,
    document_id: 'doc',
    scope: 'block',
    operation: 'update',
    block_id: 'block',
    after_block_id: null,
    run_id: null,
    run_ordinal: null,
    conversation_id: 'conversation',
    actor_id: 'actor',
    content: id,
    change_summary: null,
    base_revision_id: 'revision',
    staged: false,
    status: 'live',
    accepted_revision_id: null,
    supersedes_id: null,
    decided_by_actor_id: null,
    decided_at: null,
    decided_reason: null,
    inserted_at: '2026-09-07T00:00:00Z',
    updated_at: '2026-09-07T00:00:00Z',
    state: 'applicable',
    reason: null,
    adopted: false,
    adoption_stale: false,
    conflicting_proposal_ids: [],
    ...overrides,
  }
}

describe('proposal topic context', () => {
  const a = proposal('a')
  const b = proposal('b')

  it('references only the current ordinary proposal, even if it is not staged', () => {
    expect(proposalTopicIds({ proposals: [a], competitors: [] }, false)).toEqual(['a'])
    expect(withProposalTopicRefs('doc', [])).toEqual([{ type: 'document', id: 'doc' }])
    expect(proposalTopicIds(null, false)).toEqual([])
  })

  it.each([false, true])('includes every unresolved conflict version (conflict view: %s)', (conflictView) => {
    expect(proposalTopicIds({ proposals: [b, a], competitors: [a, b] }, conflictView))
      .toEqual(['a', 'b'])
  })

  it('references only the adopted version in the list, and every live version in conflict view', () => {
    const candidate = { proposals: [a, { ...b, adopted: true }], competitors: [a] }
    expect(proposalTopicIds(candidate, false)).toEqual(['b'])
    expect(proposalTopicIds(candidate, true)).toEqual(['a', 'b'])
  })

  it.each([false, true])('excludes rejected and historical versions (conflict view: %s)', (conflictView) => {
    const candidate = {
      proposals: [a, proposal('rejected', { status: 'rejected', adopted: true })],
      competitors: [b, proposal('old', { status: 'superseded' }), proposal('published', { status: 'accepted' })],
    }
    expect(proposalTopicIds(candidate, conflictView)).toEqual(['a', 'b'])
  })

  it('includes cross-operation competitors in an unresolved conflict', () => {
    const deletion = proposal('delete', { operation: 'delete' })
    expect(proposalTopicIds({ proposals: [a], competitors: [deletion] }, false))
      .toEqual(['a', 'delete'])
  })

  it('replaces stale automatic refs when reopening a draft after resolving or switching a conflict', () => {
    const refs = withProposalTopicRefs('doc', ['a', 'b'], [
      { type: 'annotation', id: 'annotation', document_id: 'doc' },
      { type: 'proposal', id: 'elsewhere', document_id: 'other-doc' },
    ])
    const adoptedRefs = withProposalTopicRefs('doc', ['b', 'b'], refs)
    expect(adoptedRefs).toEqual([
      { type: 'document', id: 'doc' },
      { type: 'annotation', id: 'annotation', document_id: 'doc' },
      { type: 'proposal', id: 'elsewhere', document_id: 'other-doc' },
      { type: 'proposal', id: 'b', document_id: 'doc' },
    ])
    expect(withProposalTopicRefs('doc', ['b'], adoptedRefs)).toEqual(adoptedRefs)
    expect(withProposalTopicRefs('doc', [], adoptedRefs)).toEqual(adoptedRefs.slice(0, 3))
  })

  it('makes proposal quick prompts available from the automatically attached refs', () => {
    const shortcut: PromptShortcut = {
      id: 'shortcut', key: 'proposal_merge', resource_type: 'proposal',
      label: 'AI 融合', icon: 'sparkles', prompt: 'Merge', default_prompt: 'Merge',
      inserted_at: '', updated_at: '',
    }
    const refs = withProposalTopicRefs('doc', proposalTopicIds({ proposals: [a], competitors: [] }, false))
    expect(shownPromptShortcuts([shortcut], refs)).toEqual([shortcut])
    expect(shownPromptShortcuts([shortcut], withProposalTopicRefs('doc', []))).toEqual([])
  })
})
