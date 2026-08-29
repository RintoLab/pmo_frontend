import { describe, expect, it } from 'vitest'
import { resolveAiModelSelection } from '@/lib/aiModelSelection'
import type { AiProviderModels } from '@/types/api'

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
