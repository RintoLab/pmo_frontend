/**
 * 批注协作态聊天图标。
 *
 * - 灰常亮 open：待决（还没人聊）
 * - 绿闪 discussing：正在聊
 * - 绿常亮 stage_done：聊完了一个阶段
 * - 黄闪 conclusion：等待用户干预
 *
 * annotation_ids 由 message refs / 反查 API 派生；无关联话题时退回批注自身 status。
 * 相关话题入口做在批注卡右上角（AnnTopicButton），不再单独占 gutter 列。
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
