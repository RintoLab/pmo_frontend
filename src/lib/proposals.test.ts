import { describe, expect, it } from 'vitest'
import {
  defaultWorkingSetProposalIds,
  explicitCommitSelection,
  latestSupersededRound,
} from '@/lib/proposals'
import type { BlockProposal } from '@/types/docs'

function proposal(id: string, decidedAt: string | null): BlockProposal {
  return {
    id,
    document_id: 'doc',
    scope: 'block',
    block_id: id,
    conversation_id: 'conversation',
    actor_id: 'actor',
    content: id,
    block_ops: null,
    change_summary: null,
    base_revision_id: 'revision',
    status: 'superseded',
    decided_by_actor_id: 'actor',
    decided_at: decidedAt,
    inserted_at: '2026-09-01T00:00:00Z',
    updated_at: '2026-09-01T00:00:00Z',
  }
}

describe('latestSupersededRound', () => {
  it('groups the maximum decided_at instead of trusting response id order', () => {
    expect(latestSupersededRound([
      proposal('new-2', '2026-09-06T10:00:00Z'),
      proposal('old', '2026-09-05T10:00:00Z'),
      proposal('new-1', '2026-09-06T10:00:00Z'),
      proposal('undated', null),
    ]).map((item) => item.id)).toEqual(['new-2', 'new-1'])
  })
})

describe('working-set selections', () => {
  it('selects every uncontended scope by default and keeps document plus block ids together', () => {
    const document = { ...proposal('document', null), scope: 'document' as const, block_id: null }
    const block = proposal('b2', null)
    const contended = { ...proposal('b5', null), contended: true }
    const proposals = [document, block, contended]

    const selected = defaultWorkingSetProposalIds(proposals)

    expect([...selected]).toEqual(['document', 'b2'])
    expect(explicitCommitSelection(proposals, selected)).toEqual({
      document_proposal_id: 'document',
      block_ids: ['b2'],
    })
  })

  it('still emits an explicit empty block_ids list for a structural-only commit', () => {
    const document = { ...proposal('document', null), scope: 'document' as const, block_id: null }
    expect(explicitCommitSelection([document], new Set(['document']))).toEqual({
      document_proposal_id: 'document',
      block_ids: [],
    })
  })
})
