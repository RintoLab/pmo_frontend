import { describe, expect, it } from 'vitest'
import { proposalTopicIds } from '@/lib/proposalTopicContext'
import type { BlockProposal } from '@/types/docs'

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
})
