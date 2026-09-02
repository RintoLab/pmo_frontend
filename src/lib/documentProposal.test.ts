import { describe, expect, it } from 'vitest'
import {
  documentProposalSettledBlockIds,
  previewBlockProposals,
  previewDocumentProposal,
  previewProposalSelection,
} from '@/lib/documentProposal'
import type { BlockProposal, DocBlock, DocumentBlockOperation } from '@/types/docs'

const base: DocBlock[] = [
  { id: 'a', content: 'A', position: 0 },
  { id: 'b', content: 'B', position: 1 },
  { id: 'c', content: 'C', position: 2 },
]

function proposal(blockOps: DocumentBlockOperation[]): BlockProposal {
  return {
    id: 'proposal',
    document_id: 'document',
    scope: 'document',
    block_id: null,
    conversation_id: 'conversation',
    actor_id: 'actor',
    content: 'preview',
    block_ops: blockOps,
    change_summary: null,
    base_revision_id: 'revision',
    status: 'live',
    decided_by_actor_id: null,
    decided_at: null,
    inserted_at: '2026-09-01T00:00:00Z',
    updated_at: '2026-09-01T00:00:00Z',
  }
}

describe('previewDocumentProposal', () => {
  it('replays sequential update, insert, move and delete operations', () => {
    const preview = previewDocumentProposal(base, proposal([
      { op: 'update', block_id: 'b', actor_id: 'actor', content: 'B2' },
      { op: 'insert_after', after_block_id: 'b', actor_id: 'actor', content: 'X' },
      { op: 'move_after', block_id: 'a', after_block_id: 'c' },
      { op: 'delete', block_id: 'c' },
    ]))

    expect(preview?.map(({ id, content, position }) => ({ id, content, position }))).toEqual([
      { id: 'b', content: 'B2', position: 0 },
      { id: 'proposal:insert:1', content: 'X', position: 1 },
      { id: 'a', content: 'A', position: 2 },
    ])
  })

  it('returns null when an operation references a missing block', () => {
    expect(previewDocumentProposal(base, proposal([
      { op: 'delete', block_id: 'missing' },
    ]))).toBeNull()
  })

  it('identifies only document operations that settle block content or existence', () => {
    const settled = documentProposalSettledBlockIds(proposal([
      { op: 'update', block_id: 'a', actor_id: 'actor', content: 'A2' },
      { op: 'insert_after', after_block_id: 'b', actor_id: 'actor', content: 'X' },
      { op: 'move_after', block_id: 'b', after_block_id: 'c' },
      { op: 'delete', block_id: 'c' },
    ]))

    expect([...settled]).toEqual(['a', 'c'])
  })
})

describe('previewBlockProposals', () => {
  it('replaces only selected block slots while preserving document order', () => {
    const base = [
      { id: 'a', content: 'A', position: 0, actor_id: 'human' },
      { id: 'b', content: 'B', position: 1, actor_id: 'human' },
      { id: 'c', content: 'C', position: 2, actor_id: 'human' },
    ]

    expect(
      previewBlockProposals(base, [
        {
          scope: 'block',
          block_id: 'b',
          content: 'B proposed',
          actor_id: 'ai',
        },
      ]),
    ).toEqual([
      base[0],
      { ...base[1], content: 'B proposed', actor_id: 'ai' },
      base[2],
    ])
  })

  it('ignores proposals outside a block slot', () => {
    const base = [{ id: 'a', content: 'A', position: 0 }]
    expect(
      previewBlockProposals(base, [
        { scope: 'title', block_id: null, content: 'New title', actor_id: 'ai' },
      ]),
    ).toEqual(base)
  })
})

describe('previewProposalSelection', () => {
  it('shows an inserted section and selected block rewrites together', () => {
    const documentChange = proposal([
      { op: 'insert_after', after_block_id: 'c', actor_id: 'document-ai', content: 'D' },
    ])

    const preview = previewProposalSelection(base, documentChange, [
      { scope: 'block', block_id: 'b', content: 'B2', actor_id: 'block-ai' },
      { scope: 'block', block_id: 'c', content: 'C2', actor_id: 'block-ai' },
    ])

    expect(preview?.map(({ id, content, actor_id }) => ({ id, content, actor_id }))).toEqual([
      { id: 'a', content: 'A', actor_id: undefined },
      { id: 'b', content: 'B2', actor_id: 'block-ai' },
      { id: 'c', content: 'C2', actor_id: 'block-ai' },
      { id: 'proposal:insert:0', content: 'D', actor_id: 'document-ai' },
    ])
  })
})
