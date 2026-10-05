import { afterEach, describe, expect, it, vi } from 'vitest'
import { listAIRoles, putAIRole } from '@/api/aiRoles'
import type { AIRole, AIRoles } from '@/types/aiRoles'

const topicNaming: AIRole = {
  id: '01900000-0000-7000-8000-000000000001',
  key: 'topic_naming',
  provider: 'openai',
  model: 'gpt-5-mini',
  thinking_level: 'off',
  system_prompt: null,
  inserted_at: '2026-09-05T10:00:00Z',
  updated_at: '2026-09-05T10:00:00Z',
}

const emptyRoles: AIRoles = {
  topic_naming: null,
  task_estimation: null,
  requirement_prioritization: null,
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

describe('AI roles API', () => {
  it('loads both fixed roles', async () => {
    const roles = { ...emptyRoles, topic_naming: topicNaming }
    const fetchMock = vi.fn(async () => jsonResponse({ data: roles }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(listAIRoles()).resolves.toEqual({ data: roles })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/ai_roles',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('replaces a role configuration as one complete row', async () => {
    const roles = { ...emptyRoles, topic_naming: topicNaming }
    const input = {
      provider: topicNaming.provider,
      model: topicNaming.model,
      thinking_level: topicNaming.thinking_level,
      system_prompt: null,
    }
    const fetchMock = vi.fn(async () => jsonResponse({ data: roles }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(putAIRole('topic_naming', input)).resolves.toEqual({ data: roles })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/ai_roles/topic_naming',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify(input),
      }),
    )
  })
})
