import { describe, expect, it } from 'vitest'
import {
  annotationBucket,
  annotationIdsFromMark,
  annotationMarkClass,
  anchorsFromSelection,
  blockIdsFromSelection,
  focusQuote,
  groupByBlockId,
  hasPartialStaleAnchors,
  joinedSelectedText,
  normalizeSelectionText,
  orderBlockIds,
  orderDrafts,
  partitionAnnotations,
  pickMarkKind,
  truncateQuote,
} from './annotations'
import type { Annotation } from '@/types/docs'

function ann(partial: Partial<Annotation> & Pick<Annotation, 'id' | 'status'>): Annotation {
  return {
    document_id: 'd1',
    review_round_id: null,
    actor_id: 'h1',
    actor_kind: 'human',
    actor_name: '我',
    anchor_version: 1,
    kind: 'comment',
    body: 'body',
    addressed_note: null,
    addressed_in_version: null,
    resolved_at: null,
    anchors: [],
    replies: [],
    inserted_at: '2026-01-01T00:00:00Z',
    ...partial,
  }
}

describe('annotationBucket / partitionAnnotations', () => {
  it('open → active；addressed → collapsed；resolved/obsolete/swept → hidden', () => {
    const closed = new Set<string>()
    expect(annotationBucket(ann({ id: '1', status: 'open' }), closed)).toBe('active')
    expect(annotationBucket(ann({ id: '2', status: 'addressed' }), closed)).toBe('collapsed')
    expect(annotationBucket(ann({ id: '3', status: 'resolved' }), closed)).toBe('hidden')
    expect(annotationBucket(ann({ id: '4', status: 'obsolete' }), closed)).toBe('hidden')
    expect(annotationBucket(ann({ id: '5', status: 'swept' }), closed)).toBe('hidden')
  })

  it('已关闭轮次的 open 批注默认折叠', () => {
    const closed = new Set(['r-closed'])
    expect(
      annotationBucket(
        ann({ id: '1', status: 'open', review_round_id: 'r-closed' }),
        closed,
      ),
    ).toBe('collapsed')
    expect(
      annotationBucket(
        ann({ id: '2', status: 'open', review_round_id: 'r-open' }),
        closed,
      ),
    ).toBe('active')
  })

  it('partition 三类互斥且保序', () => {
    const list = [
      ann({ id: 'a', status: 'open' }),
      ann({ id: 'b', status: 'addressed' }),
      ann({ id: 'c', status: 'resolved' }),
      ann({ id: 'd', status: 'open' }),
    ]
    const p = partitionAnnotations(list, new Set())
    expect(p.active.map((x) => x.id)).toEqual(['a', 'd'])
    expect(p.collapsed.map((x) => x.id)).toEqual(['b'])
    expect(p.hidden.map((x) => x.id)).toEqual(['c'])
  })
})

describe('hasPartialStaleAnchors', () => {
  it('零锚点 / 全 stale / 全 live → false；部分 stale → true', () => {
    expect(hasPartialStaleAnchors(ann({ id: '1', status: 'open', anchors: [] }))).toBe(false)
    expect(
      hasPartialStaleAnchors(
        ann({
          id: '2',
          status: 'obsolete',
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
          status: 'open',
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

describe('focusQuote / joinedSelectedText', () => {
  it('优先划选焦点，否则整段，否则文档级', () => {
    expect(focusQuote(ann({ id: 'd', status: 'open', anchors: [] })).kind).toBe('doc')
    expect(
      focusQuote(
        ann({
          id: 's',
          status: 'open',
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
          status: 'open',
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

  it('拼接多锚点划选', () => {
    const a = ann({
      id: 'm',
      status: 'open',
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
    expect(joinedSelectedText(a)).toBe('foo … bar')
  })
})

describe('groupByBlockId', () => {
  it('跳过 stale 锚点，同一批注可挂多个 block', () => {
    const a = ann({
      id: 'a1',
      status: 'open',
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
    const map = groupByBlockId([a])
    expect(map.get('b1')?.map((x) => x.id)).toEqual(['a1'])
    expect(map.has('b2')).toBe(false)
    expect(map.get('b3')?.map((x) => x.id)).toEqual(['a1'])
  })
})

describe('orderBlockIds / orderDrafts / truncateQuote / normalize', () => {
  it('按正文顺序重排', () => {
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

  it('截断与归一化空白', () => {
    expect(truncateQuote('short')).toBe('short')
    expect(truncateQuote('x'.repeat(100), 20).endsWith('…')).toBe(true)
    expect(normalizeSelectionText('  a   b\n c  ')).toBe('a b c')
  })
})

describe('blockIdsFromSelection / anchorsFromSelection', () => {
  it('无选区返回空', () => {
    const root = { querySelectorAll: () => [] } as unknown as ParentNode
    expect(blockIdsFromSelection(root, null)).toEqual([])
    expect(anchorsFromSelection(root, null)).toEqual([])
  })
})

describe('annotationMarkClass', () => {
  it('kind + tone 组合 class',
    () => {
      expect(annotationMarkClass('agree', 'focus')).toBe(
        'doc-ann-mark doc-ann-mark--agree',
      )
      expect(annotationMarkClass('remove', 'idle')).toBe(
        'doc-ann-mark doc-ann-mark--remove doc-ann-mark--idle',
      )
      expect(annotationMarkClass('disagree', 'preview')).toContain(
        'doc-ann-mark--disagree',
      )
    },
  )
})

describe('pickMarkKind / annotationIdsFromMark', () => {
  it('idle 多 kind 取更强形态', () => {
    expect(pickMarkKind(['agree', 'comment'])).toBe('comment')
    expect(pickMarkKind(['agree', 'disagree', 'comment'])).toBe('disagree')
    expect(pickMarkKind(['comment', 'remove', 'disagree'])).toBe('remove')
  })

  it('从 mark 数据集解析单/多 id', () => {
    const single = { dataset: { annId: 'a1' } } as unknown as HTMLElement
    expect(annotationIdsFromMark(single)).toEqual(['a1'])

    const multi = {
      dataset: { annId: 'a1', annIds: 'a1,a2,a3' },
    } as unknown as HTMLElement
    expect(annotationIdsFromMark(multi)).toEqual(['a1', 'a2', 'a3'])
  })
})
