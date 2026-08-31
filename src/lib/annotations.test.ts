import { describe, expect, it } from 'vitest'
import {
  annotationBucket,
  annotationIdsFromMark,
  annotationMarkClass,
  anchorsFromSelection,
  blockIdsFromSelection,
  focusQuote,
  groupByBlockId,
  hasLocatableSelection,
  hasPartialStaleAnchors,
  joinedSelectedText,
  normalizeSelectionText,
  orderBlockIds,
  orderDrafts,
  partitionAnnotations,
  pickMarkKind,
  sortByDocumentOrder,
  truncateQuote,
} from './annotations'
import type { Annotation } from '@/types/docs'

function ann(partial: Partial<Annotation> & Pick<Annotation, 'id'>): Annotation {
  return {
    document_id: 'd1',
    actor_id: 'h1',
    actor_kind: 'human',
    actor_name: '我',
    kind: 'comment',
    body: 'body',
    content: 'body',
    block_id: null,
    block_text: null,
    selected_text: null,
    confirmed_at: null,
    confirmed_by_revision_id: null,
    anchors: [],
    replies: [],
    inserted_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...partial,
  }
}

describe('annotationBucket / partitionAnnotations', () => {
  it('maps directly to the two confirmation facts', () => {
    expect(annotationBucket(ann({ id: '1' }))).toBe('unconfirmed')
    expect(
      annotationBucket(
        ann({ id: '2', confirmed_at: '2026-01-02T00:00:00Z' }),
      ),
    ).toBe('confirmed')
  })

  it('partitions into only unconfirmed and confirmed buckets', () => {
    const list = [
      ann({ id: 'a' }),
      ann({ id: 'b', confirmed_at: '2026-01-02T00:00:00Z' }),
      ann({ id: 'c' }),
    ]
    const partitioned = partitionAnnotations(list)
    expect(partitioned.unconfirmed.map((item) => item.id)).toEqual(['a', 'c'])
    expect(partitioned.confirmed.map((item) => item.id)).toEqual(['b'])
  })
})

describe('hasPartialStaleAnchors', () => {
  it('returns false for zero/all stale/all live and true for a mixture', () => {
    expect(hasPartialStaleAnchors(ann({ id: '1', anchors: [] }))).toBe(false)
    expect(
      hasPartialStaleAnchors(
        ann({
          id: '2',
          anchors: [
            {
              block_id: 'b1',
              anchor_quote: 'x',
              selected_text: 'x',
              position: 0,
              stale: true,
            },
          ],
        }),
      ),
    ).toBe(false)
    expect(
      hasPartialStaleAnchors(
        ann({
          id: '3',
          anchors: [
            {
              block_id: 'b1',
              anchor_quote: 'x',
              selected_text: null,
              position: 0,
              stale: true,
            },
            {
              block_id: 'b2',
              anchor_quote: 'y',
              selected_text: 'y',
              position: 1,
              stale: false,
            },
          ],
        }),
      ),
    ).toBe(true)
  })
})

