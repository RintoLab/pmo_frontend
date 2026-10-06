import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  assignTask,
  cancelTask,
  claimTask,
  completeTask,
  deleteTask,
  listProjectTasks,
  listTaskDependencies,
  listTasks,
  parseTask,
  patchTask,
  releaseTask,
  reopenTask,
  startTask,
  transitionTaskWithClaim,
} from '@/api/tasks'
import type { Task } from '@/types/tasks'

const work: Task = {
  id: 't-work',
  project_id: 'p1',
    requirement_id: 'req1',
    repo_id: 'repo-1',
  parent_id: 't-sum',
  document_id: 'doc-source',
  title: '写接口',
  description: '按 `document\\_id` 落字段',
  kind: 'work',
  status: 'open',
  assignee_id: null,
  estimate: null,
  difficulty: null,
  unrated_tasks: null,
  unestimated_tasks: null,
  actual_minutes: null,
  unmeasured_tasks: null,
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
}

const summary: Task = {
  id: 't-sum',
  project_id: 'p1',
    requirement_id: 'req1',
    repo_id: 'repo-1',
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
  unscheduled_tasks: 1,
  priority: 3,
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

describe('manual status transitions with automatic claiming', () => {
  const planned = { ...work, planned_start_on: '2026-09-14' }

  it.each([
    ['start', 'open', 'in_progress'],
    ['complete', 'in_progress', 'done'],
  ] as const)('claims with the token identity before %s', async (action, status, nextStatus) => {
    const result = { ...planned, status: nextStatus, assignee_id: 'current-actor' }
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: { ...planned, status } }))
      .mockResolvedValueOnce(jsonResponse({ data: { ...planned, status, assignee_id: 'current-actor' } }))
      .mockResolvedValueOnce(jsonResponse({ data: result }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(transitionTaskWithClaim(work.id, action)).resolves.toEqual({ data: result })
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
      ['/api/v1/tasks/t-work', 'GET', undefined],
      ['/api/v1/tasks/t-work/claim', 'POST', undefined],
      [`/api/v1/tasks/t-work/${action}`, 'POST', undefined],
    ])
  })

  it('does not attempt the status change when someone else wins the claim', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: planned }))
      .mockResolvedValueOnce(jsonResponse({ code: 'task_already_claimed', message: 'Already claimed' }, 409))
    vi.stubGlobal('fetch', fetchMock)
    await expect(transitionTaskWithClaim(work.id, 'start')).rejects.toMatchObject({ code: 'task_already_claimed' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('leaves existing ownership intact and lets the server enforce permissions', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: { ...planned, assignee_id: 'other-actor' } }))
      .mockResolvedValueOnce(jsonResponse({ code: 'task_not_yours', message: 'Not yours' }, 403))
    vi.stubGlobal('fetch', fetchMock)
    await expect(transitionTaskWithClaim(work.id, 'start')).rejects.toMatchObject({ code: 'task_not_yours' })
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/tasks/t-work', '/api/v1/tasks/t-work/start',
    ])
  })

  it('re-reads ownership on retry after claiming succeeds but starting fails', async () => {
    const claimed = { ...planned, assignee_id: 'current-actor' }
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: planned }))
      .mockResolvedValueOnce(jsonResponse({ data: claimed }))
      .mockResolvedValueOnce(jsonResponse({ code: 'task_blocked', message: 'Blocked' }, 409))
      .mockResolvedValueOnce(jsonResponse({ data: claimed }))
      .mockResolvedValueOnce(jsonResponse({ data: { ...claimed, status: 'in_progress' } }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(transitionTaskWithClaim(work.id, 'start')).rejects.toMatchObject({ code: 'task_blocked' })
    await expect(transitionTaskWithClaim(work.id, 'start')).resolves.toMatchObject({ data: { status: 'in_progress' } })
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/tasks/t-work', '/api/v1/tasks/t-work/claim', '/api/v1/tasks/t-work/start',
      '/api/v1/tasks/t-work', '/api/v1/tasks/t-work/start',
    ])
  })

  it.each([
    { ...work },
    { ...planned, status: 'cancelled' as const },
    { ...planned, kind: 'summary' as const },
  ])('does not claim tasks that are no longer eligible for starting', async (task) => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ data: task }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(transitionTaskWithClaim(work.id, 'start')).rejects.toMatchObject({ code: 'task_state_conflict' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reopens completed work without claiming it', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: { ...planned, status: 'done' } }))
      .mockResolvedValueOnce(jsonResponse({ data: planned }))
    vi.stubGlobal('fetch', fetchMock)
    await transitionTaskWithClaim(work.id, 'reopen')
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/tasks/t-work', '/api/v1/tasks/t-work/reopen',
    ])
  })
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

  it('reads scheduling fields and defaults a malformed priority to normal', () => {
    const parsed = parseTask({
      ...work,
      planned_start_on: '2026-09-02',
      first_planned_on: '2026-08-24',
      priority: 2,
    })
    expect(parsed?.planned_start_on).toBe('2026-09-02')
    expect(parsed?.first_planned_on).toBe('2026-08-24')
    expect(parsed?.priority).toBe(2)
    expect(parseTask({ ...work, priority: null })?.priority).toBe(3)
  })

  it('reads fibonacci difficulty and ignores other values', () => {
    expect(parseTask({ ...work, difficulty: 5 })?.difficulty).toBe(5)
    expect(parseTask({ ...work, difficulty: 13 })?.difficulty).toBe(13)
    expect(parseTask({ ...work, difficulty: 21 })?.difficulty).toBe(21)
    expect(parseTask({ ...work, difficulty: 4 })?.difficulty).toBeNull()
    expect(parseTask({ ...work, difficulty: '5' })?.difficulty).toBeNull()
    expect(parseTask({ ...work, difficulty: undefined })?.difficulty).toBeNull()
  })
})

