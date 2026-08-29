import { describe, expect, it } from 'vitest'
import { formatTimeAgo } from '@/lib/format'

describe('formatTimeAgo', () => {
  const now = new Date('2026-08-29T12:00:00Z')

  it('keeps repository timestamps relative beyond the current day', () => {
    expect(formatTimeAgo('2026-08-26T12:00:00Z', 'zh-CN', now)).toBe('3天前')
    expect(formatTimeAgo('2026-08-26T12:00:00Z', 'en-US', now)).toBe(
      '3 days ago',
    )
  })

  it('handles recent and invalid values', () => {
    expect(formatTimeAgo('2026-08-29T11:59:45Z', 'zh-CN', now)).toBe('刚刚')
    expect(formatTimeAgo('not-a-date', 'zh-CN', now)).toBe('not-a-date')
    expect(formatTimeAgo(null, 'zh-CN', now)).toBe('—')
  })
})
