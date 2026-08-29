/**
 * 批注锚点只显示事实：未确认，或正在被 hot 话题讨论。
 * 不从聊天阶段、回复作者或已读状态推导“该你处理”。
 */
import type { ConversationListItem } from '@/types/conversations'
import type { Annotation } from '@/types/docs'

export type AnnCollabVisual = 'open' | 'discussing' | 'done'

const COLLAB_RANK: Record<AnnCollabVisual, number> = {
  discussing: 2,
  open: 1,
  done: 0,
}

export function annCollabVisual(
  ann: Annotation,
  conversations: ConversationListItem[],
): AnnCollabVisual {
  if (ann.confirmed_at !== null) return 'done'

  const linked = conversations.filter((conversation) =>
    conversation.annotation_ids.includes(ann.id),
  )
  return linked.some((conversation) => conversation.hot) ? 'discussing' : 'open'
}

/** 同跨度 / 同 block 多条批注时取最高权重。 */
export function pickCollabVisual(
  visuals: readonly AnnCollabVisual[],
): Exclude<AnnCollabVisual, 'done'> | null {
  let best: AnnCollabVisual = 'done'
  for (const visual of visuals) {
    if (COLLAB_RANK[visual] > COLLAB_RANK[best]) best = visual
  }
  return best === 'done' ? null : best
}
