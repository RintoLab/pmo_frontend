import { describe, expect, it } from 'vitest'
import { parseTask } from '@/api/tasks'
import type { RequirementOverview } from '@/types/requirements'
import { planningRequirementGroups } from './planningRequirements'

const requirement = (id: string, parent_id: string | null = null, overrides: Partial<RequirementOverview> = {}) => ({
  id, parent_id, project_id: 'p1', title: id, status: 'draft', archived_at: null,
  project: { id: 'p1', name: 'Project', slug: 'project', status: 'active' },
  // Deliberately includes already scheduled work; never use this to preview an addition.
  workload: { task_count: 100, estimate: { remaining: { expected: 9999 } } },
  ...overrides,
}) as RequirementOverview
const task = (id: string, requirement_id: string, overrides = {}) => parseTask({
  id, requirement_id, project_id: 'p1', repo_id: 'repo', title: id, status: 'open',
  planned_start_on: null, estimate: { optimistic: 30, likely: 30, pessimistic: 30, expected: 30 },
  ...overrides,
})!

describe('planning requirement preview', () => {
  it('includes draft, analyzed and active descendants, counting each pending task once', () => {
    const { groups, ungrouped } = planningRequirementGroups([
      requirement('root'), requirement('child', 'root', { status: 'analyzed' }),
      requirement('leaf', 'child', { status: 'active' }),
    ], [task('a', 'leaf'), task('b', 'leaf', { status: 'in_progress', estimate: null })])
    expect(groups[0]).toMatchObject({ pendingCount: 2, estimatedMinutes: 30, unestimatedCount: 1 })
    expect(groups[0].children[0].children[0].tasks.map((row) => row.id)).toEqual(['a', 'b'])
    expect(ungrouped).toEqual([])
  })

  it('excludes scheduled and terminal tasks from both count and estimate', () => {
    const { groups } = planningRequirementGroups([requirement('root')], [
      task('pending', 'root'), task('scheduled', 'root', { planned_start_on: '2026-10-19' }),
      task('done', 'root', { status: 'done' }), task('cancelled', 'root', { status: 'cancelled' }),
    ])
    expect(groups[0]).toMatchObject({ pendingCount: 1, estimatedMinutes: 30, unestimatedCount: 0 })
    expect(groups[0].tasks.map((row) => row.id)).toEqual(['pending'])
  })

  it.each([
    { status: 'completed' as const }, { status: 'cancelled' as const },
    { archived_at: '2026-10-01' },
    { project: { id: 'p1', name: 'Project', slug: 'project', status: 'archived' as const } },
  ])('excludes ineligible branches and their descendants: %j', (overrides) => {
    const { groups, ungrouped } = planningRequirementGroups([
      requirement('root'), requirement('closed', 'root', overrides), requirement('leaf', 'closed'),
      requirement('open', 'root'),
    ], [task('excluded', 'leaf'), task('included', 'open')])
    expect(groups[0].pendingCount).toBe(1)
    expect(groups[0].children.map((row) => row.requirement.id)).toEqual(['open'])
    expect(ungrouped.map((row) => row.id)).toEqual(['excluded'])
  })

  it('does not offer orphan requirements, preserving single tasks when ancestry is unavailable', () => {
    const rows = [task('orphan', 'child'), task('unknown', 'missing')]
    expect(planningRequirementGroups([requirement('child', 'archived-parent')], rows))
      .toEqual({ groups: [], ungrouped: rows })
  })

  it('keeps a wholly unestimated requirement draggable, and hides groups without backlog tasks', () => {
    expect(planningRequirementGroups([requirement('root')], [task('a', 'root', { estimate: null })]).groups[0])
      .toMatchObject({ pendingCount: 1, estimatedMinutes: 0, unestimatedCount: 1 })
    expect(planningRequirementGroups([requirement('root')], []).groups).toEqual([])
  })

  it('keeps project-filtered tasks within their own tree', () => {
    const requirements = [requirement('root'), requirement('other', null, { project_id: 'p2' })]
    expect(planningRequirementGroups(requirements, [task('a', 'root')]).groups.map((row) => row.requirement.id)).toEqual(['root'])
  })
})
