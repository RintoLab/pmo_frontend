/**
 * 话题域纯函数：派生 UI 状态、消息 → 轮次、refs 构造 / 抽取、默认 actor 选择。
 */
import type { Actor } from '@/types/api'
import type {
  AnnotationRefInput,
  Conversation,
  ConversationListItem,
  ConversationMessage,
  ConversationResourceRef,
  ConversationTurn,
  ConversationUiStatus,
  DocumentRefInput,
  MessageRef,
  MessageRefInput,
} from '@/types/conversations'

const STATUS_SORT: Record<ConversationUiStatus, number> = {
  waiting: 0,
  unread: 1,
  running: 2,
  idle: 3,
  cold: 4,
}

export function deriveConversationStatus(
  conv: Conversation,
  opts?: { pendingUi?: boolean; streaming?: boolean },
): ConversationUiStatus {
  if (!conv.hot) return 'cold'
  if (opts?.pendingUi) return 'waiting'
  if (opts?.streaming) return 'running'
  return 'idle'
}

export function toListItem(
  conv: Conversation,
  opts?: {
    pendingUi?: boolean
    streaming?: boolean
    annotation_ids?: string[]
  },
): ConversationListItem {
  return {
    ...conv,
    status: deriveConversationStatus(conv, opts),
    annotation_ids: opts?.annotation_ids ?? [],
  }
}

