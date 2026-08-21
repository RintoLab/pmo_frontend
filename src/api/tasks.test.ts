import { afterEach, describe, expect, it, vi } from 'vitest'
import { listProjectTasks, parseTask } from '@/api/tasks'
import type { Task } from '@/types/tasks'

const work: Task = {
  id: 't-work',
  project_id: 'p1',
  parent_id: 't-sum',
  document_id: 'doc-source',
  title: '写接口',
  description: '按 `document\\_id` 落字段',
  kind: 'work',
  status: 'open',
  assignee_id: null,
  estimate: null,
  unestimated_tasks: null,
  due_on: null,
  started_at: null,
  completed_at: null,
  assigned_at: null,
  inserted_at: '2026-08-21T13:00:00Z',
  updated_at: '2026-08-21T13:00:00Z',
}

const summary: Task = {
  id: 't-sum',
  project_id: 'p1',
  parent_id: null,
  document_id: 'doc-source',
  title: '后端',
  description: null,
  kind: 'summary',
  status: 'open',
  assignee_id: null,
  estimate: null,
  unestimated_tasks: 1,
  due_on: null,
  started_at: null,
  completed_at: null,
  assigned_at: null,
  inserted_at: '2026-08-21T13:00:00Z',
  updated_at: '2026-08-21T13:00:00Z',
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

describe('parseTask', () => {
  it('accepts a work row', () => {
    expect(parseTask(work)).toEqual(work)
  })

  it('drops rows without id / project / title', () => {
    expect(parseTask({ ...work, id: '' })).toBeNull()
    expect(parseTask({ ...work, project_id: 1 })).toBeNull()
    expect(parseTask({ title: 'x' })).toBeNull()
  })

  it('defaults unknown kind/status rather than dropping the row', () => {
    const parsed = parseTask({ ...work, kind: 'nope', status: 'weird' })
    expect(parsed?.kind).toBe('work')
    expect(parsed?.status).toBe('open')
  })
})

describe('listProjectTasks', () => {
  it('lists a project and skips malformed rows', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ data: [summary, work, { title: 'nope' }] }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(listProjectTasks('kenton/app')).resolves.toEqual({
      data: [summary, work],
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/projects/kenton%2Fapp/tasks',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('passes parent_id=none and live filters', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: [] }))
    vi.stubGlobal('fetch', fetchMock)

    await listProjectTasks('p', { parent_id: 'none', live: true, kind: 'work' })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/projects/p/tasks?kind=work&parent_id=none&live=true',
      expect.objectContaining({ method: 'GET' }),
    )
  })
})
