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
  id: 'leaf', parent_id: null, child_count: 0, priority: 2, title: 'Deliver leaf',
  status: 'in_progress', archived_at: null, planned_start_on: '2026-12-11',
  tracking: { kind: 'leaf', as_of: '', status_since: null, effective_minutes: 200,
    estimate: { optimistic: 10, likely: 10, pessimistic: 10, expected: 10, difficulty: 1 } },
}

function renderBoard(weeks: RequirementScheduleWeek[], today = '2026-12-09', rows = [requirement]) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <I18nContext.Provider value={{ locale: 'zh-CN', setLocale: noop, t: (key, params) => translate('zh-CN', key, params) }}>
        <PlanningActions value={{ busy: false, movingId: null, autoPlace: noop, remove: noop, chooseDate: noop }}>
          <ScheduleBoard weeks={weeks} today={today} requirements={new Map(rows.map(row => [row.id, row]))} calendarDays={[]} onAdd={noop} onMove={noop} />
        </PlanningActions>
      </I18nContext.Provider>
    </MemoryRouter>,
  )
}

describe('ScheduleBoard requirement allocations', () => {
  it('summarizes only this week using each server day’s calendar capacity, not unallocated minutes', () => {
    const days = [480, 480, 480, 0, 240, 480, 0].map((capacity, index) => ({
      day: `2026-12-${String(7 + index).padStart(2, '0')}`,
      capacity, conflict_minutes: index === 2 ? 30 : 0, allocated: index === 2 ? capacity + 30 : 0,
      calendar_known: false, allocations: [],
    }))
    const weeks = [
      { week: '2026-12-07', conflict_minutes: 30, allocated: 510, capacity: 2160, calendar_known: false, days },
      { week: '2026-12-14', conflict_minutes: 0, allocated: 0, capacity: 2400, calendar_known: true, days: [] },
    ]
    const html = renderBoard(weeks, '2026-12-09')
    // Wed is over capacity but working; Fri has partial leave; Sat is a make-up day.
    expect(html.match(/本周剩余工作日：3 天/g)).toHaveLength(1)
    expect(html).toContain('全周容量')
    expect(html).toContain('510m / 2160m')
    expect(html).toContain('日历未知')
    expect(html.match(/超容 30m/g)).toHaveLength(2)
    expect(html.match(/aria-current="date"/g)).toHaveLength(1)
    expect(html).toContain('dateTime="2026-12-09" aria-current="date"')
    expect(renderBoard(weeks, '2026-12-13')).toContain('本周剩余工作日：0 天')
  })


  it.each(['done', 'cancelled'] as const)('keeps Wednesday capacity and disables moves under a %s ancestor', status => {
    const day = { day: '2026-12-09', conflict_minutes: 0, capacity: 480, allocated: 90, calendar_known: true,
      allocations: [{ day: '2026-12-09', minutes: 90, requirement_id: 'leaf' }] }
    const weeks = [{ week: '2026-12-07', conflict_minutes: 0, capacity: 480, allocated: 90, calendar_known: true, days: [day] }]
    const html = renderBoard(weeks, day.day, [{ ...requirement, parent_id: 'parent' }, { ...requirement, id: 'parent', status }])
    expect(html).toContain('90/480m')
    expect(html).toContain('分配 90m')
    expect(html).toContain('上级已结束，需重开后排期。')
    expect(html).toMatch(/data-scheduled-requirement-id="leaf" draggable="false"/)
    expect(html).toContain('href="/requirements/leaf"')
  })

  it('keeps day allocations separate from actual, estimate, and overrun; all cards reference the same leaf', () => {
    const weeks: RequirementScheduleWeek[] = [
      { week: '2026-12-07', conflict_minutes: 0, capacity: 480, allocated: 10, calendar_known: true, days: [
        { day: '2026-12-11', conflict_minutes: 0, capacity: 480, allocated: 10, calendar_known: true, allocations: [{ day: '2026-12-11', minutes: 10, requirement_id: 'leaf' }] },
        { day: '2026-12-14', conflict_minutes: 0, capacity: 480, allocated: 0, calendar_known: true, allocations: [{ day: '2026-12-14', minutes: 0, requirement_id: 'leaf' }] },
      ] },
    ]
    const html = renderBoard(weeks)
    expect(html.match(/href="\/requirements\/leaf"/g)).toHaveLength(2)
    expect(html.match(/data-scheduled-requirement-id="leaf"/g)).toHaveLength(2)
    for (const label of ['分配 10m', '分配 0m', '预计 10m', '实际 200m', '超出估时 190m', '改期：Deliver leaf', '从排期移出：Deliver leaf']) expect(html).toContain(label)
    expect(html).not.toContain('task')
  })
})
