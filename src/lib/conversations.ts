import type { ConversationListItem, ConversationUiStatus, MessageRef, MessageRefInput } from '@/types/conversations'

export function conversationDisplayStatus(status: ConversationUiStatus | 'ready') {
  return status === 'waiting' || status === 'running' ? status : 'ready'
}

export type ConversationDateGroup<T> = {
  /** 浏览器本地时区下的 YYYY-MM-DD；无效时间统一归入 unknown。 */
  key: string
  date: Date | null
  items: T[]
}

function localDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * 按最后更新时间的本地自然日分组，并保留接口返回的组间、组内顺序。
 */
export function groupConversationsByDate<
  T extends { updated_at: string },
>(items: T[]): ConversationDateGroup<T>[] {
  const groups = new Map<string, ConversationDateGroup<T>>()

  for (const item of items) {
    const parsed = new Date(item.updated_at)
    const date = Number.isNaN(parsed.getTime()) ? null : parsed
    const key = date ? localDateKey(date) : 'unknown'
    const group = groups.get(key)
    if (group) group.items.push(item)
    else groups.set(key, { key, date, items: [item] })
  }

  return [...groups.values()]
}

/** Builds transient MessageRef-shaped rows so optimistic turns render their refs immediately. */
export function messageRefsFromInputs(inputs: readonly MessageRefInput[]): MessageRef[] {
  return inputs.map((input, position) => {
    const id = 'id' in input && typeof input.id === 'string' ? input.id : null
    const documentId =
      'document_id' in input && typeof input.document_id === 'string'
        ? input.document_id
        : null
    return {
      id: `local-ref-${position}`,
      position,
      ref_type: input.type,
      ref_id: input.type === 'project' ? null : id,
      ref_document_id: documentId,
      payload: { ...input },
    }
  })
}

export function conversationTitle(conv: Pick<ConversationListItem, 'title'>, fallback = '未命名话题'): string {
  const t = conv.title?.trim()
  return t && t.length > 0 ? t : fallback
}

/** 有序去重 */
export function uniqueIds(ids: readonly string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const id of ids) {
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

export function attachmentIdsFromRefs(refs: readonly MessageRef[]): string[] {
  return uniqueIds(
    refs.flatMap((ref) => {
      if (ref.ref_type !== 'attachment' && ref.payload?.type !== 'attachment') return []
      if (ref.ref_id) return [ref.ref_id]
      return typeof ref.payload?.id === 'string' ? [ref.payload.id] : []
    }),
  )
}
