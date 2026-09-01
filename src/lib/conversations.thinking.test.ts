import { describe, expect, it } from 'vitest'
import {
  coalesceAdjacentAiTurns,
  mergeRuntimeErrorTurns,
  mergeTurnsFromHistoryDelta,
  mergeTurnsPreservingThinking,
  patchTrailingAiTurn,
} from '@/lib/conversations'
import type { ConversationTurn } from '@/types/conversations'
import {
  applyAssistantMessageEvent,
  extractThinkingContent,
  mergeThinkingSegments,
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

describe('mergeRuntimeErrorTurns', () => {
  it('restores non-persisted provider errors in timestamp order', () => {
    const turns = [
      turn({
        id: 'db-user',
        role: 'user',
        body: 'hello',
        inserted_at: '2026-01-01T00:00:00.000Z',
      }),
    ]

    const merged = mergeRuntimeErrorTurns(turns, [
      {
        role: 'assistant',
        content: [],
        provider: 'openai-codex',
        model: 'gpt-test',
        errorMessage: 'Provided authentication token is expired.',
        timestamp: Date.parse('2026-01-01T00:00:01.000Z'),
      },
    ])

    expect(merged).toHaveLength(2)
    expect(merged[1]).toMatchObject({
      role: 'ai',
      incomplete: true,
      errorMessage: 'Provided authentication token is expired.',
      provider: 'openai-codex',
      model: 'gpt-test',
    })
  })
})

describe('mergeTurnsFromHistoryDelta', () => {
  it('keeps the stable prefix and replaces only the optimistic current turn', () => {
    const prev = [
      turn({ id: 'db-u0', position: 0, role: 'user', body: 'first' }),
      turn({ id: 'db-a0', position: 1, role: 'ai', body: 'first answer' }),
      turn({ id: 'local-u1', role: 'user', body: 'hello' }),
      turn({
        id: 'ws-a1',
        role: 'ai',
        body: 'partial',
        thinking: 'greeting plan',
        streaming: true,
      }),
    ]
    const delta = [
      turn({ id: 'db-u1', position: 2, role: 'user', body: 'hello' }),
      turn({ id: 'db-a1', position: 3, role: 'ai', body: 'hello back' }),
    ]

    expect(mergeTurnsFromHistoryDelta(prev, delta, 1)).toEqual([
      prev[0],
      prev[1],
      delta[0],
      { ...delta[1], thinking: 'greeting plan' },
    ])
  })

  it('coalesces tool-loop assistant rows and keeps progressive thinking once', () => {
    const prev = [
      turn({ id: 'u1', role: 'user', body: 'q' }),
      turn({
        id: 'ws-a',
        role: 'ai',
        body: 'final',
        thinking:
          'The user is asking me to write a document.\n\nThe CLI is not in PATH.',
        streaming: true,
      }),
    ]
    const delta = [
      turn({ id: 'db-u', position: 0, role: 'user', body: 'q' }),
      turn({
        id: 'db-a1',
        position: 1,
        role: 'ai',
        body: '',
      }),
      turn({
        id: 'db-a2',
        position: 2,
        role: 'ai',
        body: '',
      }),
      turn({
        id: 'db-a3',
        position: 3,
        role: 'ai',
        body: 'final',
      }),
    ]

    const merged = mergeTurnsFromHistoryDelta(prev, delta, -1, prev[1]?.thinking)
    expect(merged).toHaveLength(2)
    expect(merged[1]).toMatchObject({
      role: 'ai',
      body: 'final',
      thinking:
        'The user is asking me to write a document.\n\nThe CLI is not in PATH.',
    })
  })
})

describe('coalesceAdjacentAiTurns', () => {
  it('keeps the runtime error details when adjacent assistant segments are merged', () => {
    const turns = [
      turn({
        id: 'a1',
        role: 'ai',
        body: 'partial',
        incomplete: true,
        errorMessage: 'Provider request timed out',
      }),
      turn({ id: 'a2', role: 'ai', body: '' }),
    ]

    expect(coalesceAdjacentAiTurns(turns)[0]).toMatchObject({
      incomplete: true,
      errorMessage: 'Provider request timed out',
    })
  })

  it('merges progressive snapshots of the same thinking into one bubble', () => {
    const turns = [
      turn({ id: 'u1', role: 'user', body: 'q' }),
      turn({
        id: 'a1',
        role: 'ai',
        body: '',
        thinking: 'The user is asking me to write a document.',
      }),
      turn({
        id: 'a2',
        role: 'ai',
        body: '',
        thinking:
          'The user is asking me to write a document. Let me check the skill.',
      }),
      turn({
        id: 'a3',
        role: 'ai',
        body: '',
        thinking: 'The CLI is not in PATH.',
      }),
      turn({
        id: 'a4',
        role: 'ai',
        body: '',
        thinking: 'The CLI is not in PATH.',
      }),
      turn({ id: 'a5', role: 'ai', body: 'done' }),
    ]

    const coalesced = coalesceAdjacentAiTurns(turns)
    expect(coalesced).toHaveLength(2)
    expect(coalesced[1]?.body).toBe('done')
    expect(coalesced[1]?.thinking).toBe(
      'The user is asking me to write a document. Let me check the skill.\n\nThe CLI is not in PATH.',
    )
  })

  it('does not merge persisted assistant rows with different model snapshots', () => {
    const turns = [
      turn({
        id: 'a1',
        position: 1,
        role: 'ai',
        body: 'first model',
        provider: 'openai',
        model: 'gpt-5.4',
        thinking_level: 'medium',
      }),
      turn({
        id: 'a2',
        position: 2,
        role: 'ai',
        body: 'second model',
        provider: 'anthropic',
        model: 'claude-opus-4',
        thinking_level: 'high',
      }),
    ]

    expect(coalesceAdjacentAiTurns(turns)).toEqual(turns)
  })
})

describe('patchTrailingAiTurn', () => {
  it('reuses the trailing AI bubble when streaming id is missing', () => {
    const prev = [
      turn({ id: 'u1', role: 'user', body: 'q' }),
      turn({ id: 'a1', role: 'ai', body: '', thinking: 'plan' }),
    ]
    const result = patchTrailingAiTurn(
      prev,
      null,
      (t) => ({ ...t, body: 'answer', thinking: 'plan\n\nmore' }),
      () => turn({ id: 'new', role: 'ai', body: 'nope' }),
    )
    expect(result.id).toBe('a1')
    expect(result.turns).toHaveLength(2)
    expect(result.turns[1]).toMatchObject({
      id: 'a1',
      body: 'answer',
      thinking: 'plan\n\nmore',
    })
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

describe('mergeThinkingSegments', () => {
  it('joins distinct segments and extends the latest one', () => {
    expect(mergeThinkingSegments('plan A', 'plan B')).toBe('plan A\n\nplan B')
    expect(mergeThinkingSegments('plan A\n\nhel', 'hello')).toBe('plan A\n\nhello')
    expect(mergeThinkingSegments('hello', 'hel')).toBe('hello')
    expect(mergeThinkingSegments('', 'only')).toBe('only')
  })

  it('uses thinking_end full content as a new segment when needed', () => {
    let parts = { text: '', thinking: 'first' }
    parts = applyAssistantMessageEvent(parts, {
      type: 'thinking_end',
      content: 'second block',
    })
    expect(parts.thinking).toBe('first\n\nsecond block')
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
