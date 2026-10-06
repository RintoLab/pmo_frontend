import { describe, expect, it } from 'vitest'
import { scheduleAndHistoryToGantt } from '@/lib/ganttFromSchedule'
import type { HistoryRecord, ScheduleWeek } from '@/types/schedule'
import type { Task } from '@/types/tasks'

function task(id: string, partial: Partial<Task> = {}): Task {
  return {
    id,
    project_id: 'p1',
    requirement_id: 'req1',
    repo_id: 'repo-1',
    parent_id: null,
    document_id: null,
    title: id,
    description: null,
    kind: 'work',
    status: 'open',
    assignee_id: null,
    estimate: { optimistic: 60, likely: 120, pessimistic: 180, expected: 120 },
    difficulty: null,
    unrated_tasks: null,
    unestimated_tasks: null,
    actual_minutes: null,
    unmeasured_tasks: null,
    planned_start_on: '2026-09-01',
    first_planned_on: '2026-08-24',
    unscheduled_tasks: null,
    priority: 3,
    due_on: null,
    started_at: null,
    completed_at: null,
    assigned_at: null,
    inserted_at: null,
    updated_at: null,
    ...partial,
  }
}

function week(tasks: ScheduleWeek['days'][number]['tasks']): ScheduleWeek {
  return {
    week: '2026-08-31',
    capacity: 2400,
    calendar_known: true,
    allocated: tasks.reduce((sum, row) => sum + row.minutes, 0),
    days: [{ day: '2026-09-01', allocated: 240, capacity: 480, tasks }],
    overflow: [],
    blocked: [],
  }
}

describe('scheduleAndHistoryToGantt', () => {
  it('uses packed day slices for plan and clocks for actual', () => {
    const a = task('a', { status: 'done' })
    const history: HistoryRecord[] = [{
      task: a,
      started_on: '2026-08-24',
      completed_on: '2026-08-25',
      planned_on: '2026-09-01',
      first_planned_on: '2026-08-31',
      slip_weeks: -1,
      expected_minutes: 120,
      actual_minutes: 150,
    }]
    const result = scheduleAndHistoryToGantt(
      history,
      [week([{ task: a, minutes: 120 }])],
      [],
      { today: '2026-09-02' },
    )
    const bar = result.bars[0]
    expect(bar.actualStart).toBe(0)
    expect(bar.actualEnd).toBe(2)
    expect(bar.planStart).toBe(8)
    expect(bar.planEnd).toBe(9)
    expect(bar.slipWeeks).toBe(-1)
    expect(bar.actualMinutes).toBe(150)
  })

  it('does not invent bars for overflow and marks external dependencies', () => {
    const packed = task('packed')
    const overflow = task('overflow')
    const schedule = week([{ task: packed, minutes: 120 }])
    schedule.overflow = [overflow]
    const result = scheduleAndHistoryToGantt(
      [],
      [schedule],
      [
        { task_id: 'packed', depends_on_id: 'outside' },
        { task_id: 'overflow', depends_on_id: 'packed' },
      ],
      { today: '2026-09-01' },
    )
    expect(result.bars.map((bar) => bar.id)).toEqual(['packed'])
    expect(result.externalEdges).toEqual([
      { taskId: 'packed', dependsOnId: 'outside', visible: false },
      { taskId: 'overflow', dependsOnId: 'packed', visible: false },
    ])
  })

  it('filters schedule slices by project without changing global packing', () => {
    const one = task('one', { project_id: 'p1' })
    const two = task('two', { project_id: 'p2' })
    const result = scheduleAndHistoryToGantt(
      [],
      [week([{ task: one, minutes: 120 }, { task: two, minutes: 120 }])],
      [],
      { projectId: 'p1', today: '2026-09-01' },
    )
    expect(result.bars.map((bar) => bar.id)).toEqual(['one'])
  })

  it('pins a weekly view to the selected week even when it is empty', () => {
    const result = scheduleAndHistoryToGantt([], [], [], {
      today: '2026-09-02',
      viewport: { startsOn: '2026-08-31', endsOn: '2026-09-06' },
    })
    expect(result.startsOn).toBe('2026-08-31')
    expect(result.endsOn).toBe('2026-09-06')
    expect(result.horizonDays).toBe(7)
    expect(result.bars).toEqual([])
  })
})
