import type {
  ChatChannelEvent,
  ChatCursor,
  ChatFragment,
  ChatMessage,
  ChatMessagePage,
} from '@/types/chat'

export type ChatRun = {
  taskId: string
  createdAt?: string | null
  fragments: ReadonlyMap<number, string>
}

export type ChatThread = {
  messages: readonly ChatMessage[]
  olderCursor: ChatCursor | null
  /** IDs in the contiguous range reached from the latest page, not realtime-only rows. */
  pageIds: ReadonlySet<string>
  runs: ReadonlyMap<string, ChatRun>
  finishedTasks: ReadonlySet<string>
}

export function emptyChatThread(): ChatThread {
  return { messages: [], olderCursor: null, pageIds: new Set(), runs: new Map(), finishedTasks: new Set() }
}

/** Compare known Multica timestamps without losing precision beyond milliseconds. */
export function compareChatTimestamps(left: string, right: string): number | null {
  const leftTime = Date.parse(left)
  const rightTime = Date.parse(right)
  if (!Number.isFinite(leftTime) || !Number.isFinite(rightTime)) return null
  if (leftTime !== rightTime) return leftTime - rightTime
  const subMs = (time: string) => /\.(\d+)/.exec(time)?.[1]?.padEnd(9, '0').slice(3, 9) ?? '000000'
  return subMs(left).localeCompare(subMs(right))
}

function comparePositions(left: ChatCursor, right: ChatCursor): number {
  return compareChatTimestamps(left.created_at, right.created_at) || left.id.localeCompare(right.id)
}

function mergeMessages(thread: ChatThread, rows: readonly ChatMessage[], older = false): ChatThread {
  if (rows.length === 0) return thread
  const previous = new Map(thread.messages.map((message) => [message.id, message]))
  const incoming = new Map(rows.map((message) => [message.id, message]))
  // Older pages can overlap updates received since the page request started.
  const messages = [...(older ? new Map([...incoming, ...previous]) : new Map([...previous, ...incoming])).values()]
  if (messages.every((row) => row.created_at && Number.isFinite(Date.parse(row.created_at)))) {
    messages.sort((left, right) => comparePositions(
      { id: left.id, created_at: left.created_at ?? '' },
      { id: right.id, created_at: right.created_at ?? '' },
    ))
  }
  const finishedTasks = new Set(thread.finishedTasks)
  const runs = new Map(thread.runs)
  for (const row of rows) {
    if (row.role === 'assistant' && row.task_id) {
      finishedTasks.add(row.task_id)
      runs.delete(row.task_id)
    }
  }
  return { ...thread, messages, runs, finishedTasks }
}

export function sameChatCursor(left: ChatCursor | null, right: ChatCursor | null): boolean {
  return left?.id === right?.id && left?.created_at === right?.created_at
}

export function mergeChatPage(thread: ChatThread, page: ChatMessagePage, before?: ChatCursor): ChatThread {
  if (before && !sameChatCursor(thread.olderCursor, before)) return thread
  const pageIds = new Set(page.messages.map((message) => message.id))
  const overlaps = page.messages.some((message) => thread.pageIds.has(message.id))
  if (before || overlaps) {
    for (const id of thread.pageIds) pageIds.add(id)
  }

  // Keep the older of two proven frontiers if the latest page overlaps already loaded history.
  // If the new latest page doesn't overlap (e.g. a long disconnect), its cursor fills that gap.
  let olderCursor = page.next_cursor
  if (!before && overlaps && (!thread.olderCursor || (olderCursor &&
    comparePositions(thread.olderCursor, olderCursor) < 0))) olderCursor = thread.olderCursor
  return { ...mergeMessages(thread, page.messages, Boolean(before)), olderCursor, pageIds }
}

function setRun(thread: ChatThread, taskId: string, fragments: readonly ChatFragment[], createdAt?: string | null): ChatThread {
  if (thread.finishedTasks.has(taskId)) return thread
  const previous = thread.runs.get(taskId)
  const parts = new Map(previous?.fragments)
  let changed = !previous || (createdAt != null && createdAt !== previous.createdAt)
  for (const fragment of fragments) {
    if (!parts.has(fragment.seq)) {
      parts.set(fragment.seq, fragment.content)
      changed = true
    }
  }
  if (!changed) return thread
  return { ...thread, runs: new Map(thread.runs).set(taskId, {
    taskId, createdAt: createdAt ?? previous?.createdAt, fragments: parts,
  }) }
}

export function chatRunText(run: ChatRun): string {
  return [...run.fragments].sort(([left], [right]) => left - right).map(([, text]) => text).join('')
}

export function applyChatEvent(thread: ChatThread, event: ChatChannelEvent): ChatThread {
  switch (event.type) {
    case 'snapshot': {
      const merged = mergeChatPage(thread, event.history)
      const { pending } = event
      if (!pending || merged.finishedTasks.has(pending.task_id)) return { ...merged, runs: new Map() }
      const previous = merged.runs.get(pending.task_id)
      const retained = pending.text === null && previous ? [[pending.task_id, previous] as const] : []
      return setRun({ ...merged, runs: new Map(retained) }, pending.task_id, pending.text ?? [], pending.created_at)
    }
    case 'message': {
      const { message } = event
      const merged = mergeMessages(thread, [message])
      return message.role === 'user' && message.task_id
        ? setRun(merged, message.task_id, [])
        : merged
    }
    case 'text':
      return setRun(thread, event.taskId, [event.fragment])
    case 'finished': {
      const merged = mergeMessages(thread, event.message ? [event.message] : [])
      const runs = new Map(merged.runs)
      runs.delete(event.taskId)
      return { ...merged, runs, finishedTasks: new Set(merged.finishedTasks).add(event.taskId) }
    }
    default:
      return thread
  }
}
