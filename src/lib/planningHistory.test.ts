import { describe, expect, it } from 'vitest'
import { parseTask } from '@/api/tasks'
import { completedHistoryByWeek } from '@/lib/planningHistory'
import type { HistoryRecord } from '@/types/schedule'
import type { Task } from '@/types/tasks'

function record(
  id: string,
  completedOn: string | null,
  overrides: Partial<Task> = {},
): HistoryRecord {
  const task = parseTask({
    id,
    project_id: 'p1', requirement_id: 'req1', repo_id: 'repo-1',
    title: id,
    kind: 'work',
    status: 'done',
    started_at: '2026-08-24T08:00:00Z',
    completed_at: completedOn ? `${completedOn}T12:00:00Z` : null,
    planned_start_on: '2026-08-31',
    actual_minutes: null,
    ...overrides,
  })!
  return {
    task,
    started_on: '2026-08-24',
    completed_on: completedOn,
    planned_on: task.planned_start_on,
    first_planned_on: null,
    slip_weeks: null,
    expected_minutes: 120,
    actual_minutes: task.actual_minutes,
  }
}

describe('completedHistoryByWeek', () => {
  it('groups by actual completion week, including both week boundaries and cross-week work', () => {
    const history = [
      record('before', '2026-09-06'),
      record('monday', '2026-09-07'),
      record('sunday', '2026-09-13'),
      record('next-monday', '2026-09-14'),
      record('after', '2026-09-21'),
    ]
    const grouped = completedHistoryByWeek(history, ['2026-09-07', '2026-09-14'])

    expect(grouped.get('2026-09-07')?.map((row) => row.task.id)).toEqual(['sunday', 'monday'])
    expect(grouped.get('2026-09-14')?.map((row) => row.task.id)).toEqual(['next-monday'])
    expect(grouped.size).toBe(2)
    expect(history[0].task.id).toBe('before')
  })

  it('excludes unfinished, cancelled, summary, and undated records and keeps empty weeks', () => {
    const grouped = completedHistoryByWeek([
      record('working', null, { status: 'in_progress' }),
      record('reopened', '2026-09-08', { status: 'open' }),
      record('cancelled', '2026-09-08', { status: 'cancelled' }),
      record('summary', '2026-09-08', { kind: 'summary' }),
      record('undated', null),
    ], ['2026-09-07'])

    expect(grouped.get('2026-09-07')).toEqual([])
  })

  it('sorts same-day completions newest first and preserves missing versus zero actual time', () => {
    const missing = record('missing', '2026-09-08')
    const zero = record('zero', '2026-09-08', {
      completed_at: '2026-09-08T16:00:00Z',
      actual_minutes: 0,
    })
    const rows = completedHistoryByWeek([missing, zero], ['2026-09-07']).get('2026-09-07')!

    expect(rows).toEqual([zero, missing])
    expect(rows[0].actual_minutes).toBe(0)
    expect(rows[1].actual_minutes).toBeNull()
  })
})
