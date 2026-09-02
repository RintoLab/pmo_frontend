import { computeDocDiff } from '@/lib/docDiff'
import type {
  BlockProposal,
  DocBlock,
  DocDiff,
  DocumentBlockOperation,
} from '@/types/docs'

function indexOfBlock(blocks: readonly DocBlock[], blockId: string): number {
  return blocks.findIndex((block) => block.id === blockId)
}

function insertionIndex(blocks: readonly DocBlock[], afterBlockId: string | null): number {
  if (afterBlockId === null) return 0
  const index = indexOfBlock(blocks, afterBlockId)
  return index < 0 ? -1 : index + 1
}

/**
 * Replays the server-owned operation list for preview only. Inserted blocks get
 * deterministic temporary ids; the server assigns their durable ids at commit.
 */
export function previewDocumentProposal(
  baseBlocks: readonly DocBlock[],
  proposal: Pick<BlockProposal, 'id' | 'scope' | 'block_ops'>,
): DocBlock[] | null {
  if (proposal.scope !== 'document' || !proposal.block_ops) return null
  const result = baseBlocks.map((block) => ({ ...block }))

  for (const [operationIndex, operation] of proposal.block_ops.entries()) {
    if (!applyOperation(result, operation, `${proposal.id}:insert:${operationIndex}`)) {
      return null
    }
  }

  return result.map((block, position) => ({ ...block, position }))
}

/** Blocks whose text or existence is already settled by a document proposal. */
export function documentProposalSettledBlockIds(
  proposal: Pick<BlockProposal, 'scope' | 'block_ops'> | null,
): Set<string> {
  if (proposal?.scope !== 'document') return new Set()
  return new Set(
    (proposal.block_ops ?? []).flatMap((operation) =>
      operation.op === 'update' || operation.op === 'delete' ? [operation.block_id] : [],
    ),
  )
}

function applyOperation(
  blocks: DocBlock[],
  operation: DocumentBlockOperation,
  insertedBlockId: string,
): boolean {
  switch (operation.op) {
    case 'update': {
      const index = indexOfBlock(blocks, operation.block_id)
      if (index < 0) return false
      blocks[index] = {
        ...blocks[index],
        actor_id: operation.actor_id,
        content: operation.content,
      }
      return true
    }
    case 'insert_after': {
      const index = insertionIndex(blocks, operation.after_block_id)
      if (index < 0) return false
      blocks.splice(index, 0, {
        id: insertedBlockId,
        actor_id: operation.actor_id,
        content: operation.content,
        position: index,
      })
      return true
    }
    case 'move_after': {
      if (operation.block_id === operation.after_block_id) return false
      const currentIndex = indexOfBlock(blocks, operation.block_id)
      if (currentIndex < 0) return false
      const [block] = blocks.splice(currentIndex, 1)
      const nextIndex = insertionIndex(blocks, operation.after_block_id)
      if (nextIndex < 0) return false
      blocks.splice(nextIndex, 0, block)
      return true
    }
    case 'delete': {
      const index = indexOfBlock(blocks, operation.block_id)
      if (index < 0) return false
      blocks.splice(index, 1)
      return true
    }
  }
}

export function documentProposalDiff(
  baseBlocks: readonly DocBlock[],
  proposal: Pick<BlockProposal, 'id' | 'scope' | 'block_ops'>,
): DocDiff | null {
  const preview = previewDocumentProposal(baseBlocks, proposal)
  if (!preview) return null
  return {
    from: 0,
    to: 1,
    changes: computeDocDiff([...baseBlocks], preview),
  }
}

/**
 * Builds the document readers will get when the selected singleton block
 * proposals are committed. Contended slots never reach this helper: the
 * assembly UI keeps their base block until a winner has been decided.
 */
export function previewBlockProposals(
  baseBlocks: readonly DocBlock[],
  proposals: readonly Pick<BlockProposal, 'scope' | 'block_id' | 'content' | 'actor_id'>[],
): DocBlock[] {
  const byBlockId = new Map(
    proposals.flatMap((proposal) =>
      proposal.scope === 'block' && proposal.block_id ? [[proposal.block_id, proposal] as const] : [],
    ),
  )

  return baseBlocks.map((block) => {
    const proposal = byBlockId.get(block.id)
    return proposal
      ? { ...block, content: proposal.content, actor_id: proposal.actor_id }
      : { ...block }
  })
}

/** Replays the exact order used by a combined backend commit. */
export function previewProposalSelection(
  baseBlocks: readonly DocBlock[],
  documentProposal: Pick<BlockProposal, 'id' | 'scope' | 'block_ops'> | null,
  blockProposals: readonly Pick<
    BlockProposal,
    'scope' | 'block_id' | 'content' | 'actor_id'
  >[],
): DocBlock[] | null {
  const structural = documentProposal
    ? previewDocumentProposal(baseBlocks, documentProposal)
    : baseBlocks.map((block) => ({ ...block }))
  return structural ? previewBlockProposals(structural, blockProposals) : null
}
