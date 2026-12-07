import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { ScheduleBoard } from '@/components/planning/ScheduleBoard'
import { PlanningActions } from '@/components/planning/planningActions'
import { translate } from '@/i18n'
import { I18nContext } from '@/i18n/context'
import type { PlanningRequirement, RequirementScheduleWeek } from '@/types/requirementSchedule'

const noop = () => undefined
const requirement: PlanningRequirement = {
  id: 'leaf', project_id: 'project', parent_id: null, child_count: 0, priority: 2, title: 'Deliver leaf',
  project: { id: 'project', slug: 'project', name: 'Project', status: 'active' },
  status: 'executing', archived_at: null, planned_start_on: '2026-12-11',
  tracking: { kind: 'leaf', as_of: '', status_since: null, effective_minutes: 200,
    estimate: { optimistic: 10, likely: 10, pessimistic: 10, expected: 10, difficulty: 1 } },
}

describe('ScheduleBoard requirement allocations', () => {
  it('keeps day allocations separate from actual, estimate, and overrun; all cards reference the same leaf', () => {
    const weeks: RequirementScheduleWeek[] = [
      { week: '2026-12-07', capacity: 480, allocated: 10, calendar_known: true, days: [
        { day: '2026-12-11', capacity: 480, allocated: 10, calendar_known: true, allocations: [{ day: '2026-12-11', minutes: 10, requirement_id: 'leaf' }] },
        { day: '2026-12-14', capacity: 480, allocated: 0, calendar_known: true, allocations: [{ day: '2026-12-14', minutes: 0, requirement_id: 'leaf' }] },
      ] },
    ]
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <I18nContext.Provider value={{ locale: 'zh-CN', setLocale: noop, t: (key, params) => translate('zh-CN', key, params) }}>
          <PlanningActions value={{ busy: false, movingId: null, autoPlace: noop, remove: noop, chooseDate: noop }}>
            <ScheduleBoard weeks={weeks} requirements={new Map([['leaf', requirement]])} calendarDays={[]} onAdd={noop} onMove={noop} />
          </PlanningActions>
        </I18nContext.Provider>
      </MemoryRouter>,
    )
    expect(html.match(/href="\/requirements\/leaf"/g)).toHaveLength(2)
    expect(html.match(/data-scheduled-requirement-id="leaf"/g)).toHaveLength(2)
    for (const label of ['分配 10m', '分配 0m', '预计 10m', '实际 200m', '超出估时 190m', '改期：Deliver leaf', '从排期移出：Deliver leaf']) expect(html).toContain(label)
    expect(html).not.toContain('task')
  })
})
