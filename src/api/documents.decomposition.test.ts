import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  fileBreakdownDocument,
  formalizeDocument,
  listDocuments,
} from '@/api/documents'
function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('manual document actions API', () => {
  it('lists with status filter', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: [] }))
    vi.stubGlobal('fetch', fetchMock)

    await listDocuments({ status: 'formal' })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents?status=formal',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('formalizes a draft document', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        data: {
          id: 'doc/1',
          kind: 'general',
          requirement_id: null,
          pin: false,
          status: 'formal',
          archived_at: null,
          inserted_at: null,
          updated_at: null,
          latest_revision: {
            id: 'rev1',
            document_id: 'doc/1',
            title: 'Plan',
            change_summary: null,
            inserted_at: '2026-08-20T13:00:00Z',
            blocks: [],
          },
        },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const res = await formalizeDocument('doc/1')
    expect(res.data.status).toBe('formal')
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc%2F1/formalize',
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it('files a formal document as tasks (201)', async () => {
    const tasks = [
      {
        id: 't1',
        requirement_id: 'req1',
        document_id: 'doc-source',
        title: '后端',
        description: null,
        status: 'open',
        assignee_id: null,
        estimate: null,
        difficulty: null,
        actual_minutes: null,
        planned_start_on: null,
        first_planned_on: null,
        priority: 3,
        due_on: null,
        started_at: null,
        completed_at: null,
        assigned_at: null,
        inserted_at: '2026-08-21T13:00:00Z',
        updated_at: '2026-08-21T13:00:00Z',
      },
    ]
    const fetchMock = vi.fn(async () => jsonResponse({ data: tasks }, 201))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fileBreakdownDocument('doc/1')).resolves.toEqual({ data: tasks })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc%2F1/file_breakdown',
      expect.objectContaining({ method: 'POST' }),
    )
  })
})
