import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createPromptShortcut,
  deletePromptShortcut,
  getPromptShortcut,
  listPromptShortcuts,
  resetPromptShortcut,
  updatePromptShortcut,
} from '@/api/promptShortcuts'
import type { PromptShortcut } from '@/types/promptShortcuts'

const shortcut: PromptShortcut = {
  id: '01a06d44-c193-7a87-b31a-74ab60726db5',
  key: 'omzm37viwtmc6yl3',
  resource_type: 'document',
  label: '通读文档',
  icon: 'book-open',
  prompt: '通读我引用的文档',
  default_prompt: '通读我引用的文档',
  inserted_at: '2026-09-05T00:33:37.683548Z',
  updated_at: '2026-09-05T00:33:37.683548Z',
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('prompt shortcuts API', () => {
  it('lists all shortcuts without a filter', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: [shortcut] }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(listPromptShortcuts()).resolves.toEqual({ data: [shortcut] })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/prompt_shortcuts',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('gets one shortcut', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: shortcut }))
    vi.stubGlobal('fetch', fetchMock)

    await getPromptShortcut(shortcut.id)
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/prompt_shortcuts/${shortcut.id}`,
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('creates without sending key or default_prompt', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: shortcut }, 201))
    vi.stubGlobal('fetch', fetchMock)
    const input = {
      resource_type: shortcut.resource_type,
      label: shortcut.label,
      icon: shortcut.icon,
      prompt: shortcut.prompt,
    }

    await createPromptShortcut(input)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/prompt_shortcuts',
      expect.objectContaining({ method: 'POST', body: JSON.stringify(input) }),
    )
  })

  it('updates and resets a shortcut', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: shortcut }))
    vi.stubGlobal('fetch', fetchMock)

    await updatePromptShortcut(shortcut.id, { prompt: '新提示语' })
    await resetPromptShortcut(shortcut.id)

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      `/api/v1/prompt_shortcuts/${shortcut.id}`,
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ prompt: '新提示语' }) }),
    )
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      `/api/v1/prompt_shortcuts/${shortcut.id}/reset`,
      expect.objectContaining({ method: 'POST', body: undefined }),
    )
  })

  it('deletes a shortcut', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)

    await deletePromptShortcut(shortcut.id)
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/prompt_shortcuts/${shortcut.id}`,
      expect.objectContaining({ method: 'DELETE' }),
    )
  })
})
