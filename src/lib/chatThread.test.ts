import { describe, expect, it } from 'vitest'
import { applyChatEvent, chatRunText, emptyChatThread, mergeChatPage, type ChatThread } from '@/lib/chatThread'
import type { ChatMessage, ChatMessagePage } from '@/types/chat'

function message(n: number, more: Partial<ChatMessage> = {}): ChatMessage {
  return { id: String(n), chat_session_id: 'one', role: 'user', content: String(n),
    created_at: `2026-12-01T12:00:00.${String(n).padStart(9, '0')}Z`, ...more }
}
function page(...rows: ChatMessage[]): ChatMessagePage {
  const first = rows[0]
  return { messages: rows, has_more: Boolean(first),
    next_cursor: first ? { id: first.id, created_at: first.created_at ?? '' } : null }
}
function text(thread: ChatThread, seq: number, content: string, taskId = 'run') {
  return applyChatEvent(thread, { type: 'text', taskId, fragment: { seq, content } })
}
function transcript(thread: ChatThread, taskId = 'run') {
  const run = thread.runs.get(taskId)
  return run && chatRunText(run)
}

describe('Multica chat thread', () => {
  it('assembles distinct task transcripts in seq order and ignores duplicate fragments', () => {
    let thread = text(emptyChatThread(), 4, 'there')
    thread = text(thread, 2, 'Hi ')
    thread = text(thread, 4, 'there')
    thread = text(thread, 2, 'Other', 'run-2')
    expect(transcript(thread)).toBe('Hi there')
    expect(transcript(thread, 'run-2')).toBe('Other')
  })

  it('recovers canonical final text once even when finish, recovery, and live delivery overlap', () => {
    const final = message(4, { role: 'assistant', task_id: 'run', content: 'Canonical reply' })
    let thread = text(emptyChatThread(), 4, 'Transient')
    thread = applyChatEvent(thread, { type: 'finished', taskId: 'run', message: final })
    thread = text(thread, 5, 'late duplicate')
    thread = applyChatEvent(thread, { type: 'message', message: final })
    thread = applyChatEvent(thread, { type: 'snapshot', history: page(message(3), final),
      pending: { task_id: 'run', status: 'running', text: [{ seq: 4, content: 'stale' }] } })
    expect(thread.messages).toEqual([message(3), final])
    expect(thread.runs.size).toBe(0)
  })

  it('retains fragments for a null transcript, replaces a recovered transcript, and clears only the provisional UI', () => {
    let thread = text(mergeChatPage(emptyChatThread(), page(message(3))), 1, 'partial')
    const snapshot = { type: 'snapshot' as const, history: page(message(3)) }
    thread = applyChatEvent(thread, { ...snapshot, pending: { task_id: 'run', status: 'running', text: null } })
    expect(transcript(thread)).toBe('partial')
    thread = applyChatEvent(thread, { ...snapshot, pending: {
      task_id: 'run', status: 'running', text: [{ seq: 1, content: 'recovered' }],
    } })
    expect(transcript(thread)).toBe('recovered')
    thread = applyChatEvent(thread, { ...snapshot, pending: null })
    expect(thread.messages).toEqual([message(3)])
    expect(thread.runs.size).toBe(0)
  })

  it('keeps older pages over overlapping snapshots and pages from a fresh cursor after a long disconnect', () => {
    let thread = mergeChatPage(emptyChatThread(), page(message(5), message(6)))
    thread = mergeChatPage(thread, page(message(2), message(3), message(4)), page(message(5)).next_cursor ?? undefined)
    thread = applyChatEvent(thread, { type: 'snapshot', history: page(message(6), message(7)), pending: null })
    expect(thread.messages.map((row) => row.id)).toEqual(['2', '3', '4', '5', '6', '7'])
    expect(thread.olderCursor?.id).toBe('2')
    thread = applyChatEvent(thread, { type: 'snapshot', history: page(message(12), message(13)), pending: null })
    expect(thread.olderCursor?.id).toBe('12')
    expect(thread.messages.map((row) => row.id)).toEqual(['2', '3', '4', '5', '6', '7', '12', '13'])
  })

  it('removes provisional text on a finish without a message and leaves it to the next snapshot', () => {
    let thread = text(emptyChatThread(), 1, 'partial')
    thread = applyChatEvent(thread, { type: 'finished', taskId: 'run', message: null })
    thread = text(thread, 2, 'late')
    expect(thread.runs.size).toBe(0)
    expect(thread.messages).toEqual([])
    const final = message(2, { role: 'assistant', task_id: 'run' })
    thread = applyChatEvent(thread, { type: 'snapshot', history: page(final), pending: null })
    expect(thread.messages).toEqual([final])
  })
})
