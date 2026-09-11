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
import type { PiAgentMessage } from '@/types/piSession'
import {
  extractTextContent,
  extractThinkingContent,
  mergeThinkingSegments,
} from '@/types/piSession'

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

/** 仅供图标和文案展示；排序、筛选、折叠继续使用原始 status。 */
export function conversationDisplayStatus(status: ConversationUiStatus | 'ready') {
  return status === 'waiting' || status === 'running' ? status : 'ready'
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
    activity: opts?.pendingUi ? 'waiting' : opts?.streaming ? 'running' : 'ready',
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
    position: msg.position,
    role: msg.role === 'assistant' ? 'ai' : 'user',
    body: msg.content,
    refs: msg.refs?.length ? msg.refs : undefined,
    actor_id: msg.actor_id,
    provider: msg.provider,
    model: msg.model,
    thinking_level: msg.thinking_level,
    inserted_at: msg.inserted_at,
  }
}

export function messagesToTurns(messages: ConversationMessage[]): ConversationTurn[] {
  return coalesceAdjacentAiTurns(
    [...messages].sort((a, b) => a.position - b.position).map(messageToTurn),
  )
}

/**
 * pi 的失败回复不会被 Recorder 落库，但热会话的 get_messages 仍保留它们。
 * 将这些错误合回 REST transcript，重新打开话题后仍能看到具体原因。
 */
export function mergeRuntimeErrorTurns(
  turns: ConversationTurn[],
  messages: PiAgentMessage[],
): ConversationTurn[] {
  const runtimeErrors: ConversationTurn[] = []

  messages.forEach((message, index) => {
    if (message.role !== 'assistant' || !message.errorMessage?.trim()) return
    const rawTimestamp = message.timestamp ?? Date.now()
    const timestamp = rawTimestamp < 1_000_000_000_000
      ? rawTimestamp * 1000
      : rawTimestamp

    runtimeErrors.push({
      id: `runtime-error-${rawTimestamp}-${index}`,
      role: 'ai',
      body: extractTextContent(message.content),
      thinking: extractThinkingContent(message.content) || undefined,
      incomplete: true,
      errorMessage: message.errorMessage,
      provider: message.provider ?? null,
      model: message.model ?? null,
      thinking_level: null,
      inserted_at: new Date(timestamp).toISOString(),
    })
  })

  if (runtimeErrors.length === 0) return turns
  const existingIds = new Set(turns.map((turn) => turn.id))
  const missing = runtimeErrors.filter((turn) => !existingIds.has(turn.id))
  if (missing.length === 0) return turns

  return [...turns, ...missing].sort((left, right) =>
    left.inserted_at.localeCompare(right.inserted_at),
  )
}

function nonEmptyThinking(value: string | undefined): string | undefined {
  const t = value?.trim()
  return t ? value : undefined
}

function mergeRefs(
  prev: ConversationTurn['refs'],
  next: ConversationTurn['refs'],
): ConversationTurn['refs'] {
  if (!prev?.length) return next?.length ? next : undefined
  if (!next?.length) return prev
  const seen = new Set(prev.map((ref) => `${ref.ref_type}:${ref.ref_id ?? ''}:${ref.id}`))
  const merged = prev.slice()
  for (const ref of next) {
    const key = `${ref.ref_type}:${ref.ref_id ?? ''}:${ref.id}`
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(ref)
  }
  return merged
}

/**
 * 将同一次用户提问下、连续的多条 assistant 合成一个气泡。
 *
 * 后端 tool loop 会落多条 assistant；流式若短暂丢了 streaming id 也会误拆。
 * 截图里「同一段 thinking 复制成多个块」就是这类碎片。
 */
function sameAssistantSnapshot(
  left: ConversationTurn,
  right: ConversationTurn,
): boolean {
  return (
    (left.actor_id ?? null) === (right.actor_id ?? null) &&
    (left.provider ?? null) === (right.provider ?? null) &&
    (left.model ?? null) === (right.model ?? null) &&
    (left.thinking_level ?? null) === (right.thinking_level ?? null)
  )
}

