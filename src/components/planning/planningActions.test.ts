import { expect, it } from 'vitest'
import { parseTask } from '@/api/tasks'
import type { Task } from '@/types/tasks'
import { removalScope } from './planningActions'

it('offers live scheduled siblings across weeks, never descendants, terminal tasks or backlog', () => {
  const clicked = parseTask({ id: 'clicked', title: 'Selected', project_id: 'p', requirement_id: 'owner', status: 'open', planned_start_on: '2026-12-07' })
  if (!clicked) throw Error('Invalid test task')
  const rows: Task[] = [clicked, { ...clicked, id: 'other-week', status: 'in_progress', planned_start_on: '2027-01-11' },
    { ...clicked, id: 'child', requirement_id: 'child-owner' }, { ...clicked, id: 'backlog', planned_start_on: null },
    { ...clicked, id: 'done', status: 'done' }, { ...clicked, id: 'cancelled', status: 'cancelled' }]
  expect(removalScope(clicked, rows).map(row => row.id)).toEqual(['clicked', 'other-week'])
})
