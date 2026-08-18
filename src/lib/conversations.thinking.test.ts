import { describe, expect, it } from 'vitest'
import {
  mergeTurnsAfterHistoryRefresh,
  mergeTurnsPreservingThinking,
} from '@/lib/conversations'
import type { ConversationTurn } from '@/types/conversations'
import {
  applyAssistantMessageEvent,
  extractThinkingContent,
  preferNonEmpty,
} from '@/types/piSession'

function turn(
  partial: Pick<ConversationTurn, 'id' | 'role' | 'body'> &
    Partial<ConversationTurn>,
): ConversationTurn {
  return {
    inserted_at: '2026-01-01T00:00:00Z',
    ...partial,
  }
}

describe('mergeTurnsPreservingThinking', () => {
  it('keeps hot-session thinking after REST reload without thinking', () => {
    const prev = [
      turn({ id: 'u1', role: 'user', body: 'q' }),
      turn({ id: 'a1', role: 'ai', body: 'ans', thinking: 'step by step' }),
    ]
    const next = [
      turn({ id: 'db-u1', role: 'user', body: 'q' }),
      turn({ id: 'db-a1', role: 'ai', body: 'ans final' }),
    ]
    const merged = mergeTurnsPreservingThinking(prev, next)
    expect(merged[1]).toMatchObject({
      id: 'db-a1',
      body: 'ans final',
      thinking: 'step by step',
    })
  })

  it('does nothing when previous turns have no thinking', () => {
    const prev = [turn({ id: 'a1', role: 'ai', body: 'ans' })]
    const next = [turn({ id: 'db-a1', role: 'ai', body: 'ans' })]
    expect(mergeTurnsPreservingThinking(prev, next)).toEqual(next)
  })

  it('uses fallbackThinking when prev state lost thinking', () => {
    const prev = [turn({ id: 'a1', role: 'ai', body: 'partial' })]
    const next = [turn({ id: 'db-a1', role: 'ai', body: 'final' })]
    const merged = mergeTurnsPreservingThinking(prev, next, 'recovered thinking')
    expect(merged[0]?.thinking).toBe('recovered thinking')
  })

  it('aligns from the end when REST drops intermediate AI turns', () => {
    const prev = [
      turn({ id: 'a0', role: 'ai', body: 'tool call', thinking: 'plan' }),
      turn({ id: 'a1', role: 'ai', body: 'draft' }),
    ]
    const next = [turn({ id: 'db-a1', role: 'ai', body: 'final' })]
    // 尾部对齐先拿到 draft（无 thinking），再靠 fallback 贴回
    const merged = mergeTurnsPreservingThinking(prev, next, 'plan')
    expect(merged[0]?.thinking).toBe('plan')
  })
})

describe('mergeTurnsAfterHistoryRefresh', () => {
  it('keeps the completed streaming reply while REST still ends at the user turn', () => {
    const prev = [
      turn({ id: 'local-u1', role: 'user', body: 'hello' }),
      turn({
        id: 'ws-a1',
        role: 'ai',
        body: 'hello back',
        thinking: 'greeting plan',
        streaming: true,
      }),
    ]
    const stale = [turn({ id: 'db-u1', role: 'user', body: 'hello' })]

    expect(mergeTurnsAfterHistoryRefresh(prev, stale)).toEqual([
      prev[0],
      { ...prev[1], streaming: false },
    ])
  })

  it('uses stable REST turns once the assistant record is visible', () => {
    const prev = [
      turn({ id: 'local-u1', role: 'user', body: 'hello' }),
      turn({
        id: 'ws-a1',
        role: 'ai',
        body: 'partial',
        thinking: 'greeting plan',
      }),
    ]
    const complete = [
      turn({ id: 'db-u1', role: 'user', body: 'hello' }),
      turn({ id: 'db-a1', role: 'ai', body: 'hello back' }),
    ]

    expect(mergeTurnsAfterHistoryRefresh(prev, complete)).toEqual([
      complete[0],
      { ...complete[1], thinking: 'greeting plan' },
    ])
  })
})

describe('applyAssistantMessageEvent', () => {
  it('accumulates thinking_delta and text_delta', () => {
    let parts = { text: '', thinking: '' }
    parts = applyAssistantMessageEvent(parts, {
      type: 'thinking_delta',
      delta: 'why ',
    })
    parts = applyAssistantMessageEvent(parts, {
      type: 'thinking_delta',
      delta: 'this',
    })
    parts = applyAssistantMessageEvent(parts, {
      type: 'text_delta',
      delta: 'hello',
    })
    expect(parts).toEqual({ text: 'hello', thinking: 'why this' })
  })
})

describe('preferNonEmpty', () => {
  it('keeps previous thinking when next snapshot is empty', () => {
    expect(preferNonEmpty('', 'cached thinking')).toBe('cached thinking')
    expect(preferNonEmpty('  ', 'cached')).toBe('cached')
    expect(preferNonEmpty('new', 'old')).toBe('new')
  })
})

describe('extractThinkingContent', () => {
  it('reads thinking blocks and ignores plain strings', () => {
    expect(extractThinkingContent('nope')).toBe('')
    expect(
      extractThinkingContent([
        { type: 'thinking', thinking: 'a' },
        { type: 'text', text: 'b' },
        { type: 'thinking', thinking: 'c' },
      ]),
    ).toBe('a\nc')
  })
})
