import { describe, expect, it } from 'vitest'
import type { CalendarDay, ScheduleWeek } from '@/types/schedule'
import { firstAvailablePlanDay } from './firstAvailablePlanDay'

const week: ScheduleWeek = { week: '2026-12-07', capacity: 2400, allocated: 0, calendar_known: true, days: [], blocked: [], overflow: [] }
function exception(day: string, capacity: number): CalendarDay {
  return { day, base_capacity_minutes: 480, capacity_minutes: capacity, kind: null, leave: null, inserted_at: null, updated_at: null, name: null }
}

describe('first available not-before date', () => {
  it('skips past, fully allocated and leave days; can start on a partially allocated day', () => {
    const rows = [{ ...week, days: [
      { day: '2026-12-08', capacity: 480, allocated: 480, tasks: [] },
      { day: '2026-12-10', capacity: 100, allocated: 99, tasks: [] },
    ] }]
    expect(firstAvailablePlanDay(rows, [exception('2026-12-09', 0)], '2026-12-08')).toBe('2026-12-10')
  })
  it('recognizes an empty ordinary weekday and a working weekend, without assuming 480 minutes', () => {
    expect(firstAvailablePlanDay([week], [], '2026-12-07')).toBe('2026-12-07')
    expect(firstAvailablePlanDay([week], [exception('2026-12-13', 20)], '2026-12-12')).toBe('2026-12-13')
  })
  it('continues across full weeks and does not invent a day when there is no capacity', () => {
    const full = { ...week, allocated: week.capacity }
    const next = { ...week, week: '2026-12-14' }
    expect(firstAvailablePlanDay([full, next], [exception(next.week, 0)], week.week)).toBe('2026-12-15')
    expect(firstAvailablePlanDay([full], [], week.week)).toBeNull()
    expect(firstAvailablePlanDay([week], [], '2026-12-12')).toBeNull()
  })
})
