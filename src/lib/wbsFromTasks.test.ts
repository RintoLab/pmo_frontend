import { describe, expect, it } from 'vitest'
import { tasksToWbsForest } from '@/lib/wbsFromTasks'
import type { Task } from '@/types/tasks'

function task(partial: Partial<Task> & Pick<Task, 'id' | 'title'>): Task {
  return {
    project_id: 'p1',
    parent_id: null,
    document_id: 'doc-source',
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

describe('tasksToWbsForest', () => {
  it('turns ## + ### into a summary parent with work children, preserving order', () => {
    const forest = tasksToWbsForest([
      task({ id: 'be', title: '后端', kind: 'summary', unestimated_tasks: 2 }),
      task({ id: 'api', title: '写接口', parent_id: 'be' }),
      task({ id: 'db', title: '建表', parent_id: 'be' }),
      task({ id: 'solo', title: '发版' }),
    ])

    expect(forest.ungrouped).toBe(true)
    expect(forest.sample).toBe(false)
    expect(forest.scheduled).toEqual([])
    expect(forest.unscheduled.map((n) => n.id)).toEqual(['be', 'solo'])

    const backend = forest.unscheduled[0]
    expect(backend.isContainer).toBe(true)
    expect(backend.status).toBe('todo')
    expect(backend.children.map((c) => c.id)).toEqual(['api', 'db'])
    expect(backend.children.every((c) => !c.isContainer)).toBe(true)

    const solo = forest.unscheduled[1]
    expect(solo.isContainer).toBe(false)
    expect(solo.estimateConfirmed).toBe(false)
    expect(solo.hasEstimate).toBe(false)
  })

  it('maps open → todo and treats missing parents as roots', () => {
    const forest = tasksToWbsForest([
      task({ id: 'orphan', title: '孤儿', parent_id: 'gone', status: 'in_progress' }),
    ])
    expect(forest.unscheduled).toHaveLength(1)
    expect(forest.unscheduled[0].status).toBe('in_progress')
    expect(forest.unscheduled[0].id).toBe('orphan')
  })

  it('keeps estimate minutes and rolls up progress', () => {
    const forest = tasksToWbsForest([
      task({
        id: 'sum',
        title: '一组',
        kind: 'summary',
        estimate: { optimistic: 60, likely: 120, pessimistic: 180, expected: 120 },
        unestimated_tasks: 0,
      }),
      task({
        id: 'done',
        title: '做完了',
        parent_id: 'sum',
        status: 'done',
        estimate: { optimistic: 60, likely: 60, pessimistic: 60, expected: 60 },
      }),
      task({
        id: 'todo',
        title: '还没做',
        parent_id: 'sum',
        estimate: { optimistic: 60, likely: 60, pessimistic: 60, expected: 60 },
      }),
    ])
    const group = forest.unscheduled[0]
    expect(group.estimateHours).toBe(120)
    expect(group.hasEstimate).toBe(true)
    expect(group.estimateConfirmed).toBe(true)
    expect(group.progress).toBe(0.5)
    expect(group.children[0].estimateHours).toBe(60)
    expect(group.children[0].estimateConfirmed).toBe(true)
  })
})
