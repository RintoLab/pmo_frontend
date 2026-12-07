import { describe, expect, it } from 'vitest'
import type { PlanningRequirement } from '@/types/requirementSchedule'
import { planningRequirementGroups } from './planningRequirements'

const leaf = (id: string, parent_id: string | null = null, expected: number | null = 30, overrides: Partial<PlanningRequirement> = {}): PlanningRequirement => ({
  id, parent_id, project_id: 'p1', title: id, status: 'waiting_analysis', archived_at: null, child_count: 0,
  priority: 2, project: { id: 'p1', name: 'Project', slug: 'project', status: 'active' },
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
    ])
    expect(root).toMatchObject({ pendingCount: 3, estimatedMinutes: 10, unestimatedCount: 1 })
    expect(root.children.map(child => child.requirement.id)).toEqual(['zero', 'estimated', 'missing'])
  })

  it.each([
    { status: 'completed' as const }, { status: 'cancelled' as const }, { archived_at: '2026-10-01' },
    { project: { id: 'p1', name: 'Project', slug: 'project', status: 'archived' as const } },
  ])('excludes ineligible branches and never promotes a parent to a leaf: %j', overrides => {
    expect(planningRequirementGroups([
      leaf('root', null, 10, { child_count: 1 }),
      leaf('closed', 'root', null, { ...overrides, child_count: 1 }),
      leaf('hidden', 'closed'), leaf('orphan', 'missing'),
      leaf('omitted-children', null, 50, { child_count: 1 }),
    ])).toEqual([])
  })

  it('keeps an unestimated real leaf in Backlog, without converting actual to estimated work', () => {
    expect(planningRequirementGroups([leaf('no-estimate', null, null)])[0])
      .toMatchObject({ pendingCount: 1, estimatedMinutes: 0, unestimatedCount: 1, children: [] })
  })
})
