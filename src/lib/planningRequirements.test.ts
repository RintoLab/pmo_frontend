import { describe, expect, it } from 'vitest'
import type { PlanningRequirement } from '@/types/requirementSchedule'
import { planningRequirementGroups } from './planningRequirements'

const leaf = (id: string, parent_id: string | null = null, expected: number | null = 30, overrides: Partial<PlanningRequirement> = {}): PlanningRequirement => ({
  id, parent_id, title: id, status: 'backlog', archived_at: null, child_count: 0,
  priority: 2,
  tracking: { kind: 'leaf', as_of: '', status_since: null, effective_minutes: 200,
    estimate: expected === null ? null : { optimistic: expected, likely: expected, pessimistic: expected, expected, difficulty: 1 } },
  planned_start_on: null, ...overrides,
})

describe('planning requirement preview', () => {
  it('counts each pending leaf, excludes scheduled siblings, and distinguishes zero from missing estimates', () => {
    const [root] = planningRequirementGroups([
      leaf('root', null, 999, { child_count: 4 }),
      leaf('zero', 'root', 0),
      leaf('estimated', 'root', 10),
      leaf('missing', 'root', null),
      leaf('scheduled', 'root', 20, { planned_start_on: '2026-12-04' }),
    ]).eligible
    expect(root).toMatchObject({ pendingCount: 3, estimatedMinutes: 10, unestimatedCount: 1 })
    expect(root.children.map(child => child.requirement.id)).toEqual(['zero', 'estimated', 'missing'])
  })

  it.each([
    { status: 'done' as const }, { status: 'cancelled' as const }, { archived_at: '2026-10-01' },
  ])('excludes ineligible branches and never promotes a parent to a leaf: %j', overrides => {
    expect(planningRequirementGroups([
      leaf('root', null, 10, { child_count: 1 }),
      leaf('closed', 'root', null, { ...overrides, child_count: 1 }),
      leaf('hidden', 'closed'), leaf('orphan', 'missing'),
      leaf('omitted-children', null, 50, { child_count: 1 }),
    ]).eligible).toEqual([])
  })

  it.each(['done', 'cancelled'] as const)('shows an unscheduled leaf under a %s ancestor outside candidates', status => {
    const rows = [leaf('root', null, null, { status, child_count: 1 }),
      leaf('open-parent', 'root', null, { child_count: 2 }), leaf('pending', 'open-parent'),
      leaf('allocated', 'open-parent', 30, { planned_start_on: '2026-12-11' })]
    expect(planningRequirementGroups(rows).eligible).toEqual([])
    expect(planningRequirementGroups(rows).blocked.map(row => row.id)).toEqual(['pending'])
    expect(planningRequirementGroups([{ ...rows[0], status: 'todo' }, ...rows.slice(1)]).eligible[0].pendingCount).toBe(1)
  })

  it('keeps an unestimated real leaf in Backlog, without converting actual to estimated work', () => {
    expect(planningRequirementGroups([leaf('no-estimate', null, null)]).eligible[0])
      .toMatchObject({ pendingCount: 1, estimatedMinutes: 0, unestimatedCount: 1, children: [] })
  })
})
