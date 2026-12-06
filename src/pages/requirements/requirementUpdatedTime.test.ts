import { expect, it } from 'vitest'
import { requirementUpdatedTime } from './requirementUpdatedTime'

it('uses elapsed whole minutes and hours only within the local calendar day', () => {
  const now = new Date(2026, 11, 1, 10)
  const ago = (seconds: number) => requirementUpdatedTime(new Date(+now - seconds * 1000).toISOString(), 'zh-CN', now)
  expect(ago(59)).toBe('刚刚')
  expect(ago(119)).toBe('1分钟前')
  expect(ago(7199)).toBe('1小时前')
})

it('checks local-day boundaries before elapsed duration, including month changes', () => {
  const now = new Date(2026, 11, 1, 0, 0, 10)
  const format = (date: Date) => requirementUpdatedTime(date.toISOString(), 'zh-CN', now)
  expect(format(new Date(+now - 20_000))).toBe('昨天')
  expect(format(new Date(2026, 10, 29, 23, 59))).toBe('前天')
  expect(format(new Date(2026, 10, 28))).toContain('2026')
})
