import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDocument } from '@/api/documents'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('document create API', () => {
  it('sends the complete Markdown body for server-side block splitting', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ data: {} }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const markdown = '## Alpha\n\nFirst.\n\n## Beta\n\nSecond.'
    await createDocument({
      title: 'Imported plan',
      project_id: 'project-1',
      change_summary: 'Imported from file',
      actor_id: 'actor-1',
      markdown,
    })

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          title: 'Imported plan',
          project_id: 'project-1',
          change_summary: 'Imported from file',
          actor_id: 'actor-1',
          markdown,
        }),
      }),
    )
  })
})
