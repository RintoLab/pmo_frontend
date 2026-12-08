import { describe, expect, it } from 'vitest'
import {
  compactInlineRefs,
  inlineRefToken,
  insertInlineRef,
  parseInlineRefs,
  removeInlineRef,
} from '@/lib/inlineRefs'

describe('inline refs', () => {
  it('parses text and reference links for rich rendering', () => {
    expect(parseInlineRefs('看[document](reference#0)这里')).toEqual([
      { type: 'text', content: '看' },
      {
        type: 'reference',
        token: '[document](reference#0)',
        label: 'document',
        index: 0,
      },
      { type: 'text', content: '这里' },
    ])
  })

  it('inserts a reference link at the @ query position', () => {
    expect(insertInlineRef('这是一个引用 @文档', 7, 10, 0, 'document')).toEqual({
      content: '这是一个引用 [document](reference#0)',
      caret: 30,
    })
  })

  it('removes a ref and renumbers later links', () => {
    expect(
      removeInlineRef(
        'A[document](reference#0) B[annotation](reference#1) C[requirement](reference#2) [annotation](reference#1)',
        1,
      ),
    ).toBe('A[document](reference#0) B C[requirement](reference#1) ')
  })

  it('compacts refs by first inline appearance and keeps repeated links', () => {
    expect(
      compactInlineRefs(
        '先看[requirement](reference#2)，再看[document](reference#0)；仍是[requirement](reference#2)',
        ['A', 'B', 'C'],
      ),
    ).toEqual({
      content:
        '先看[requirement](reference#0)，再看[document](reference#1)；仍是[requirement](reference#0)',
      refs: ['C', 'A'],
    })
  })

  it('keeps unknown reference links as ordinary text', () => {
    expect(compactInlineRefs(`x${inlineRefToken(3, 'document')}`, ['A'])).toEqual({
      content: 'x[document](reference#3)',
      refs: [],
    })
  })
})
