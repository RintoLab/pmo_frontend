/**
 * 话题域纯函数：派生 UI 状态、消息 → 轮次、默认 actor 选择。
 */
import type { Actor } from '@/types/api'
import type {
  Conversation,
  ConversationListItem,
  ConversationMessage,
  ConversationTurn,
  ConversationUiStatus,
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
  opts?: { pendingUi?: boolean; streaming?: boolean },
): ConversationListItem {
  return {
    ...conv,
    status: deriveConversationStatus(conv, opts),
    annotation_ids: [],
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

export function conversationWaitingCount(
  items: Array<{ status: ConversationUiStatus }>,
): number {
  return items.filter((c) => c.status === 'waiting').length
}

export function messageToTurn(msg: ConversationMessage): ConversationTurn {
  return {
    id: msg.id,
    role: msg.role === 'assistant' ? 'ai' : 'user',
    body: msg.content,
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

export function conversationTitle(conv: Conversation, fallback = '未命名话题'): string {
  const t = conv.title?.trim()
  return t && t.length > 0 ? t : fallback
}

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