export function coalesceAdjacentAiTurns(turns: ConversationTurn[]): ConversationTurn[] {
  if (turns.length <= 1) return turns
  const out: ConversationTurn[] = []
  for (const turn of turns) {
    const prev = out[out.length - 1]
    const snapshotsConflict =
      prev?.position != null &&
      turn.position != null &&
      !sameAssistantSnapshot(prev, turn)
    if (
      !prev ||
      prev.role !== 'ai' ||
      turn.role !== 'ai' ||
      snapshotsConflict
    ) {
      out.push(turn)
      continue
    }
    out[out.length - 1] = {
      ...prev,
      // 流式中保住首个本地 id，避免 React 重挂；REST 落库后采用带 position 的 id。
      id: turn.position != null ? turn.id : prev.id,
      position: turn.position ?? prev.position,
      body: mergeThinkingSegments(prev.body, turn.body),
      thinking: mergeThinkingSegments(prev.thinking, turn.thinking) || undefined,
      refs: mergeRefs(prev.refs, turn.refs),
      actor_id: turn.actor_id ?? prev.actor_id,
      provider: turn.provider ?? prev.provider,
      model: turn.model ?? prev.model,
      thinking_level: turn.thinking_level ?? prev.thinking_level,
      streaming: Boolean(prev.streaming || turn.streaming),
      incomplete: Boolean(prev.incomplete || turn.incomplete),
      errorMessage: turn.errorMessage ?? prev.errorMessage,
      inserted_at: prev.inserted_at,
    }
  }
  return out
}

/**
 * 更新当前 turn 的 AI 气泡：优先 preferredId，否则复用尾部连续 AI，避免同段 thinking 被拆成多气泡。
 */
export function patchTrailingAiTurn(
  turns: ConversationTurn[],
  preferredId: string | null | undefined,
  patch: (turn: ConversationTurn) => ConversationTurn,
  create: () => ConversationTurn,
): { turns: ConversationTurn[]; id: string } {
  if (preferredId) {
    const idx = turns.findIndex((turn) => turn.id === preferredId && turn.role === 'ai')
    if (idx >= 0) {
      const next = turns.slice()
      next[idx] = patch(turns[idx]!)
      return { turns: coalesceAdjacentAiTurns(next), id: preferredId }
    }
  }

  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const turn = turns[i]!
    if (turn.role === 'user') break
    if (turn.role !== 'ai') continue
    const next = turns.slice()
    next[i] = patch(turn)
    return { turns: coalesceAdjacentAiTurns(next), id: turn.id }
  }

  const created = create()
  return { turns: coalesceAdjacentAiTurns([...turns, created]), id: created.id }
}

/**
 * REST 回填后保留热对话里已展示的 thinking（不落库，只活在当前打开的话题 UI）。
 *
 * 对齐策略：
 * 1. 先按 AI 气泡顺序一对一（prev[i] → next[i]）
 * 2. 若 next 更短（中间 tool 轮次未落库），从尾部对齐
 * 3. 仍空时用 fallbackThinking（本轮最后一次看到的 thinking）贴到最后一条 AI
 * 4. 最后把连续 AI 合成一个气泡（tool loop 多条 assistant → 一个回复块）
 */
