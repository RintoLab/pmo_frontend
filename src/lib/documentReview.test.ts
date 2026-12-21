import { describe, expect, it } from 'vitest'
import { blockDiffPresentation, conflictsInSelection, discussionIsHistorical,
  documentContentUpdate, proposalsAtBlocks, renderedSourceSelection, revisionQuoteTargets, selectionForQuote, textareaSelection } from '@/lib/documentReview'
import type { Annotation, ReviewProposal, WorkingCopy } from '@/types/docs'

describe('net changes and stable discussion anchors', () => {
  it('puts changed spans into the full Markdown block without losing unchanged text or list syntax', () => {
    const result = blockDiffPresentation('服务日志保留 7 天，到期自动清理。', '服务日志保留 60 天，到期自动清理。\n\n- 前 7 天支持在线检索。')
    const inline = result.inline!
    expect(inline.text).toContain('服务日志保留')
    expect(inline.text).toContain('到期自动清理。\n\n- 前 7 天支持在线检索。')
    expect(inline.highlights.map(({ start, end, change }) => [inline.text.slice(start, end), change]))
      .toEqual([['7', 'del'], ['60', 'add'], ['\n\n- 前 7 天支持在线检索。', 'add']])
  })

  it('does not merge incompatible Markdown structure into synthetic syntax', () => {
    const result = blockDiffPresentation('**保留**', '~~保留~~')
    expect(result.inline).toBeNull()
    expect(result.before.text).toBe('**保留**')
    expect(result.after.highlights).not.toHaveLength(0)
  })

  it('uses the base gap for an inserted run and conflicts only if both explicit choices are selected', () => {
    const prop = (id: string, fields: Partial<ReviewProposal>) => ({
      id, operation: 'update', conflicting_proposal_ids: [], block_id: 'A', ...fields,
    }) as ReviewProposal
    const update = prop('update', { conflicting_proposal_ids: ['alternative'] })
    const alternative = prop('alternative', { conflicting_proposal_ids: ['update'] })
    const insert = prop('insert', { block_id: 'C', operation: 'insert', after_block_id: 'B', anchors: ['B', 'A', null] })
    const title = prop('title', { operation: 'title', block_id: null })
    const proposals = [update, alternative, insert, title]
    expect(proposalsAtBlocks([{ id: 'A', content: '', position: 0 }], proposals).get('A')).toEqual([update, alternative, insert])
    expect(conflictsInSelection(proposals, new Set(['update', 'title']))).toEqual([])
    expect(conflictsInSelection(proposals, new Set(['update', 'alternative']))).toEqual([update, alternative])
  })

  it('uses byte offsets and refuses ambiguous quotes instead of drifting', () => {
    expect(selectionForQuote('甲😀乙', '😀乙')).toEqual({ start: 3, end: 10 })
    expect(selectionForQuote('甲乙甲', '甲')).toBeUndefined()
  })

  it('anchors the second occurrence from its positional selection, not its text alone', () => {
    const source = '甲🙂甲🙂'
    const expected = { start: 7, end: 14, quote: '甲🙂' }
    expect(renderedSourceSelection(source, source, 3, 6)).toEqual(expected)
    expect(textareaSelection(source, 3, 6)).toEqual(expected)
    expect(textareaSelection(source, 3, 5)).toBeUndefined()
    expect(renderedSourceSelection(`**${source}**`, source, 3, 6)).toBeUndefined()
    expect(textareaSelection(`**${source}**`, 5, 8)).toEqual({ start: 9, end: 16, quote: '甲🙂' })
  })

  it('requires original-source reselection when Markdown obscures the rendered offsets', () => {
    // The visible `ab` is split by emphasis; the only contiguous `ab` in the
    // source belongs to the link destination, which is not what was selected.
    expect(renderedSourceSelection('a**b** [link](https://example.org/ab)', 'ab link', 0, 2)).toBeUndefined()
    expect(renderedSourceSelection('**unique**', 'unique', 0, 6)).toBeUndefined()
  })

  it('maps proven newline normalization to the original bytes and quote', () => {
    expect(renderedSourceSelection('甲\r\n🙂', '甲\n🙂', 1, 4)).toEqual({ start: 3, end: 9, quote: '\r\n🙂' })
  })

  it('returns verbatim original CRLF bytes and rejects offsets past the textarea', () => {
    expect(textareaSelection('甲\r\n🙂', 1, 4)).toEqual({ start: 3, end: 9, quote: '\r\n🙂' })
    expect(textareaSelection('甲\r\n🙂', 1, 5)).toBeUndefined()
  })

  it('keeps each block of a confirmed cross-block selection as an independent exact anchor', () => {
    const a = { block_id: 'A', selection: renderedSourceSelection('甲🙂甲🙂', '甲🙂甲🙂', 3, 6) }
    const b = { block_id: 'B', selection: renderedSourceSelection('雪景', '雪景', 0, 1) }
    expect(revisionQuoteTargets('H', [a, b])).toEqual([
      { revision_id: 'H', block_id: 'A', selection: { start: 7, end: 14, quote: '甲🙂' } },
      { revision_id: 'H', block_id: 'B', selection: { start: 0, end: 3, quote: '雪' } },
    ])
    expect(revisionQuoteTargets('H', [a, { ...b, selection: undefined }])).toBeNull()
  })

  it('keeps old proposal discussions separate even when block and actor are the same', () => {
    const current = new Set(['newer'])
    const ann = (revision_id?: string, proposal_id?: string) => ({ revision_id, proposal_id }) as Annotation
    expect(discussionIsHistorical(ann('v2', 'older'), 'v2', current)).toBe(true)
    expect(discussionIsHistorical(ann('v2', 'newer'), 'v2', current)).toBe(false)
    expect(discussionIsHistorical(ann('v1'), 'v2', current)).toBe(true)
    expect(discussionIsHistorical(ann('v2'), 'v2', current)).toBe(false)
    expect(discussionIsHistorical(ann(), 'v2', current)).toBe(true)
  })

  it('edits existing IDs and preserves operation order using stable anchors', () => {
    const [a, b, c, d] = ['A', 'B', 'C', 'D'].map((x) => ({ block_id: x, content: x }))
    const copy = { base_revision_id: 'r', title: 'Title', version: 5, blocks: [a, b, c] } as WorkingCopy
    expect(documentContentUpdate(copy, 'Changed', [c, d, { ...a, content: 'updated' }], ['pending-id'])).toEqual({
      base_revision_id: 'r', working_copy_version: 5, title: 'Changed',
      resolve_pending_ids: ['pending-id'],
      block_ops: [
        { op: 'delete', block_id: 'B' },
        { op: 'move_after', block_id: 'C', after_block_id: null },
        { op: 'insert_after', block_id: 'D', after_block_id: 'C', content: 'D' },
        { op: 'update', block_id: 'A', content: 'updated' },
      ],
    })
    expect(documentContentUpdate(copy, copy.title, copy.blocks, [])).toEqual({ base_revision_id: 'r', working_copy_version: 5 })
  })
})
