import { afterEach, describe, expect, it, vi } from 'vitest'
import { refileDocument } from '@/api/documents'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('document refile API', () => {
  it('posts the required target project and returns the updated document', async () => {
    const document = {
      id: 'doc/1',
      project_id: 'project-2',
      status: 'draft',
      archived_at: null,
      inserted_at: null,
      updated_at: null,
      latest_revision: {
        id: 'rev-1',
        document_id: 'doc/1',
        title: 'Plan',
        change_summary: null,
        parent_id: null,
        inserted_at: '2026-09-05T00:00:00Z',
        blocks: [],
      },
    }
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ data: document }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(refileDocument('doc/1', 'project-2')).resolves.toEqual({
      data: document,
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc%2F1/refile',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ project_id: 'project-2' }),
      }),
    )
  })
})
