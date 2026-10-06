import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  decomposeDocument,
  fileBreakdownDocument,
  formalizeDocument,
  getDecomposition,
  listDocuments,
} from '@/api/documents'
import type { Decomposition } from '@/types/docs'

const attempt: Decomposition = {
  id: '019f0000-0000-7000-8000-000000000001',
  source_document_id: '019f0000-0000-7000-8000-0000000000aa',
  result_document_id: null,
  status: 'pending',
  error: null,
  inserted_at: '2026-08-20T13:05:04.123456Z',
  updated_at: '2026-08-20T13:05:04.123456Z',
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

describe('document decomposition API', () => {
  it('lists with status filter', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: [] }))
    vi.stubGlobal('fetch', fetchMock)

    await listDocuments({ scope: 'all', status: 'formal' })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents?status=formal',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('loads the latest attempt (nullable)', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: null }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(getDecomposition('doc/1')).resolves.toEqual({ data: null })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc%2F1/decomposition',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('starts a breakdown and accepts 202', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: attempt }, 202))
    vi.stubGlobal('fetch', fetchMock)

    await expect(decomposeDocument('doc/1')).resolves.toEqual({ data: attempt })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc%2F1/decompose',
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it('formalizes a draft document', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        data: {
          id: 'doc/1',
          project_id: null,
          status: 'formal',
          archived_at: null,
          inserted_at: null,
          updated_at: null,
          latest_revision: {
            id: 'rev1',
            document_id: 'doc/1',
            title: 'Plan',
            change_summary: null,
            parent_id: null,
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
        project_id: 'p1', requirement_id: 'req1', repo_id: 'repo-1',
        parent_id: null,
        document_id: 'doc-source',
        title: '后端',
        description: null,
        kind: 'summary',
        status: 'open',
        assignee_id: null,
        estimate: null,
        difficulty: null,
        unrated_tasks: 1,
        unestimated_tasks: 1,
        actual_minutes: null,
        unmeasured_tasks: 1,
        planned_start_on: null,
        first_planned_on: null,
        unscheduled_tasks: null,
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
