/**
 * block 级 diff，算法见 design/03 §5：
 * 按 block id 全外连接，五种变化 unchanged / added / removed / modified / moved。
 * 因为 block id 稳定，不做任何相似度猜测。
 *
 * 后端就绪后由服务端产出同样的结构；这份实现服务于 mock 数据层。
 */
import type { BlockChange, DocBlock } from '@/types/docs'

function sameContent(a: DocBlock, b: DocBlock): boolean {
  // 真实模型只比 content；mock 若仍带 kind/heading_level 一并比较
  return (
    a.content === b.content &&
    (a.kind ?? null) === (b.kind ?? null) &&
    (a.heading_level ?? null) === (b.heading_level ?? null)
  )
}

function toChange(
  change: BlockChange['change'],
  to: DocBlock | null,
  toIndex: number | null,
  from: DocBlock | null,
  fromIndex: number | null,
): BlockChange {
  const ref = to ?? from
  if (!ref) throw new Error('toChange: from 与 to 不能同时为 null')
  return {
    block_id: ref.id,
    change,
    kind: ref.kind ?? null,
    heading_level: (to ?? from)?.heading_level ?? null,
    before: from?.content ?? null,
    after: to?.content ?? null,
    from_index: fromIndex,
    to_index: toIndex,
  }
}

/**
 * 计算 fromBlocks → toBlocks 的块级 diff。
 * 输出顺序按 to 版本正文顺序；removed 块插回它在 from 版本里
 * 最近一个存活前驱之后（都不存在时插到最前）。
 */
export function computeDocDiff(fromBlocks: DocBlock[], toBlocks: DocBlock[]): BlockChange[] {
  const fromIndex = new Map(fromBlocks.map((b, i) => [b.id, i]))
  const toIndex = new Map(toBlocks.map((b, i) => [b.id, i]))

  const changes: BlockChange[] = toBlocks.map((b, i) => {
    const fi = fromIndex.get(b.id)
    if (fi === undefined) return toChange('added', b, i, null, null)
    const f = fromBlocks[fi]
    if (!sameContent(f, b)) return toChange('modified', b, i, f, fi)
    if (f.position !== b.position) return toChange('moved', b, i, f, fi)
    return toChange('unchanged', b, i, f, fi)
  })

  // removed：按 from 顺序收集，锚到 from 序列里最近一个存活前驱
  const removedByAnchor = new Map<string | null, BlockChange[]>()
  fromBlocks.forEach((b, i) => {
    if (toIndex.has(b.id)) return
    const entry = toChange('removed', null, null, b, i)
    let anchor: string | null = null
    for (let k = i - 1; k >= 0; k--) {
      if (toIndex.has(fromBlocks[k].id)) {
        anchor = fromBlocks[k].id
        break
      }
    }
    const list = removedByAnchor.get(anchor) ?? []
    list.push(entry)
    removedByAnchor.set(anchor, list)
  })

  if (removedByAnchor.size === 0) return changes

  const merged: BlockChange[] = []
  const start = removedByAnchor.get(null)
  if (start) merged.push(...start)
  for (const change of changes) {
    merged.push(change)
    const anchored = removedByAnchor.get(change.block_id)
    if (anchored) merged.push(...anchored)
  }
  return merged
}

export function diffStats(changes: BlockChange[]): {
  added: number
  removed: number
  modified: number
  moved: number
  unchanged: number
} {
  const stats = { added: 0, removed: 0, modified: 0, moved: 0, unchanged: 0 }
  for (const c of changes) stats[c.change]++
  return stats
}
