import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getSettings,
  updateDecompositionActor,
  updateEstimationActor,
  updateTitleActor,
} from '@/api/settings'
import type { Actor } from '@/types/api'

const actor: Actor = {
  id: '01900000-0000-7000-8000-000000000001',
  kind: 'ai',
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
  it('loads title and decomposition actors', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ data: { title_actor: actor, decomposition_actor: null, estimation_actor: null } }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(getSettings()).resolves.toEqual({
      data: { title_actor: actor, decomposition_actor: null, estimation_actor: null },
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/settings',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('replaces the title actor and supports clearing it', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ data: { title_actor: null, decomposition_actor: null, estimation_actor: null } }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(updateTitleActor(null)).resolves.toEqual({
      data: { title_actor: null, decomposition_actor: null, estimation_actor: null },
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/settings/title_actor',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ actor_id: null }),
      }),
    )
  })

  it('replaces the decomposition actor', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ data: { title_actor: null, decomposition_actor: actor, estimation_actor: null } }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(updateDecompositionActor(actor.id)).resolves.toEqual({
      data: { title_actor: null, decomposition_actor: actor, estimation_actor: null },
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/settings/decomposition_actor',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ actor_id: actor.id }),
      }),
    )
  })

  it('replaces the estimation actor', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        data: { title_actor: null, decomposition_actor: null, estimation_actor: actor },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(updateEstimationActor(actor.id)).resolves.toEqual({
      data: { title_actor: null, decomposition_actor: null, estimation_actor: actor },
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/settings/estimation_actor',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ actor_id: actor.id }),
      }),
    )
  })
})
