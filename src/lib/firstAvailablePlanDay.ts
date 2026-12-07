import type { CalendarDay, ScheduleWeek } from '@/types/schedule'
import { eachDay } from './date'

/** A shortcut chooses a not-before date; only the service packs individual minutes. */
export function firstAvailablePlanDay(weeks: ScheduleWeek[], exceptions: CalendarDay[], today: string) {
  const calendar = new Map(exceptions.map(row => [row.day, row.capacity_minutes]))
  for (const week of weeks) { // GET /schedule returns weeks earliest first.
    if (week.capacity <= week.allocated) continue
    const packed = new Map(week.days.map(row => [row.day, row]))
    for (const day of eachDay(week.week, 7)) {
      if (day < today) continue
      const allocation = packed.get(day)
      if (allocation) {
        if (allocation.allocated < allocation.capacity) return day
      } else {
        // /schedule omits unallocated days; /calendar/days returns only exceptions.
        // An ordinary empty weekday has space. Don't assume a fixed number of minutes.
        const capacity = calendar.get(day)
        const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
        if (capacity !== undefined ? capacity > 0 : weekday > 0 && weekday < 6) return day
      }
    }
  }
  return null
}
