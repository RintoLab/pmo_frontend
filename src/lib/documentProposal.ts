import { computeDocDiff } from '@/lib/docDiff'
import type { BlockProposal, DocBlock, DocDiff } from '@/types/docs'

/** 预览只需要固定载荷，不需要那条提案的状态。 */
export type PreviewProposal = Pick<
  BlockProposal,
  'id' | 'scope' | 'operation' | 'block_id' | 'after_block_id' | 'content' | 'actor_id'
> &
  Partial<Pick<BlockProposal, 'run_id' | 'run_ordinal' | 'status'>>

function indexOfBlock(blocks: readonly DocBlock[], blockId: string | null): number {
  if (blockId === null) return -1
  return blocks.findIndex((block) => block.id === blockId)
}

function insertionIndex(blocks: readonly DocBlock[], afterBlockId: string | null): number {
  if (afterBlockId === null) return 0
  const index = indexOfBlock(blocks, afterBlockId)
  return index < 0 ? -1 : index + 1
}

/**
 * 按发布时的顺序排：先改文字，再挪位置，再插入，最后删。
 *
 * 锚点说的是**结果文档**里的位置，不是改之前的位置，所以一段必须先挪到位，才
 * 能往它后面挂东西 —— 否则挂在它原来待的地方就留在原地了。删排在最后，是为了
 * 让锚在这次同时被删掉的那一段上的插入仍然落在它被审阅时的位置。
 *
 * 这套顺序必须和服务端一致，否则预览给人看的是一份不会发生的文档。
 */
const ORDER: Record<string, number> = { update: 0, move: 1, insert: 2, delete: 3 }

function ordered(proposals: readonly PreviewProposal[]): PreviewProposal[] {
  return [...proposals]
    .map((proposal, index) => ({ proposal, index }))
    .sort((left, right) => {
      const byOperation = ORDER[left.proposal.operation] - ORDER[right.proposal.operation]
      if (byOperation !== 0) return byOperation
      if (left.proposal.operation === 'insert') {
        const byRun = (left.proposal.run_id ?? '').localeCompare(right.proposal.run_id ?? '')
        if (byRun !== 0) return byRun
        const byOrdinal = (left.proposal.run_ordinal ?? 0) - (right.proposal.run_ordinal ?? 0)
        if (byOrdinal !== 0) return byOrdinal
      }
      return left.index - right.index
    })
    .map((entry) => entry.proposal)
}

/**
 * 一条插入实际要挂在哪 —— 同一个 run 里排在它前面、而且确实会在那儿的那一条。
 *
 * 一个 run 的成员都记着这个空隙本身，不是彼此，所以「只要第一条和第三条」才有
 * 意义。这一步把顺序补回来：第三条挂到第一条后面，中间那条缺席也不影响。
 */
function insertionAnchor(
  proposal: PreviewProposal,
  blocks: readonly DocBlock[],
  selected: readonly PreviewProposal[],
): string | null {
  if (!proposal.run_id) return proposal.after_block_id

  const placed = new Set(
    selected
      .filter((other) => other.operation === 'insert' || other.operation === 'move')
      .map((other) => other.block_id),
  )

  const siblings = selected
    .filter(
      (other) =>
        other.run_id === proposal.run_id &&
        other.id !== proposal.id &&
        (other.run_ordinal ?? 0) < (proposal.run_ordinal ?? 0) &&
        (indexOfBlock(blocks, other.block_id) >= 0 || placed.has(other.block_id)),
    )
    .sort((left, right) => (left.run_ordinal ?? 0) - (right.run_ordinal ?? 0))

  const nearest = siblings.at(-1)
  return nearest?.block_id ?? proposal.after_block_id
}

/**
 * 把选中的这些改动叠到正文上，得到发布之后的文档。
 *
 * 任何一条落不下去就返回 null：给人看一份「一半应用」的预览，比不给预览更糟。
 */
export function previewProposalSelection(
  baseBlocks: readonly DocBlock[],
  proposals: readonly PreviewProposal[],
): DocBlock[] | null {
  const body = proposals.filter((proposal) => proposal.scope === 'block')
  const result = baseBlocks.map((block) => ({ ...block }))

  for (const proposal of ordered(body)) {
    if (!apply(result, proposal, body)) return null
  }

  return result.map((block, position) => ({ ...block, position }))
}

function apply(
  blocks: DocBlock[],
  proposal: PreviewProposal,
  selected: readonly PreviewProposal[],
): boolean {
  switch (proposal.operation) {
    case 'update': {
      const index = indexOfBlock(blocks, proposal.block_id)
      if (index < 0 || proposal.content === null) return false
      blocks[index] = {
        ...blocks[index],
        actor_id: proposal.actor_id,
        content: proposal.content,
      }
      return true
    }
    case 'insert': {
      // 插入的 block id 在提案时就分配好了，所以人审阅、讨论和最终发布说的
      // 是同一段，而不是提交时才冒出来的新东西。
      if (!proposal.block_id || proposal.content === null) return false
      const index = insertionIndex(blocks, insertionAnchor(proposal, blocks, selected))
      if (index < 0) return false
      blocks.splice(index, 0, {
        id: proposal.block_id,
        actor_id: proposal.actor_id,
        content: proposal.content,
        position: index,
      })
      return true
    }
    case 'move': {
      if (!proposal.block_id || proposal.block_id === proposal.after_block_id) return false
      const currentIndex = indexOfBlock(blocks, proposal.block_id)
      if (currentIndex < 0) return false
      const [block] = blocks.splice(currentIndex, 1)
      const nextIndex = insertionIndex(blocks, proposal.after_block_id)
      if (nextIndex < 0) {
        blocks.splice(currentIndex, 0, block)
        return false
      }
      blocks.splice(nextIndex, 0, block)
      return true
    }
    case 'delete': {
      const index = indexOfBlock(blocks, proposal.block_id)
      if (index < 0) return false
      blocks.splice(index, 1)
      return true
    }
  }
}

/** 这次选择会把文档改成什么样，作为一份 diff。 */
export function proposalSelectionDiff(
  baseBlocks: readonly DocBlock[],
  proposals: readonly PreviewProposal[],
): DocDiff | null {
  const preview = previewProposalSelection(baseBlocks, proposals)
  if (!preview) return null
  return {
    from: 0,
    to: 1,
    changes: computeDocDiff([...baseBlocks], preview),
  }
}

/** 单独一条提案对当前正文的 diff —— 引用页和候选对比用的就是这个。 */
export function proposalDiff(
  baseBlocks: readonly DocBlock[],
  proposal: PreviewProposal,
): DocDiff | null {
  return proposalSelectionDiff(baseBlocks, [proposal])
}
