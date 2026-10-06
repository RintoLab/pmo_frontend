import { expect, it } from 'vitest'
import type { Requirement } from '@/types/requirements'
import type { Task } from '@/types/tasks'
import { requirementTaskGroups } from './requirementTaskGroups'

const requirement = (id: string, parent_id: string | null = null, archived_at: string | null = null) => ({ id, parent_id, archived_at }) as Requirement
const task = (id: string, requirement_id: string) => ({ id, requirement_id }) as Task

it('groups executable tasks by requirement ancestry', () => {
  const groups = requirementTaskGroups([
    requirement('root'), requirement('child', 'root'), requirement('leaf', 'child'), requirement('other'),
  ], [task('one', 'leaf'), task('two', 'other')])
  expect(groups.map((group) => group.taskCount)).toEqual([1, 1])
  expect(groups[0].tasks).toEqual([])
  expect(groups[0].children[0].children[0].tasks.map((item) => item.id)).toEqual(['one'])
  expect(groups[1].tasks.map((item) => item.id)).toEqual(['two'])
})

it('keeps empty requirements and archived ancestors without counting work twice', () => {
  const groups = requirementTaskGroups([
    requirement('root', null, '2026-10-01'), requirement('child', 'root', '2026-10-01'), requirement('empty'),
  ], [task('one', 'child'), task('two', 'child')])
  expect(groups.map((group) => group.taskCount)).toEqual([2, 0])
  expect(groups[0].children[0].requirement.archived_at).toBeTruthy()
  expect(groups[1].tasks).toEqual([])
})

it('retains a group with an unavailable parent but refuses to silently drop tasks with missing owners', () => {
  expect(requirementTaskGroups([requirement('child', 'missing')], [task('one', 'child')])[0].taskCount).toBe(1)
  expect(() => requirementTaskGroups([], [task('one', 'missing')])).toThrow('Missing requirement')
})
