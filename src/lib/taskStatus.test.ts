import { describe, expect, it } from 'vitest'
import { taskStatusOptions } from './taskStatus'

const scheduled = { plannedStartOn: '2026-09-14', assigneeId: 'actor-1' }

describe('task status options', () => {
  it.each(['backlog', 'cancelled', 'pending_review'] as const)('has no status menu for %s', (status) => {
    expect(taskStatusOptions({ ...scheduled, status })).toEqual([])
  })

  it.each([
    ['todo', ['in_progress', 'done']],
    ['in_progress', ['todo', 'done']],
    ['done', ['todo', 'in_progress']],
  ] as const)('shows exactly the other two states for %s', (status, targets) => {
    expect(taskStatusOptions({ ...scheduled, status }).map((option) => option.status)).toEqual(targets)
  })

  it('allows unassigned work to start with automatic claiming', () => {
    const options = taskStatusOptions({ ...scheduled, status: 'todo', assigneeId: null })
    expect(options).toHaveLength(2)
    expect(options.find((option) => option.status === 'in_progress')).toEqual({
      status: 'in_progress', action: 'start', autoClaim: true,
    })
  })

  it('also claims an unassigned running task when completing it', () => {
    expect(taskStatusOptions({ ...scheduled, status: 'in_progress', assigneeId: null }).find((option) => option.status === 'done')).toEqual({
      status: 'done', action: 'complete', autoClaim: true,
    })
  })

  it.each([
    ['todo', 'in_progress', 'start'],
    ['in_progress', 'done', 'complete'],
    ['done', 'todo', 'reopen'],
  ] as const)('uses the supported event from %s to %s', (status, target, action) => {
    expect(taskStatusOptions({ ...scheduled, status }).find((option) => option.status === target)?.action).toBe(action)
  })

  it('does not offer reopening into backlog when a completed task has no schedule', () => {
    const options = taskStatusOptions({ ...scheduled, status: 'done', plannedStartOn: null })
    expect(options.map((option) => option.status)).toEqual(['todo', 'in_progress'])
    expect(options.some((option) => option.action)).toBe(false)
  })

  it.each([
    ['todo', 'done'],
    ['in_progress', 'todo'],
    ['done', 'in_progress'],
  ] as const)('disables the unsupported transition from %s to %s', (status, target) => {
    expect(taskStatusOptions({ ...scheduled, status }).find((option) => option.status === target)?.action).toBe(null)
  })
})
