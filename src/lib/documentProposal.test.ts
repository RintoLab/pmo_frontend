import { describe, expect, it } from 'vitest'
import {
  previewProposalSelection,
  proposalDiff,
  type PreviewProposal,
} from '@/lib/documentProposal'
import type { DocBlock } from '@/types/docs'

function blocks(contents: readonly string[]): DocBlock[] {
  return contents.map((content, position) => ({
    id: `b${position}`,
    actor_id: 'actor',
    content,
    position,
  }))
}

function proposal(fields: Partial<PreviewProposal> & { operation: PreviewProposal['operation'] }): PreviewProposal {
  return {
    id: `p-${fields.operation}-${fields.block_id ?? 'x'}`,
    scope: 'block',
    block_id: null,
    after_block_id: null,
    content: null,
    actor_id: 'actor',
    ...fields,
  }
}

describe('previewProposalSelection', () => {
  it('rewrites a paragraph in place', () => {
    const result = previewProposalSelection(
      blocks(['One', 'Two']),
      [proposal({ operation: 'update', block_id: 'b0', content: 'One, tighter' })],
    )

    expect(result?.map((block) => block.content)).toEqual(['One, tighter', 'Two'])
    expect(result?.map((block) => block.id)).toEqual(['b0', 'b1'])
  })

  it('gives an insertion the id it was proposed with', () => {
    const result = previewProposalSelection(
      blocks(['One']),
      [proposal({ operation: 'insert', block_id: 'new-1', after_block_id: 'b0', content: 'Two' })],
    )

    // 预览里的那一段和最终落地的那一段是同一个 block —— 人讨论的就是它。
    expect(result?.map((block) => block.id)).toEqual(['b0', 'new-1'])
  })

  it('moves a paragraph before hanging anything off it', () => {
    const result = previewProposalSelection(blocks(['One', 'Two']), [
      proposal({ operation: 'insert', block_id: 'new-1', after_block_id: 'b1', content: 'Three' }),
      proposal({ operation: 'move', block_id: 'b0', after_block_id: 'b1' }),
    ])

    // 锚点说的是**结果文档**里的位置：新段要跟在 b1 后面，而 b0 已经挪到那儿了。
    expect(result?.map((block) => block.content)).toEqual(['Two', 'Three', 'One'])
  })

  it('lets an insertion anchored on a removed paragraph still land', () => {
    const result = previewProposalSelection(blocks(['One', 'Two']), [
      proposal({ operation: 'delete', block_id: 'b0' }),
      proposal({ operation: 'insert', block_id: 'new-1', after_block_id: 'b0', content: 'Between' }),
    ])

    expect(result?.map((block) => block.content)).toEqual(['Between', 'Two'])
  })

  it('keeps a run in written order however it is taken apart', () => {
    const run = 'run-1'
    const members = ['Two', 'Three', 'Four'].map((content, index) =>
      proposal({
        operation: 'insert',
        block_id: `new-${index}`,
        after_block_id: 'b0',
        content,
        run_id: run,
        run_ordinal: index,
      }),
    )

    // 只要第一条和第三条：第三条跟在第一条后面，而不是掉到它前面去。
    expect(
      previewProposalSelection(blocks(['One']), [members[0], members[2]])?.map(
        (block) => block.content,
      ),
    ).toEqual(['One', 'Two', 'Four'])

    // 只要中间那条：前面没有兄弟在场，就回到这个 run 起点的锚。
    expect(
      previewProposalSelection(blocks(['One']), [members[1]])?.map((block) => block.content),
    ).toEqual(['One', 'Three'])
  })

  it('refuses rather than showing half of a selection', () => {
    expect(
      previewProposalSelection(
        blocks(['One']),
        [proposal({ operation: 'update', block_id: 'missing', content: 'Nowhere' })],
      ),
    ).toBeNull()
  })

  it('leaves a title proposal to the header, not the body', () => {
    const result = previewProposalSelection(blocks(['One']), [
      proposal({ operation: 'update', scope: 'title', content: 'A better name' }),
    ])

    expect(result?.map((block) => block.content)).toEqual(['One'])
  })
})

describe('proposalDiff', () => {
  it('describes one proposal against the body it was written for', () => {
    const diff = proposalDiff(
      blocks(['One', 'Two']),
      proposal({ operation: 'delete', block_id: 'b1' }),
    )

    expect(diff?.changes.filter((change) => change.change !== 'unchanged')).toEqual([
      expect.objectContaining({ block_id: 'b1', change: 'removed' }),
    ])
  })
})
