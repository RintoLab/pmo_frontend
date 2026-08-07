import { describe, expect, it } from 'vitest'
import { computeDocDiff, diffStats } from './docDiff'
import type { DocBlock } from '@/types/docs'

function block(id: string, content: string, position: string | number): DocBlock {
  return { id, content, position, kind: 'paragraph', heading_level: null }
}

describe('computeDocDiff（design/03 §5）', () => {
  const from = [block('a', '甲', 'a0'), block('b', '乙', 'a1'), block('c', '丙', 'a2')]

  it('完全一致 → 全 unchanged', () => {
    const changes = computeDocDiff(from, [...from])
    expect(changes.every((c) => c.change === 'unchanged')).toBe(true)
  })

  it('内容变化 → modified，带 before/after', () => {
    const to = [from[0], block('b', '乙改', 'a1'), from[2]]
    const changes = computeDocDiff(from, to)
    const modified = changes.find((c) => c.block_id === 'b')
    expect(modified?.change).toBe('modified')
    expect(modified?.before).toBe('乙')
    expect(modified?.after).toBe('乙改')
    expect(modified?.from_index).toBe(1)
    expect(modified?.to_index).toBe(1)
  })

  it('只在 to 出现 → added', () => {
    const to = [from[0], block('n', '新', 'a0V'), from[1], from[2]]
    const changes = computeDocDiff(from, to)
    const added = changes.find((c) => c.block_id === 'n')
    expect(added?.change).toBe('added')
    expect(added?.before).toBeNull()
    expect(changes.map((c) => c.block_id)).toEqual(['a', 'n', 'b', 'c'])
  })

  it('只在 from 出现 → removed，插回存活前驱之后', () => {
    const to = [from[0], from[2]]
    const changes = computeDocDiff(from, to)
    expect(changes.map((c) => [c.block_id, c.change])).toEqual([
      ['a', 'unchanged'],
      ['b', 'removed'], // 锚到存活前驱 a 之后
      ['c', 'unchanged'],
    ])
  })

  it('连续删除保持 from 顺序；首块被删时插到最前', () => {
    const to = [from[2]]
    const changes = computeDocDiff(from, to)
    expect(changes.map((c) => [c.block_id, c.change])).toEqual([
      ['a', 'removed'], // 没有存活前驱 → 最前
      ['b', 'removed'], // 前驱 a 也被删 → 继续锚到最前
      ['c', 'unchanged'],
    ])
  })

  it('内容不变但 position 变 → moved 而非 modified', () => {
    const to = [from[0], from[2], { ...from[1], position: 'a3' }]
    const changes = computeDocDiff(from, to)
    const moved = changes.find((c) => c.block_id === 'b')
    expect(moved?.change).toBe('moved')
    expect(moved?.before).toBe('乙')
    expect(moved?.after).toBe('乙')
  })

  it('heading_level 变化判 modified', () => {
    const headingFrom: DocBlock = {
      id: 'h',
      kind: 'heading',
      content: '标题',
      position: 'a0',
      heading_level: 2,
    }
    const headingTo: DocBlock = { ...headingFrom, heading_level: 3 }
    const changes = computeDocDiff([headingFrom], [headingTo])
    expect(changes[0].change).toBe('modified')
  })

  it('diffStats 统计五种变化', () => {
    const to = [
      from[0],
      block('b', '乙改', 'a1'),
      block('n', '新', 'a1V'),
      { ...from[2], position: 'a2V' },
      block('x', '再新', 'a3'),
    ]
    // b modified、c moved、n/x added；无 removed；a unchanged
    const stats = diffStats(computeDocDiff(from, to))
    expect(stats).toEqual({ added: 2, removed: 0, modified: 1, moved: 1, unchanged: 1 })
  })
})
