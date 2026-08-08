/**
 * 批注协作态色点角标。
 *
 * - 灰常亮 open：待决（还没人聊）
 * - 绿闪 discussing：正在聊
 * - 绿常亮 stage_done：聊完了一个阶段
 * - 黄闪 conclusion：等待用户干预
 *
 * annotation_ids 由 message refs / 反查 API 派生；无关联话题时退回批注自身 status。
 */
import type { ConversationListItem } from '@/types/conversations'
import type { Annotation } from '@/types/docs'

export type AnnCollabVisual =
  | 'open'
  | 'discussing'
  | 'stage_done'
  | 'conclusion'
  | 'done'

const COLLAB_RANK: Record<AnnCollabVisual, number> = {
  conclusion: 4,
  discussing: 3,
  stage_done: 2,
  open: 1,
  done: 0,
}

export function annCollabVisual(
  ann: Annotation,
  conversations: ConversationListItem[],
): AnnCollabVisual {
  if (ann.status === 'resolved' || ann.status === 'dismissed') {
    return 'done'
  }

  // open 且已有来自对话的追评 → 等你拍板（黄闪）
  if (
    ann.status === 'open' &&
    ann.replies.some((r) => r.source_message_id != null)
  ) {
    return 'conclusion'
  }

  const linked = conversations.filter((c) => c.annotation_ids.includes(ann.id))
  if (linked.length === 0) return 'open'

  if (linked.some((c) => c.status === 'waiting')) return 'conclusion'
  if (linked.some((c) => c.status === 'running')) return 'discussing'
  if (linked.some((c) => c.status === 'unread' || c.status === 'idle')) {
    return 'stage_done'
  }

  return 'open'
}

/** 同跨度 / 同 block 多条批注时取最高权重 */
export function pickCollabVisual(
  visuals: readonly AnnCollabVisual[],
): Exclude<AnnCollabVisual, 'done'> | null {
  let best: AnnCollabVisual = 'done'
  for (const v of visuals) {
    if (COLLAB_RANK[v] > COLLAB_RANK[best]) best = v
  }
  return best === 'done' ? null : best
}

export type BlockCollabItem = {
  annotation: Annotation
  visual: Exclude<AnnCollabVisual, 'done'>
}

export type BlockCollabCluster = {
  visual: Exclude<AnnCollabVisual, 'done'>
  count: number
  items: BlockCollabItem[]
}

/**
 * 按 block 聚合协作态（页边 gutter 用）。
 * 同段多条 → 最高优先级色点 + 条数；点开再列明细。
 */
export function clusterCollabByBlock(
  annotations: readonly Annotation[],
  conversations: ConversationListItem[],
): Map<string, BlockCollabCluster> {
  const byBlock = new Map<string, BlockCollabItem[]>()

  for (const ann of annotations) {
    const visual = annCollabVisual(ann, conversations)
    if (visual === 'done') continue
    const blockIds = new Set<string>()
    for (const a of ann.anchors) {
      if (!a.stale) blockIds.add(a.block_id)
    }
    for (const bid of blockIds) {
      const list = byBlock.get(bid) ?? []
      list.push({ annotation: ann, visual })
      byBlock.set(bid, list)
    }
  }

  const out = new Map<string, BlockCollabCluster>()
  for (const [bid, items] of byBlock) {
    const uniq = new Map<string, BlockCollabItem>()
    for (const it of items) uniq.set(it.annotation.id, it)
    const list = [...uniq.values()]
    const visual = pickCollabVisual(list.map((i) => i.visual))
    if (!visual) continue
    list.sort((a, b) => {
      const d = COLLAB_RANK[b.visual] - COLLAB_RANK[a.visual]
      if (d !== 0) return d
      return b.annotation.inserted_at.localeCompare(a.annotation.inserted_at)
    })
    out.set(bid, { visual, count: list.length, items: list })
  }
  return out
}
