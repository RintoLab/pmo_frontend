import { describe, expect, it } from 'vitest'
import { getDiffContextWindow } from './diffContext'

describe('getDiffContextWindow', () => {
  it('只保留变化项时裁掉两侧上下文', () => {
    expect(getDiffContextWindow(['a', 'change', 'b'], (item) => item === 'change')).toEqual({
      start: 1,
      end: 2,
      hiddenBefore: 1,
      hiddenAfter: 1,
    })
  })

  it('按两侧指定数量逐步展开', () => {
    expect(
      getDiffContextWindow(
        ['a', 'b', 'first', 'middle', 'last', 'c', 'd'],
        (item) => item === 'first' || item === 'last',
        1,
        1,
      ),
    ).toEqual({ start: 1, end: 6, hiddenBefore: 1, hiddenAfter: 1 })
  })

  it('没有变化项时保留全部内容', () => {
    expect(getDiffContextWindow(['a', 'b'], () => false)).toEqual({
      start: 0,
      end: 2,
      hiddenBefore: 0,
      hiddenAfter: 0,
    })
  })
})
