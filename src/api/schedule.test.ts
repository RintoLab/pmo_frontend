import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  deleteCalendarLeave,
  getCalibration,
  getHistory,
  getSchedule,
  listCalendarDays,
  listDependencyEdges,
  putCalendarLeave,
} from '@/api/schedule'
import type { Task } from '@/types/tasks'

const task: Task = {
  id: 'task-1',
  project_id: 'project-1',
    requirement_id: 'req1',
    repo_id: 'repo-1',
  parent_id: null,
  document_id: null,
  title: '接排期',
  description: null,
  kind: 'work',
  status: 'open',
  assignee_id: null,
  estimate: { optimistic: 60, likely: 120, pessimistic: 180, expected: 120 },
  difficulty: 5,
  unrated_tasks: null,
  unestimated_tasks: null,
  actual_minutes: null,
  unmeasured_tasks: null,
  planned_start_on: '2026-09-02',
  first_planned_on: '2026-08-24',
  unscheduled_tasks: null,
  priority: 2,
  due_on: null,
  started_at: null,
  completed_at: null,
  assigned_at: null,
  inserted_at: '2026-08-20T00:00:00Z',
  updated_at: '2026-08-20T00:00:00Z',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

afterEach(() => vi.unstubAllGlobals())

describe('schedule API', () => {
  it('reads chained weekly packing and preserves daily slices', async () => {
    const fetchMock = vi.fn(async () => json({
      data: [{
        week: '2026-08-31',
        capacity: 1440,
        calendar_known: true,
        allocated: 120,
        days: [{
          day: '2026-09-02',
          allocated: 120,
          capacity: 480,
          tasks: [{ minutes: 120, task }],
        }],
        overflow: [],
        blocked: [],
      }],
    }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await getSchedule({ from: '2026-09-01', to: '2026-09-20' })
    expect(result.data[0].days[0].tasks[0]).toEqual({ minutes: 120, task })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/schedule?from=2026-09-01&to=2026-09-20',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('keeps negative and null slip distinct', async () => {
    const fetchMock = vi.fn(async () => json({
      data: [{
        task,
        started_on: '2026-08-17',
        completed_on: null,
        planned_on: '2026-08-24',
        first_planned_on: '2026-08-24',
        slip_weeks: -1,
        expected_minutes: 120,
        actual_minutes: null,
      }],
    }))
    vi.stubGlobal('fetch', fetchMock)
    const result = await getHistory({ project_id: 'project-1' })
    expect(result.data[0].slip_weeks).toBe(-1)
    expect(result.data[0].actual_minutes).toBeNull()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/history?project_id=project-1',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('reads edge ids without duplicating tasks', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({
      data: [{ task_id: 'downstream', depends_on_id: 'upstream' }],
    })))
    await expect(listDependencyEdges()).resolves.toEqual({
      data: [{ task_id: 'downstream', depends_on_id: 'upstream' }],
    })
  })

  it('reads calibration totals and nullable medians', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({
      data: {
        weeks: [{
          week: '2026-08-24',
          completed: 2,
          comparable: 1,
          expected_minutes: 120,
          actual_minutes: 150,
          unestimated: 1,
          unmeasured: 0,
        }],
        difficulty: [{
          difficulty: 5,
          tasks: 2,
          measured: 0,
          median_actual_minutes: null,
        }],
      },
    })))
    const result = await getCalibration()
    expect(result.data.weeks[0].comparable).toBe(1)
    expect(result.data.difficulty[0].median_actual_minutes).toBeNull()
  })
})

describe('calendar API', () => {
  it('reads exceptions and imports', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({
      data: [{
        day: '2026-10-01',
        kind: 'holiday',
        name: '国庆节',
        leave: { minutes: 120, name: '看医生', inserted_at: null, updated_at: null },
        base_capacity_minutes: 0,
        capacity_minutes: 0,
        inserted_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-02T00:00:00Z',
      }],
      imports: [{ year: 2026, source: 'gov', updated_at: '2026-01-02T00:00:00Z' }],
    })))
    const result = await listCalendarDays({ from: '2026-10-01', to: '2026-10-07' })
    expect(result.data[0].kind).toBe('holiday')
    expect(result.data[0].leave?.minutes).toBe(120)
    expect(result.data[0].capacity_minutes).toBe(0)
    expect(result.imports[0].year).toBe(2026)
  })

  it('puts and removes leave idempotently', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({
        data: {
          day: '2026-10-02',
          kind: null,
          name: null,
          leave: { minutes: 120, name: '看医生', inserted_at: null, updated_at: null },
          base_capacity_minutes: 480,
          capacity_minutes: 360,
          inserted_at: null,
          updated_at: null,
        },
      }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)

    await putCalendarLeave('2026-10-02', 120, '看医生')
    await deleteCalendarLeave('2026-10-02')
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/v1/calendar/days/2026-10-02/leave',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ minutes: 120, name: '看医生' }),
      }),
    )
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/v1/calendar/days/2026-10-02/leave',
      expect.objectContaining({ method: 'DELETE' }),
    )
  })
})
