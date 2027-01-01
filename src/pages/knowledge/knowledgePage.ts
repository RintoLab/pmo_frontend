import { daysBetween, todayIso } from '@/lib/date'
import type { I18nContextValue } from '@/i18n/context'

export function updateLabel(timestamp: number, today: string, t: I18nContextValue['t']) {
  const day = todayIso(new Date(timestamp))
  const age = daysBetween(day, today)
  if (age === 0) return t('conv.date.today')
  if (age === 1) return t('conv.date.yesterday')
  if (age === 2) return t('knowledge.dayBeforeYesterday')
  if (age >= 3 && age < 7) return t('knowledge.withinWeek')
  const anniversary = String(Number(day.slice(0, 4)) + 1) + day.slice(4)
  return today >= anniversary ? day : day.slice(5)
}