export function sortConversations<T extends { status: ConversationUiStatus; updated_at: string }>(
  items: T[],
): T[] {
  return [...items].sort((a, b) => {
    const d = STATUS_SORT[a.status] - STATUS_SORT[b.status]
    if (d !== 0) return d
    return b.updated_at.localeCompare(a.updated_at)
  })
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
  T extends { status: ConversationUiStatus; updated_at: string },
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

export function conversationWaitingCount(
  items: Array<{ status: ConversationUiStatus }>,
): number {
  return items.filter((c) => c.status === 'waiting').length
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

export function messageToTurn(msg: ConversationMessage): ConversationTurn {
  return {
    id: msg.id,
    role: msg.role === 'assistant' ? 'ai' : 'user',
    body: msg.content,
    refs: msg.refs?.length ? msg.refs : undefined,
    inserted_at: msg.inserted_at,
  }
}

export function messagesToTurns(messages: ConversationMessage[]): ConversationTurn[] {
  return [...messages]
    .sort((a, b) => a.position - b.position)
    .map(messageToTurn)
}

function nonEmptyThinking(value: string | undefined): string | undefined {
  const t = value?.trim()
  return t ? value : undefined
}

/**
 * REST 回填后保留热对话里已展示的 thinking（不落库，只活在当前打开的话题 UI）。
 *
 * 对齐策略：
 * 1. 先按 AI 气泡顺序一对一（prev[i] → next[i]）
 * 2. 若 next 更短（中间 tool 轮次未落库），从尾部对齐
 * 3. 仍空时用 fallbackThinking（本轮最后一次看到的 thinking）贴到最后一条 AI
 */
export function mergeTurnsPreservingThinking(
  prev: ConversationTurn[],
  next: ConversationTurn[],
  fallbackThinking?: string,
): ConversationTurn[] {
  const prevAi = prev.filter((t) => t.role === 'ai')
  const nextAiCount = next.reduce((n, t) => (t.role === 'ai' ? n + 1 : n), 0)
  const lastPrevThinking = [...prevAi]
    .reverse()
    .map((t) => nonEmptyThinking(t.thinking))
    .find(Boolean)
  const fallback =
    nonEmptyThinking(fallbackThinking) ?? lastPrevThinking ?? undefined

  if (prevAi.length === 0 && !fallback) return next

  const offset = Math.max(0, prevAi.length - nextAiCount)
  let aiIdx = 0

  const merged = next.map((t) => {
    if (t.role !== 'ai') return t
    const fromPrev = nonEmptyThinking(prevAi[offset + aiIdx]?.thinking)
    const thinking = nonEmptyThinking(t.thinking) ?? fromPrev
    aiIdx += 1
    return thinking ? { ...t, thinking } : t
  })

  if (!fallback) return merged

  // 若对齐后最后一条 AI 仍无 thinking，把本轮热态 / prev 里最后一次 thinking 贴上去
  for (let i = merged.length - 1; i >= 0; i -= 1) {
    const t = merged[i]
    if (t.role !== 'ai') continue
    if (nonEmptyThinking(t.thinking)) return merged
    const copy = merged.slice()
    copy[i] = { ...t, thinking: fallback }
    return copy
  }
  return merged
}

/** 仅结束流式标记，不改 body / thinking */
export function finalizeStreamingTurns(turns: ConversationTurn[]): ConversationTurn[] {
  let changed = false
  const next = turns.map((t) => {
    if (!t.streaming && !t.incomplete) return t
    changed = true
    return { ...t, streaming: false }
  })
  return changed ? next : turns
}

/**
 * 回合结束时，message_end/turn_end 事件可能早于 Recorder 的 REST 提交可见。
 * 若热态里已有当前问题的 AI 回复，而 REST 快照还停在用户消息，就保留热态，
 * 避免完整的流式回复被较旧快照擦掉。后续刷新拿到 assistant 后仍以 REST 为准。
 */
export function mergeTurnsAfterHistoryRefresh(
  prev: ConversationTurn[],
  next: ConversationTurn[],
  fallbackThinking?: string,
): ConversationTurn[] {
  const finalized = finalizeStreamingTurns(prev)
  const localUserCount = finalized.reduce(
    (count, turn) => count + (turn.role === 'user' ? 1 : 0),
    0,
  )
  const serverUserCount = next.reduce(
    (count, turn) => count + (turn.role === 'user' ? 1 : 0),
    0,
  )
  let localLastUserIndex = -1
  let serverLastUserIndex = -1
  for (let index = finalized.length - 1; index >= 0; index -= 1) {
    if (finalized[index]?.role === 'user') {
      localLastUserIndex = index
      break
    }
  }
  for (let index = next.length - 1; index >= 0; index -= 1) {
    if (next[index]?.role === 'user') {
      serverLastUserIndex = index
      break
    }
  }
  const localHasReply = localLastUserIndex >= 0 && finalized
    .slice(localLastUserIndex + 1)
    .some((turn) => turn.role === 'ai')
  const serverHasReply = serverLastUserIndex >= 0 && next
    .slice(serverLastUserIndex + 1)
    .some((turn) => turn.role === 'ai')

  if (localHasReply && (serverUserCount < localUserCount || !serverHasReply)) {
    return finalized
  }

  return mergeTurnsPreservingThinking(finalized, next, fallbackThinking)
}

export function conversationTitle(conv: Conversation, fallback = '未命名话题'): string {
  const t = conv.title?.trim()
  return t && t.length > 0 ? t : fallback
}

// ── refs ──────────────────────────────────────────────────────────────

export function documentRef(documentId: string): DocumentRefInput {
  return { type: 'document', id: documentId }
}

export function annotationRef(
  documentId: string,
  annotationId: string,
): AnnotationRefInput {
  return { type: 'annotation', id: annotationId, document_id: documentId }
}

/** 从选中批注构造首条消息 refs（顺序 = 传入顺序） */
export function refsFromAnnotationIds(
  documentId: string,
  annotationIds: readonly string[],
): AnnotationRefInput[] {
  return annotationIds.map((id) => annotationRef(documentId, id))
}

function refAnnotationId(ref: MessageRef): string | null {
  if (ref.ref_type === 'annotation' && ref.ref_id) return ref.ref_id
  const payload = ref.payload
  if (
    payload &&
    payload.type === 'annotation' &&
    typeof payload.id === 'string' &&
    payload.id.length > 0
  ) {
    return payload.id
  }
  return null
}

function refDocumentId(ref: MessageRef): string | null {
  if (ref.ref_type === 'document' && ref.ref_id) return ref.ref_id
  if (ref.ref_document_id) return ref.ref_document_id
  const payload = ref.payload
  if (
    payload &&
    payload.type === 'document' &&
    typeof payload.id === 'string' &&
    payload.id.length > 0
  ) {
    return payload.id
  }
  if (payload && typeof payload.document_id === 'string' && payload.document_id.length > 0) {
    return payload.document_id
  }
  return null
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

export function annotationIdsFromRefs(refs: readonly MessageRef[]): string[] {
  return uniqueIds(refs.map(refAnnotationId).filter((x): x is string => Boolean(x)))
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

export function annotationIdsFromMessages(
  messages: readonly ConversationMessage[],
): string[] {
  const ids: string[] = []
  for (const m of messages) {
    if (!m.refs?.length) continue
    for (const r of m.refs) {
      const id = refAnnotationId(r)
      if (id) ids.push(id)
    }
  }
  return uniqueIds(ids)
}

export function documentIdsFromMessages(
  messages: readonly ConversationMessage[],
): string[] {
  const ids: string[] = []
  for (const m of messages) {
    if (!m.refs?.length) continue
    for (const r of m.refs) {
      const id = refDocumentId(r)
      if (id) ids.push(id)
    }
  }
  return uniqueIds(ids)
}

function resourceId(ref: MessageRef): string | null {
  const payload = ref.payload
  // 项目详情路由使用 slug；规范化 ref_id 可能是项目 UUID。
  if (
    ref.ref_type === 'project' &&
    typeof payload?.slug === 'string' &&
    payload.slug.length > 0
  ) {
    return payload.slug
  }
  if (ref.ref_id) return ref.ref_id
  if (typeof payload?.id === 'string' && payload.id.length > 0) return payload.id
  if (typeof payload?.slug === 'string' && payload.slug.length > 0) return payload.slug
  return null
}

/**
 * 汇总聊天中的关联资源。批注会同时带出所属文档，方便从全局聊天直接回到上下文。
 * 结果按首次出现顺序去重。
 */
export function resourceRefsFromTurns(
  turns: readonly ConversationTurn[],
): ConversationResourceRef[] {
  const out: ConversationResourceRef[] = []
  const seen = new Set<string>()
  const push = (item: ConversationResourceRef) => {
    const key = `${item.type}:${item.id}`
    if (!item.id || seen.has(key)) return
    seen.add(key)
    out.push(item)
  }

  for (const turn of turns) {
    for (const ref of turn.refs ?? []) {
      const type = ref.ref_type ||
        (typeof ref.payload?.type === 'string' ? ref.payload.type : '')
      const id = resourceId(ref)
      const documentId = refDocumentId(ref)

      if (type === 'annotation' && documentId) {
        push({ type: 'document', id: documentId, document_id: null })
      }
      if (id) {
        push({
          type: type || 'resource',
          id,
          document_id: type === 'document' ? null : documentId,
        })
      }
    }
  }
  return out
}

export function annotationIdsFromRefInputs(
  refs: readonly MessageRefInput[],
): string[] {
  return uniqueIds(
    refs
      .filter((r): r is AnnotationRefInput => r.type === 'annotation')
      .map((r) => r.id),
  )
}

/**
 * 合并 conversation_id → annotation_ids。
 * 后者覆盖同 key 时取并集（保持既有顺序，新 id 追加）。
 */
export function mergeAnnotationIdMaps(
  base: ReadonlyMap<string, string[]>,
  extra: ReadonlyMap<string, string[]> | Record<string, string[]>,
): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const [k, v] of base) out.set(k, [...v])

  const entries: Iterable<[string, string[]]> =
    extra instanceof Map ? extra.entries() : Object.entries(extra)

  for (const [k, v] of entries) {
    const prev = out.get(k) ?? []
    out.set(k, uniqueIds([...prev, ...v]))
  }
  return out
}

/**
 * 从「批注 → 话题列表」反查结果，建成 conversation → annotation_ids。
 */
export function buildConvAnnotationMap(
  pairs: ReadonlyArray<{ annotationId: string; conversationIds: readonly string[] }>,
): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const { annotationId, conversationIds } of pairs) {
    for (const cid of conversationIds) {
      const prev = out.get(cid) ?? []
      out.set(cid, uniqueIds([...prev, annotationId]))
    }
  }
  return out
}

