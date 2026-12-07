import { getSchedule, listCalendarDays } from './schedule'
import { addDays, isoDay, mondayOf } from '@/lib/date'
import { firstAvailablePlanDay } from '@/lib/firstAvailablePlanDay'

export async function readFirstAvailableDay() {
  // Use the packer's UTC cutoff, independent of the browsed week. Only extend
  // to the supported yearly schedule horizon if the first four weeks are full.
  const today = isoDay(new Date())
  const monday = mondayOf(today)
  for (const [firstWeek, endWeek] of [[0, 4], [4, 52]]) {
    const window = { from: addDays(monday, firstWeek * 7), to: addDays(monday, endWeek * 7 - 1) }
    const [schedule, calendar] = await Promise.all([getSchedule(window), listCalendarDays(window)])
    const day = firstAvailablePlanDay(schedule.data, calendar.data, today)
    if (day) return day
  }
  return null
}