describe('sortByDocumentOrder', () => {
  const BLOCKS = ['b0', 'b1', 'b2', 'b3']

  function at(
    id: string,
    block_id: string,
    opts: {
      selected_text?: string | null
      anchor_quote?: string
      inserted_at?: string
    } = {},
  ) {
    return ann({
      id,
      inserted_at: opts.inserted_at ?? '2026-01-01T00:00:00Z',
      anchors: [
        {
          block_id,
          anchor_quote: opts.anchor_quote ?? 'alpha beta gamma',
          selected_text:
            opts.selected_text === undefined ? null : opts.selected_text,
          position: 0,
          stale: false,
        },
      ],
    })
  }

  const ids = (list: Annotation[]) => list.map((a) => a.id)

  it('orders by block position in the document, not by insertion time', () => {
    const list = [at('c', 'b2'), at('a', 'b0'), at('d', 'b3'), at('b', 'b1')]
    expect(ids(sortByDocumentOrder(list, BLOCKS))).toEqual(['a', 'b', 'c', 'd'])
  })

  it('orders within one block by where the quote sits in the paragraph', () => {
    const quote = 'alpha beta gamma'
    const list = [
      at('gamma', 'b1', { selected_text: 'gamma', anchor_quote: quote }),
      at('alpha', 'b1', { selected_text: 'alpha', anchor_quote: quote }),
      at('beta', 'b1', { selected_text: 'beta', anchor_quote: quote }),
    ]
    expect(ids(sortByDocumentOrder(list, BLOCKS))).toEqual([
      'alpha',
      'beta',
      'gamma',
    ])
  })

  it('puts a whole-block annotation before the selections inside that block', () => {
    const list = [
      at('sel', 'b1', { selected_text: 'alpha' }),
      at('block', 'b1'),
    ]
    expect(ids(sortByDocumentOrder(list, BLOCKS))).toEqual(['block', 'sel'])
  })

  it('uses the topmost anchor for a multi-anchor annotation', () => {
    const multi = ann({
      id: 'multi',
      anchors: [
        { block_id: 'b3', anchor_quote: 'q', selected_text: null, position: 0, stale: false },
        { block_id: 'b0', anchor_quote: 'q', selected_text: null, position: 1, stale: false },
      ],
    })
    expect(ids(sortByDocumentOrder([at('b1', 'b1'), multi], BLOCKS))).toEqual([
      'multi',
      'b1',
    ])
  })

  it('keeps annotations whose block is gone, parked at the end', () => {
    const list = [at('orphan', 'removed-block'), at('a', 'b0')]
    expect(ids(sortByDocumentOrder(list, BLOCKS))).toEqual(['a', 'orphan'])
  })

  it('falls back to inserted_at then id so the order is stable', () => {
    const list = [
      at('z', 'b1', { inserted_at: '2026-01-02T00:00:00Z' }),
      at('y', 'b1', { inserted_at: '2026-01-01T00:00:00Z' }),
      at('x', 'b1', { inserted_at: '2026-01-01T00:00:00Z' }),
    ]
    expect(ids(sortByDocumentOrder(list, BLOCKS))).toEqual(['x', 'y', 'z'])
    // 同一批输入重排两次结果一致
    const once = sortByDocumentOrder(list, BLOCKS)
    expect(ids(sortByDocumentOrder(once, BLOCKS))).toEqual(ids(once))
  })

  it('does not mutate the input and tolerates an empty block list', () => {
    const list = [at('b', 'b1'), at('a', 'b0')]
    const snapshot = ids(list)
    expect(ids(sortByDocumentOrder(list, []))).toEqual(['a', 'b']) // 全不可定位 → 按 id 兜底
    expect(ids(list)).toEqual(snapshot)
  })
})

describe('hasLocatableSelection', () => {
  function anchor(partial: Partial<Annotation['anchors'][number]> = {}) {
    return {
      block_id: 'b1',
      anchor_quote: 'block text',
      selected_text: 'a phrase',
      position: 0,
      stale: false,
      ...partial,
    }
  }

  it('is true only when some anchor still points at real text', () => {
    expect(hasLocatableSelection(ann({ id: '1', anchors: [anchor()] }))).toBe(true)
  })

  it('is false for AI 整段锚定 (selected_text 为 null)', () => {
    expect(
      hasLocatableSelection(ann({ id: '2', anchors: [anchor({ selected_text: null })] })),
    ).toBe(false)
  })

  it('is false when the quote no longer matches the block', () => {
    expect(
      hasLocatableSelection(ann({ id: '3', anchors: [anchor({ stale: true })] })),
    ).toBe(false)
  })

  it('treats whitespace-only selected_text as not locatable', () => {
    expect(
      hasLocatableSelection(ann({ id: '4', anchors: [anchor({ selected_text: '  ' })] })),
    ).toBe(false)
  })

  it('is true when a live anchor sits alongside a stale/block-level one', () => {
    expect(
      hasLocatableSelection(
        ann({
          id: '5',
          anchors: [
            anchor({ block_id: 'b1', selected_text: null }),
            anchor({ block_id: 'b2', stale: true }),
            anchor({ block_id: 'b3' }),
          ],
        }),
      ),
    ).toBe(true)
  })

  it('is false for no anchors or no annotation', () => {
    expect(hasLocatableSelection(ann({ id: '6', anchors: [] }))).toBe(false)
    expect(hasLocatableSelection(undefined)).toBe(false)
    expect(hasLocatableSelection(null)).toBe(false)
  })
})

