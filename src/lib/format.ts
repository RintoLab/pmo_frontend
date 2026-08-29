export function formatDateTime(
  value: string | null | undefined,
  locale: string = 'zh-CN',
): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

/**
 * 相对时间：一小时内相对，当天显示时刻，更早显示日期。
 */
export function formatRelativeTime(
  value: string | null | undefined,
  locale: string = 'zh-CN',
  now: Date = new Date(),
): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value

  const diffMs = now.getTime() - date.getTime()
  const abs = Math.abs(diffMs)
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour

  if (abs < minute) {
    return locale.startsWith('zh') ? '刚刚' : 'just now'
  }
  if (abs < hour) {
    const n = Math.floor(abs / minute)
    return locale.startsWith('zh') ? `${n} 分钟前` : `${n}m ago`
  }

  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()

  if (sameDay || abs < day) {
    return new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
    }).format(date)
  }

  if (date.getFullYear() === now.getFullYear()) {
    return new Intl.DateTimeFormat(locale, {
      month: '2-digit',
      day: '2-digit',
    }).format(date)
  }

  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

export function formatTimeAgo(
  value: string | null | undefined,
  locale: string = 'zh-CN',
  now: Date = new Date(),
): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value

  const diffSeconds = (date.getTime() - now.getTime()) / 1_000
  const absSeconds = Math.abs(diffSeconds)
  if (absSeconds < 60) return locale.startsWith('zh') ? '刚刚' : 'just now'

  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['year', 365 * 24 * 60 * 60],
    ['month', 30 * 24 * 60 * 60],
    ['day', 24 * 60 * 60],
    ['hour', 60 * 60],
    ['minute', 60],
  ]
  const [unit, seconds] = units.find(([, size]) => absSeconds >= size) ??
    (['minute', 60] as const)
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(
    Math.round(diffSeconds / seconds),
    unit,
  )
}

export function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}
