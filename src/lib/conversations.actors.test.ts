import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  pickDefaultActors,
  resolveActors,
  selectableAiActors,
} from '@/lib/conversations'
import type { Actor } from '@/types/api'

function actor(
  id: string,
  overrides: Partial<Actor> = {},
): Actor {
  return {
    id,
    kind: 'ai',
    default: false,
    name: id,
    description: null,
    enabled: true,
    provider: 'openai',
    model: 'gpt-5-mini',
    thinking_level: 'off',
    system_prompt: null,
    injection_profile: null,
    inserted_at: null,
    updated_at: null,
    ...overrides,
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AI actor selection', () => {
  const byline = actor('default-byline', {
    default: true,
    provider: null,
    model: null,
    thinking_level: null,
  })
  const assistant = actor('configured-assistant')

  it('keeps the default byline out of executable AI candidates', () => {
    expect(selectableAiActors([byline, assistant])).toEqual([assistant])
    expect(pickDefaultActors([byline, assistant]).assistant).toBe(assistant)
  })

  it('ignores a stale preference that points at the default byline', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => JSON.stringify({ assistantId: byline.id }),
      setItem: vi.fn(),
    })

    expect(resolveActors([byline, assistant]).assistant).toBe(assistant)
  })
})
