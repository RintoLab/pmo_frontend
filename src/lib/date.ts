const MS_PER_DAY = 86_400_000

export function todayIso(now = new Date()): string {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function parseIsoDay(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isNaN(date.getTime()) ? null : date
}

export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export function addDays(value: string, amount: number): string {
  const date = parseIsoDay(value)
  if (!date) return value
  date.setUTCDate(date.getUTCDate() + amount)
  return isoDay(date)
}

/** 返回日期所在月份的第一天。 */
export function monthStart(value: string): string {
  const date = parseIsoDay(value)
  if (!date) return value
  date.setUTCDate(1)
  return isoDay(date)
}

/** 按自然月移动，并始终返回目标月份的第一天。 */
export function shiftMonth(value: string, amount: number): string {
  const date = parseIsoDay(value)
  if (!date) return value
  date.setUTCDate(1)
  date.setUTCMonth(date.getUTCMonth() + amount)
  return isoDay(date)
}

/** 返回日期所在周的周一。 */
export function mondayOf(value: string): string {
  const date = parseIsoDay(value)
  if (!date) return value
  const day = date.getUTCDay()
  date.setUTCDate(date.getUTCDate() - (day === 0 ? 6 : day - 1))
  return isoDay(date)
}

export function daysBetween(from: string, to: string): number {
  const start = parseIsoDay(from)
  const end = parseIsoDay(to)
  if (!start || !end) return 0
  return Math.round((end.getTime() - start.getTime()) / MS_PER_DAY)
}

export function eachDay(from: string, count: number): string[] {
  return Array.from({ length: Math.max(0, count) }, (_, index) => addDays(from, index))
}

export function formatIsoDay(
  value: string,
  locale: string,
  options: Intl.DateTimeFormatOptions = { month: 'numeric', day: 'numeric' },
): string {
  const date = parseIsoDay(value)
  return date
    ? date.toLocaleDateString(locale, { ...options, timeZone: 'UTC' })
    : value
}

export function formatWeekRange(monday: string, locale: string): string {
  return `${formatIsoDay(monday, locale)} – ${formatIsoDay(addDays(monday, 6), locale)}`
}

export function weekdayLabel(value: string, locale: string): string {
  return formatIsoDay(value, locale, { weekday: 'short' })
}
