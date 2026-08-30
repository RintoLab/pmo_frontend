import { describe, expect, it } from 'vitest'
import { monthStart, shiftMonth } from '@/lib/date'

describe('calendar month helpers', () => {
  it('normalizes a day to the first day of its month', () => {
    expect(monthStart('2026-08-29')).toBe('2026-08-01')
  })

  it('moves across year boundaries from a stable month start', () => {
    expect(shiftMonth('2026-01-31', -1)).toBe('2025-12-01')
    expect(shiftMonth('2026-12-15', 1)).toBe('2027-01-01')
  })

  it('keeps invalid values unchanged', () => {
    expect(monthStart('not-a-day')).toBe('not-a-day')
    expect(shiftMonth('not-a-day', 1)).toBe('not-a-day')
  })
})
