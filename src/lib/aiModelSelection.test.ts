import { describe, expect, it } from 'vitest'
import {
  chatConversationInput,
  conversationAiModelSelection,
  resolveAiModelSelection,
} from '@/lib/aiModelSelection'
import type { AiProviderModels } from '@/types/api'
import type { Conversation } from '@/types/conversations'

const catalog: AiProviderModels[] = [
  {
    provider: 'alpha',
    models: [
      {
        name: 'Alpha One',
        model: 'one',
        context_window: 1000,
        images: false,
        max_output: 100,
        thinking: true,
        thinking_levels: ['off', 'medium', 'high'],
      },
    ],
  },
  {
    provider: 'beta',
    models: [
      {
        name: 'Beta Two',
        model: 'two',
        context_window: 1000,
        images: true,
        max_output: 100,
        thinking: true,
        thinking_levels: ['low', 'max'],
      },
    ],
  },
]

describe('conversation model config', () => {
  const base: Conversation = {
    id: 'conversation-1',
    title: null,
    actor_id: 'human-1',
    assistant_actor_id: null,
    pi_session_id: null,
    hot: false,
    inserted_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }

  it('reads chat config from the conversation and builds a chat create payload', () => {
    const selection = conversationAiModelSelection({
      ...base,
      mode: 'chat',
      provider: 'alpha',
      model: 'one',
      thinking_level: 'high',
    })
    expect(selection).toEqual({
      provider: 'alpha',
      model: 'one',
      thinking_level: 'high',
    })
    expect(chatConversationInput(selection!)).toEqual({
      mode: 'chat',
      provider: 'alpha',
      model: 'one',
      thinking_level: 'high',
    })
  })

  it('does not read free model config from actor conversations', () => {
    expect(
      conversationAiModelSelection({
        ...base,
        mode: 'actor',
        assistant_actor_id: 'ai-1',
      }),
    ).toBeNull()
  })
})

describe('resolveAiModelSelection', () => {
  it('keeps a cached selection when the catalog still supports it', () => {
    expect(
      resolveAiModelSelection(catalog, {
        provider: 'beta',
        model: 'two',
        thinking_level: 'max',
      }),
    ).toEqual({ provider: 'beta', model: 'two', thinking_level: 'max' })
  })

  it('falls back to an available model and supported thinking level', () => {
    expect(
      resolveAiModelSelection(catalog, {
        provider: 'missing',
        model: 'missing',
        thinking_level: 'xhigh',
      }),
    ).toEqual({ provider: 'alpha', model: 'one', thinking_level: 'medium' })
  })

  it('returns null when no model is available', () => {
    expect(resolveAiModelSelection([{ provider: 'empty', models: [] }])).toBeNull()
  })
})