describe('listProjectTasks', () => {
  it('rejects tasks whose repository ownership is missing', () => {
    for (const repo_id of [undefined, null, '', ['repo-1']]) {
      expect(parseTask({ ...work, repo_id })).toBeNull()
    }
    expect(parseTask(work)?.repo_id).toBe('repo-1')
  })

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

    await listProjectTasks('p', { parent_id: 'none', live: true, kind: 'work', repo_id: 'repo-1' })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/projects/p/tasks?kind=work&parent_id=none&repo_id=repo-1&live=true',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('lists the global pool with schedule filters and packer order', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: [] }))
    vi.stubGlobal('fetch', fetchMock)
    await listTasks({ live: true, scheduled: false, priority: 2, sort: 'plan', repo_id: 'repo-1' })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/tasks?repo_id=repo-1&live=true&priority=2&scheduled=false&sort=plan',
      expect.objectContaining({ method: 'GET' }),
    )
  })
})

describe('task writes', () => {
  it('patches estimate without expected', async () => {
    const updated = {
      ...work,
      estimate: { optimistic: 60, likely: 120, pessimistic: 180, expected: 120 },
    }
    const fetchMock = vi.fn(async () => jsonResponse({ data: updated }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      patchTask('t-work', {
        estimate: { optimistic: 60, likely: 120, pessimistic: 180 },
      }),
    ).resolves.toEqual({ data: updated })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/tasks/t-work',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({
          estimate: { optimistic: 60, likely: 120, pessimistic: 180 },
        }),
      }),
    )
  })

  it('patches difficulty', async () => {
    const updated = { ...work, difficulty: 13 as const }
    const fetchMock = vi.fn(async () => jsonResponse({ data: updated }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(patchTask('t-work', { difficulty: 13 })).resolves.toEqual({
      data: updated,
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/tasks/t-work',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ difficulty: 13 }),
      }),
    )
  })

  it('completes with actual_minutes', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: work }))
    vi.stubGlobal('fetch', fetchMock)
    await completeTask('t-work', { actual_minutes: 90 })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/tasks/t-work/complete',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ actual_minutes: 90 }),
      }),
    )
  })

  it('clears estimate with null', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: work }))
    vi.stubGlobal('fetch', fetchMock)

    await patchTask('t-work', { estimate: null })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/tasks/t-work',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ estimate: null }),
      }),
    )
  })

  it('claims as the token holder without naming an actor', async () => {
    const claimed = { ...work, assignee_id: 'actor-1' }
    const fetchMock = vi.fn(async () => jsonResponse({ data: claimed }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(claimTask('t-work')).resolves.toEqual({ data: claimed })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/tasks/t-work/claim',
      expect.objectContaining({ method: 'POST', body: undefined }),
    )
  })

  it('assigns with actor_id', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ data: { ...work, assignee_id: 'actor-2' } }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await assignTask('t-work', 'actor-2')
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/tasks/t-work/assign',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ actor_id: 'actor-2' }),
      }),
    )
  })

  it('posts status events without a body', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: work }))
    vi.stubGlobal('fetch', fetchMock)

    await startTask('t-work')
    await completeTask('t-work')
    await cancelTask('t-work')
    await reopenTask('t-work')
    await releaseTask('t-work')

    const actions = ['start', 'complete', 'cancel', 'reopen', 'release'] as const
    expect(fetchMock).toHaveBeenCalledTimes(actions.length)
    for (const action of actions) {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/v1/tasks/t-work/${action}`,
        expect.objectContaining({ method: 'POST', body: undefined }),
      )
    }
  })

  it('reads both directions of task dependencies', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      data: { depends_on: [work], dependents: [summary] },
    }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(listTaskDependencies('t-work')).resolves.toEqual({
      data: { depends_on: [work], dependents: [summary] },
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/tasks/t-work/dependencies',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('deletes a task', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    await deleteTask('t-work')
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/tasks/t-work',
      expect.objectContaining({ method: 'DELETE' }),
    )
  })
})
