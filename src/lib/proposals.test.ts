import { describe, expect, it } from 'vitest'
import {
  defaultWorkingSetProposalIds,
  latestSupersededRound,
  proposalsByOperationSlot,
  proposalCanBePublished,
  proposalReferenceBlockId,
  proposalSlotKey,
  replaceProposalSelection,
  selectedProposalIdSnapshot,
  selectedProposalsById,
  stagedProposalIds,
  updateProposalSelection,
} from '@/lib/proposals'
import type { BlockProposal } from '@/types/docs'

function proposal(id: string, decidedAt: string | null): BlockProposal {
  return {
    id,
    document_id: 'doc',
    scope: 'block',
    operation: 'update',
    block_id: id,
    after_block_id: null,
    run_id: null,
    run_ordinal: null,
    conversation_id: 'conversation',
    actor_id: 'actor',
    content: id,
    change_summary: null,
    base_revision_id: 'revision',
    staged: false,
    status: 'superseded',
    accepted_revision_id: null,
    supersedes_id: null,
    decided_by_actor_id: 'actor',
    decided_at: decidedAt,
    decided_reason: null,
    inserted_at: '2026-09-01T00:00:00Z',
    updated_at: '2026-09-01T00:00:00Z',
    state: 'applicable',
    reason: null,
    adopted: false,
    adoption_stale: false,
    conflicting_proposal_ids: [],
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
  it('restores only server-staged proposals, including an adopted contention winner', () => {
    const title = {
      ...proposal('title', null),
      scope: 'title' as const,
      block_id: null,
      staged: true,
    }
    const block = { ...proposal('b2', null), staged: false }
    const contended = {
      ...proposal('b5', null),
      staged: true,
      adopted: true,
      contended: true,
    }

    expect([...defaultWorkingSetProposalIds([title, block, contended])]).toEqual([
      'title',
      'b5',
    ])
  })
})

describe('proposal-id review selections', () => {
  const proposals = [proposal('update-a', null), proposal('move-a', null), proposal('update-b', null)]

  it('restores only server-staged proposal ids', () => {
    expect([
      ...stagedProposalIds([
        { id: 'update-a', staged: true },
        { id: 'move-a', staged: false },
        { id: 'update-b', staged: true },
      ]),
    ]).toEqual(['update-a', 'update-b'])
  })

  it('selects proposals by id without collapsing operations on the same block', () => {
    const sameBlock = proposals.map((item) => ({ ...item, block_id: 'a' }))
    const selected = new Set(['update-a', 'move-a'])

    expect(selectedProposalsById(sameBlock, selected).map((item) => item.id)).toEqual([
      'update-a',
      'move-a',
    ])
    expect(selectedProposalIdSnapshot(sameBlock, selected)).toEqual(['update-a', 'move-a'])
  })

  it('creates an immutable, idempotent selection update', () => {
    const original = new Set(['update-a'])

    expect([...updateProposalSelection(original, 'move-a', true)]).toEqual([
      'update-a',
      'move-a',
    ])
    expect([...updateProposalSelection(original, 'update-a', true)]).toEqual(['update-a'])
    expect([...original]).toEqual(['update-a'])
  })

  it('replaces one competing slot without disturbing unrelated proposals', () => {
    const selected = new Set(['title-a', 'update-b'])

    expect([
      ...replaceProposalSelection(selected, ['title-a', 'title-b'], 'title-b'),
    ]).toEqual(['update-b', 'title-b'])
    expect([
      ...replaceProposalSelection(selected, ['title-a', 'title-b'], null),
    ]).toEqual(['update-b'])
  })

  it('freezes the request snapshot in server list order and omits unknown ids', () => {
    expect(
      selectedProposalIdSnapshot(proposals, new Set(['missing', 'update-b', 'update-a'])),
    ).toEqual(['update-a', 'update-b'])
  })
})

describe('proposal publication eligibility', () => {
  it('requires adoption for contentions and changed relevant content', () => {
    expect(proposalCanBePublished({ state: 'applicable', adopted: false })).toBe(true)
    expect(
      proposalCanBePublished({ state: 'applicable', adopted: false, contended: true }),
    ).toBe(false)
    expect(
      proposalCanBePublished({ state: 'applicable', adopted: true, contended: true }),
    ).toBe(true)
    expect(
      proposalCanBePublished({ state: 'needs_confirmation', adopted: false }),
    ).toBe(false)
    expect(
      proposalCanBePublished({ state: 'needs_confirmation', adopted: true }),
    ).toBe(true)
    expect(proposalCanBePublished({ state: 'already_applied', adopted: true })).toBe(false)
    expect(proposalCanBePublished({ state: 'not_applicable', adopted: true })).toBe(false)
  })
})

describe('proposal operation slots', () => {
  it('keeps compatible update and move proposals on the same block separate', () => {
    const update = { ...proposal('update-a', null), block_id: 'a', operation: 'update' as const }
    const move = { ...proposal('move-a', null), block_id: 'a', operation: 'move' as const }
    const competingUpdate = {
      ...proposal('update-a-2', null),
      block_id: 'a',
      operation: 'update' as const,
    }

    const groups = proposalsByOperationSlot([update, move, competingUpdate])

    expect([...groups.keys()]).toEqual(['block:a:update', 'block:a:move'])
    expect(groups.get(proposalSlotKey(update))?.map((item) => item.id)).toEqual([
      'update-a',
      'update-a-2',
    ])
    expect(groups.get(proposalSlotKey(move))?.map((item) => item.id)).toEqual(['move-a'])
  })

  it('groups every title update in the title slot', () => {
    const first = {
      ...proposal('title-a', null),
      scope: 'title' as const,
      block_id: null,
      operation: 'update' as const,
    }
    const second = { ...first, id: 'title-b' }

    expect(proposalsByOperationSlot([first, second]).get('title:update')?.length).toBe(2)
  })
})

describe('proposal review position', () => {
  it('locates inserts by their existing anchor block', () => {
    expect(
      proposalReferenceBlockId({
        operation: 'insert',
        block_id: 'new-block',
        after_block_id: 'existing-block',
      }),
    ).toBe('existing-block')
    expect(
      proposalReferenceBlockId({
        operation: 'insert',
        block_id: 'first-block',
        after_block_id: null,
      }),
    ).toBeNull()
  })

  it('locates existing-block operations by their target block', () => {
    expect(
      proposalReferenceBlockId({
        operation: 'move',
        block_id: 'moved-block',
        after_block_id: 'destination-block',
      }),
    ).toBe('moved-block')
  })
})
