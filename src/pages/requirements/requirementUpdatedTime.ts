// Compare local calendar dates, not elapsed 24-hour intervals (DST and midnight).
export function requirementUpdatedTime(value: string, locale: string, now = new Date()): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return '—'
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000
  const days = day(now) - day(date)
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (days === 1 || days === 2) return relative.format(-days, 'day')
  if (days !== 0) return new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000)
  if (minutes < 1) return locale.startsWith('zh') ? '刚刚' : 'just now'
  return minutes < 60 ? relative.format(-minutes, 'minute') : relative.format(-Math.floor(minutes / 60), 'hour')
}
