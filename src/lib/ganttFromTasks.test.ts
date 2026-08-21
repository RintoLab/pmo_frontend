import { describe, expect, it } from 'vitest'
import { tasksToGantt } from '@/lib/ganttFromTasks'
import type { Task } from '@/types/tasks'

function task(partial: Partial<Task> & Pick<Task, 'id' | 'title'>): Task {
  return {
    project_id: 'p1',
    parent_id: null,
    document_id: null,
    description: null,
    kind: 'work',
    status: 'open',
    assignee_id: null,
    estimate: null,
    difficulty: null,
    unrated_tasks: null,
    unestimated_tasks: null,
    actual_minutes: null,
    unmeasured_tasks: null,
    due_on: null,
    started_at: null,
    completed_at: null,
    assigned_at: null,
    inserted_at: null,
    updated_at: null,
    ...partial,
  }
}

const now = new Date('2026-08-21T12:00:00Z')

describe('tasksToGantt', () => {
  it('walks the parent tree for depth and keeps summary rows', () => {
    const schedule = tasksToGantt(
      [
        task({ id: 'be', title: '后端', kind: 'summary' }),
        task({ id: 'api', title: '写接口', parent_id: 'be' }),
        task({ id: 'solo', title: '发版' }),
      ],
      now,
    )
    expect(schedule.ungrouped).toBe(true)
    expect(schedule.sample).toBe(false)
    expect(schedule.bars.map((b) => [b.id, b.depth])).toEqual([
      ['be', 0],
      ['api', 1],
      ['solo', 0],
    ])
    expect(schedule.bars.every((b) => b.planStart == null && b.actualStart == null)).toBe(
      true,
    )
    expect(schedule.horizonDays).toBeGreaterThanOrEqual(14)
  })

  it('uses due_on as the plan bar and started/completed as actual', () => {
    const schedule = tasksToGantt(
      [
        task({
          id: 'a',
          title: 'A',
          inserted_at: '2026-08-20T00:00:00Z',
          due_on: '2026-08-24',
          started_at: '2026-08-21T08:00:00Z',
          completed_at: '2026-08-22T18:00:00Z',
          status: 'done',
        }),
      ],
      now,
    )
    const bar = schedule.bars[0]
    expect(bar.planStart).toBe(0)
    expect(bar.planEnd).toBe(4)
    expect(bar.actualStart).toBe(1)
    expect(bar.actualEnd).toBe(2)
    expect(bar.status).toBe('done')
  })

  it('extends an in-progress actual bar to today', () => {
    const schedule = tasksToGantt(
      [
        task({
          id: 'a',
          title: 'A',
          started_at: '2026-08-20T00:00:00Z',
          status: 'in_progress',
        }),
      ],
      now,
    )
    expect(schedule.bars[0].actualStart).toBe(0)
    expect(schedule.bars[0].actualEnd).toBe(1)
    expect(schedule.bars[0].planStart).toBeNull()
  })
})
