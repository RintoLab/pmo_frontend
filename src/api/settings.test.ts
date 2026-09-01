import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getSettings,
  updateAnnotationActor,
  updateDecompositionActor,
  updateEstimationActor,
  updateReviewActor,
  updateTitleActor,
} from '@/api/settings'
import type { Actor } from '@/types/api'
import type { SystemSettings } from '@/types/settings'

const actor: Actor = {
  id: '01900000-0000-7000-8000-000000000001',
  kind: 'ai',
  default: false,
  name: '标题助手',
  description: null,
  enabled: true,
  provider: 'openai',
  model: 'gpt-5-mini',
  thinking_level: 'off',
  system_prompt: null,
  injection_profile: null,
  inserted_at: null,
  updated_at: null,
}

const emptySettings: SystemSettings = {
  title_actor: null,
  decomposition_actor: null,
  estimation_actor: null,
  annotation_actor: null,
  review_actor: null,
}

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('settings API', () => {
  it('loads all system actor roles', async () => {
    const settings = { ...emptySettings, title_actor: actor }
    const fetchMock = vi.fn(async () => jsonResponse({ data: settings }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(getSettings()).resolves.toEqual({ data: settings })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/settings',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it.each([
    ['title_actor', updateTitleActor],
    ['decomposition_actor', updateDecompositionActor],
    ['estimation_actor', updateEstimationActor],
    ['annotation_actor', updateAnnotationActor],
    ['review_actor', updateReviewActor],
  ] as const)('updates %s and supports clearing it', async (key, update) => {
    const settings: SystemSettings = { ...emptySettings, [key]: actor }
    const fetchMock = vi.fn(async () => jsonResponse({ data: settings }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(update(actor.id)).resolves.toEqual({ data: settings })
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/settings/${key}`,
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ actor_id: actor.id }),
      }),
    )
  })
})