export function mergeTurnsPreservingThinking(
  prev: ConversationTurn[],
  next: ConversationTurn[],
  fallbackThinking?: string,
): ConversationTurn[] {
  const prevAi = prev.filter((t) => t.role === 'ai')
  const nextAiCount = next.reduce((n, t) => (t.role === 'ai' ? n + 1 : n), 0)
  const combinedPrevThinking = prevAi.reduce(
    (acc, t) => mergeThinkingSegments(acc, t.thinking),
    '',
  )
  const fallback =
    nonEmptyThinking(fallbackThinking) ??
    nonEmptyThinking(combinedPrevThinking) ??
    undefined

  if (prevAi.length === 0 && !fallback) return coalesceAdjacentAiTurns(next)

  const offset = Math.max(0, prevAi.length - nextAiCount)
  let aiIdx = 0

  const merged = next.map((t) => {
    if (t.role !== 'ai') return t
    const fromPrev = nonEmptyThinking(prevAi[offset + aiIdx]?.thinking)
    const thinking = nonEmptyThinking(t.thinking) ?? fromPrev
    aiIdx += 1
    return thinking ? { ...t, thinking } : t
  })

  let withFallback = merged
  if (fallback) {
    // 若对齐后最后一条 AI 仍无 thinking，把本轮热态 / prev 里汇总 thinking 贴上去
    for (let i = merged.length - 1; i >= 0; i -= 1) {
      const t = merged[i]
      if (t.role !== 'ai') continue
      if (nonEmptyThinking(t.thinking)) break
      const copy = merged.slice()
      copy[i] = { ...t, thinking: fallback }
      withFallback = copy
      break
    }
  }

  return coalesceAdjacentAiTurns(withFallback)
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

/** 返回一批持久化消息中的最大 position；空列表保持传入游标。 */
export function latestMessagePosition(
  messages: readonly ConversationMessage[],
  fallback = -1,
): number {
  return messages.reduce(
    (latest, message) => Math.max(latest, message.position),
    fallback,
  )
}

/**
 * 将 afterPosition 之后的 REST 增量替换进热态列表。
 * 已确认的前缀保留，optimistic/streaming 尾部由持久化消息取代；thinking 仍从热态回填。
 */
export function mergeTurnsFromHistoryDelta(
  prev: ConversationTurn[],
  delta: ConversationTurn[],
  afterPosition: number,
  fallbackThinking?: string,
): ConversationTurn[] {
  const finalized = finalizeStreamingTurns(prev)
  const stablePrefix = finalized.filter(
    (turn) => turn.position != null && turn.position <= afterPosition,
  )
  return mergeTurnsPreservingThinking(
    finalized,
    [...stablePrefix, ...delta],
    fallbackThinking,
  )
}

export function conversationTitle(conv: Conversation, fallback = '未命名话题'): string {
  const t = conv.title?.trim()
  return t && t.length > 0 ? t : fallback
}

// ── refs ──────────────────────────────────────────────────────────────

export function documentRef(documentId: string): DocumentRefInput {
  return { type: 'document', id: documentId }
}

function refInputKey(ref: MessageRefInput): string {
  const id = 'id' in ref && typeof ref.id === 'string' ? ref.id : null
  const documentId =
    'document_id' in ref && typeof ref.document_id === 'string'
      ? ref.document_id
      : null
  const slug = 'slug' in ref && typeof ref.slug === 'string' ? ref.slug : null

  if (id) return `${ref.type}:${documentId ? `${documentId}:` : ''}${id}`
  if (slug) return `${ref.type}:${slug}`
  return JSON.stringify(ref)
}

/** 按资源身份有序去重；保留 annotation/proposal 的文档作用域。 */
export function uniqueRefInputs(refs: readonly MessageRefInput[]): MessageRefInput[] {
  const out: MessageRefInput[] = []
  const seen = new Set<string>()
  for (const ref of refs) {
    const key = refInputKey(ref)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(ref)
  }
  return out
}

/** 文档工作台首轮上下文：当前文档固定在前，其余资源原序保留。 */
export function withDocumentRef(
  documentId: string,
  refs: readonly MessageRefInput[] = [],
): MessageRefInput[] {
  return uniqueRefInputs([documentRef(documentId), ...refs])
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

/** 可实际运行模型的 AI；系统默认署名 actor 不属于 assistant 候选。 */
export function selectableAiActors(actors: readonly Actor[]): Actor[] {
  return actors.filter((actor) => actor.kind === 'ai' && !actor.default)
}

/** 选默认 human / AI actor：优先 enabled，其次按更新时间。 */
export function pickDefaultActors(actors: Actor[]): {
  human: Actor | null
  assistant: Actor | null
} {
  const humans = actors.filter((a) => a.kind === 'human')
  const ais = selectableAiActors(actors)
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
  const ais = selectableAiActors(actors)
  const human =
    (prefs.humanId && actors.find((a) => a.id === prefs.humanId && a.kind === 'human')) ||
    pickDefaultActors(actors).human
  const assistant =
    (prefs.assistantId &&
      ais.find((a) => a.id === prefs.assistantId)) ||
    pickDefaultActors(actors).assistant
  return { human: human ?? null, assistant: assistant ?? null }
}