describe('focusQuote / joinedSelectedText', () => {
  it('prefers selected text, then block text, then document scope', () => {
    expect(focusQuote(ann({ id: 'd', anchors: [] })).kind).toBe('doc')
    expect(
      focusQuote(
        ann({
          id: 's',
          anchors: [
            {
              block_id: 'b1',
              anchor_quote: '整段很长的内容',
              selected_text: '重点这句',
              position: 0,
              stale: false,
            },
          ],
        }),
      ),
    ).toEqual({ text: '重点这句', kind: 'selected', stale: false })
    expect(
      focusQuote(
        ann({
          id: 'b',
          anchors: [
            {
              block_id: 'b1',
              anchor_quote: '整段',
              selected_text: null,
              position: 0,
              stale: false,
            },
          ],
        }),
      ).kind,
    ).toBe('block')
  })

  it('joins selected text from multiple anchors', () => {
    const annotation = ann({
      id: 'm',
      anchors: [
        {
          block_id: 'b1',
          anchor_quote: 'A',
          selected_text: 'foo',
          position: 0,
          stale: false,
        },
        {
          block_id: 'b2',
          anchor_quote: 'B',
          selected_text: 'bar',
          position: 1,
          stale: false,
        },
      ],
    })
    expect(joinedSelectedText(annotation)).toBe('foo … bar')
  })
})

describe('groupByBlockId', () => {
  it('skips stale anchors and supports multiple live anchors', () => {
    const annotation = ann({
      id: 'a1',
      anchors: [
        {
          block_id: 'b1',
          anchor_quote: 'x',
          selected_text: 'x',
          position: 0,
          stale: false,
        },
        {
          block_id: 'b2',
          anchor_quote: 'y',
          selected_text: null,
          position: 1,
          stale: true,
        },
        {
          block_id: 'b3',
          anchor_quote: 'z',
          selected_text: 'z',
          position: 2,
          stale: false,
        },
      ],
    })
    const map = groupByBlockId([annotation])
    expect(map.get('b1')?.map((item) => item.id)).toEqual(['a1'])
    expect(map.has('b2')).toBe(false)
    expect(map.get('b3')?.map((item) => item.id)).toEqual(['a1'])
  })
})

describe('order and normalization helpers', () => {
  it('orders ids and drafts by document order', () => {
    expect(orderBlockIds(['c', 'a'], ['a', 'b', 'c', 'd'])).toEqual(['a', 'c'])
    expect(
      orderDrafts(
        [
          { block_id: 'c', selected_text: 'c' },
          { block_id: 'a', selected_text: 'a' },
        ],
        ['a', 'b', 'c'],
      ),
    ).toEqual([
      { block_id: 'a', selected_text: 'a' },
      { block_id: 'c', selected_text: 'c' },
    ])
  })

  it('truncates and normalizes whitespace', () => {
    expect(truncateQuote('short')).toBe('short')
    expect(truncateQuote('x'.repeat(100), 20).endsWith('…')).toBe(true)
    expect(normalizeSelectionText('  a   b\n c  ')).toBe('a b c')
  })
})

describe('selection helpers', () => {
  it('returns no anchors without a selection', () => {
    const root = { querySelectorAll: () => [] } as unknown as ParentNode
    expect(blockIdsFromSelection(root, null)).toEqual([])
    expect(anchorsFromSelection(root, null)).toEqual([])
  })
})

describe('annotation mark helpers', () => {
  it('combines kind and tone classes', () => {
    expect(annotationMarkClass('agree', 'focus')).toBe(
      'doc-ann-mark doc-ann-mark--agree',
    )
    expect(annotationMarkClass('remove', 'idle')).toBe(
      'doc-ann-mark doc-ann-mark--remove doc-ann-mark--idle',
    )
    expect(annotationMarkClass('disagree', 'preview')).toContain(
      'doc-ann-mark--disagree',
    )
  })

  it('picks the strongest idle mark kind', () => {
    expect(pickMarkKind(['agree', 'comment'])).toBe('comment')
    expect(pickMarkKind(['agree', 'disagree', 'comment'])).toBe('disagree')
    expect(pickMarkKind(['comment', 'remove', 'disagree'])).toBe('remove')
  })

  it('reads one or many annotation ids from a mark', () => {
    const single = { dataset: { annId: 'a1' } } as unknown as HTMLElement
    expect(annotationIdsFromMark(single)).toEqual(['a1'])

    const multi = {
      dataset: { annId: 'a1', annIds: 'a1,a2,a3' },
    } as unknown as HTMLElement
    expect(annotationIdsFromMark(multi)).toEqual(['a1', 'a2', 'a3'])
  })
})