/** prompt 失败 details 里的失效 refs 列表 */
export function missingRefsFromDetails(details: unknown): unknown[] {
  if (!details || typeof details !== 'object') return []
  const rec = details as Record<string, unknown>
  if (Array.isArray(rec.refs)) return rec.refs
  if (Array.isArray(details)) return details
  return []
}

// ── actors ────────────────────────────────────────────────────────────

/** 选默认 human / AI actor：优先 enabled，其次按更新时间。 */
export function pickDefaultActors(actors: Actor[]): {
  human: Actor | null
  assistant: Actor | null
} {
  const humans = actors.filter((a) => a.kind === 'human')
  const ais = actors.filter((a) => a.kind === 'ai')
  const pick = (list: Actor[]) => {
    const enabled = list.filter((a) => a.enabled)
    const pool = enabled.length > 0 ? enabled : list
    return (
      [...pool].sort((a, b) =>
        (b.updated_at ?? '').localeCompare(a.updated_at ?? ''),
      )[0] ?? null
    )
  }
  return { human: pick(humans), assistant: pick(ais) }
}

const ACTOR_PREFS_KEY = 'pmo-default-actors'

export type ActorPrefs = {
  humanId?: string
  assistantId?: string
}

export function loadActorPrefs(): ActorPrefs {
  try {
    const raw = localStorage.getItem(ACTOR_PREFS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as ActorPrefs
    return {
      humanId: typeof parsed.humanId === 'string' ? parsed.humanId : undefined,
      assistantId: typeof parsed.assistantId === 'string' ? parsed.assistantId : undefined,
    }
  } catch {
    return {}
  }
}

export function saveActorPrefs(prefs: ActorPrefs): void {
  try {
    localStorage.setItem(ACTOR_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    /* ignore */
  }
}

export function resolveActors(actors: Actor[]): {
  human: Actor | null
  assistant: Actor | null
} {
  const prefs = loadActorPrefs()
  const human =
    (prefs.humanId && actors.find((a) => a.id === prefs.humanId && a.kind === 'human')) ||
    pickDefaultActors(actors).human
  const assistant =
    (prefs.assistantId &&
      actors.find((a) => a.id === prefs.assistantId && a.kind === 'ai')) ||
    pickDefaultActors(actors).assistant
  return { human: human ?? null, assistant: assistant ?? null }
}
