import { describe, expect, it } from 'vitest'
import {
  taskDetailCard,
  tasksToBoard,
  tasksToDetailCards,
} from '@/lib/boardFromTasks'
import type { Task } from '@/types/tasks'

function task(partial: Partial<Task> & Pick<Task, 'id' | 'title'>): Task {
  return {
    project_id: 'p1',
    requirement_id: 'req1',
    repo_id: 'repo-1',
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
    planned_start_on: null,
    first_planned_on: null,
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

describe('tasksToBoard', () => {
  it('puts only work leaves on the board and keeps summary as parent', () => {
    const board = tasksToBoard([
      task({ id: 'be', title: '后端', kind: 'summary' }),
      task({
        id: 'api',
        title: '写接口',
        parent_id: 'be',
        description: '按 `document\\_id` 落字段',
      }),
      task({ id: 'solo', title: '发版', status: 'done' }),
    ])

    expect(board.ungrouped).toBe(true)
    expect(board.sample).toBe(false)
    expect(board.cards.map((c) => c.id)).toEqual(['api', 'solo'])
    expect(board.cards[0].status).toBe('backlog')
    expect(board.cards[0].parent).toEqual({
      id: 'be',
      title: '后端',
      status: 'backlog',
    })
    expect(board.cards[0].documentId).toBe('doc-source')
    expect(board.cards[0].body).toBe('按 `document\\_id` 落字段')
    expect(board.cards[0].assigneeId).toBeNull()
    expect(board.cards[1].status).toBe('done')
    expect(board.cards[1].parent).toBeNull()
  })

  it('puts scheduled open tasks in todo and unscheduled open tasks in backlog', () => {
    const board = tasksToBoard([
      task({ id: 'scheduled', title: '已排期', planned_start_on: '2026-09-01' }),
      task({ id: 'backlog', title: '未排期' }),
    ])

    expect(board.cards.map(({ id, status }) => ({ id, status }))).toEqual([
      { id: 'scheduled', status: 'todo' },
      { id: 'backlog', status: 'backlog' },
    ])
  })

  it('keeps cancelled cards for the optional column and ignores them in progress', () => {
    const board = tasksToBoard([
      task({ id: 'a', title: 'A', status: 'done', planned_start_on: '2026-09-01' }),
      task({ id: 'b', title: 'B', status: 'cancelled', planned_start_on: '2026-09-01' }),
    ])
    expect(board.cards).toHaveLength(2)
    expect(board.progress).toBe(1)
  })

  it('copies assignee onto the card', () => {
    const board = tasksToBoard([
      task({ id: 'a', title: 'A', assignee_id: 'actor-1' }),
    ])
    expect(board.cards[0].assigneeId).toBe('actor-1')
  })

  it('keeps estimate minutes', () => {
    const board = tasksToBoard([
      task({
        id: 'a',
        title: 'A',
        estimate: { optimistic: 60, likely: 120, pessimistic: 180, expected: 120 },
      }),
    ])
    expect(board.cards[0].estimateHours).toBe(120)
    expect(board.cards[0].estimateOptimistic).toBe(60)
    expect(board.cards[0].estimateConfirmed).toBe(true)
  })

  it('builds a detail card for summary nodes with children', () => {
    const tasks = [
      task({ id: 'be', title: '后端', kind: 'summary' }),
      task({ id: 'api', title: '写接口', parent_id: 'be' }),
    ]
    const card = taskDetailCard(tasks[0], tasks)
    expect(card.kind).toBe('summary')
    expect(card.children).toEqual([
      { id: 'api', title: '写接口', status: 'backlog' },
    ])
  })

  it('builds indexed detail cards for a cross-project task pool', () => {
    const tasks = [
      task({ id: 'be', title: '后端', kind: 'summary' }),
      task({ id: 'api', title: '写接口', parent_id: 'be' }),
      task({ id: 'other', title: '另一个项目', project_id: 'p2' }),
    ]
    const cards = tasksToDetailCards(tasks)

    expect(cards.get('be')?.children).toEqual([
      { id: 'api', title: '写接口', status: 'backlog' },
    ])
    expect(cards.get('api')?.parent?.id).toBe('be')
    expect(cards.get('other')?.projectId).toBe('p2')
  })
})
