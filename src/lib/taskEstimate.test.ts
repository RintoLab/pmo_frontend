import { describe, expect, it } from 'vitest'
import {
  estimateInputFromMinutes,
  hoursToMinutes,
  minutesToHours,
  parseActualMinutesInput,
  parseHourInput,
  pertHours,
} from '@/lib/taskEstimate'

describe('taskEstimate', () => {
  it('converts hours and minutes', () => {
    expect(hoursToMinutes(1.5)).toBe(90)
    expect(minutesToHours(90)).toBe(1.5)
    expect(minutesToHours(null)).toBe(0)
  })

  it('parses numeric inputs', () => {
    expect(parseHourInput('')).toBeNull()
    expect(parseHourInput(' 1.5 ')).toBe(1.5)
    expect(parseHourInput('-1')).toBeNull()
    expect(parseHourInput('nope')).toBeNull()
  })

  it('saves actual time as minutes without multiplying by 60', () => {
    expect(parseActualMinutesInput('90')).toBe(90)
    expect(minutesToHours(parseActualMinutesInput('90'))).toBe(1.5)
    expect(parseActualMinutesInput('0')).toBe(0)
    expect(parseActualMinutesInput(' 45 ')).toBe(45)
    expect(parseActualMinutesInput('1.5')).toBe(2)
    expect(parseActualMinutesInput('')).toBeNull()
    expect(parseActualMinutesInput('-1')).toBeNull()
    expect(parseActualMinutesInput('nope')).toBeNull()
    expect(parseActualMinutesInput('Infinity')).toBeNull()
  })

  it('builds a three-point estimate in minutes', () => {
    expect(estimateInputFromMinutes('30', '60', '120')).toEqual({
      ok: true,
      estimate: { optimistic: 30, likely: 60, pessimistic: 120 },
    })
    expect(estimateInputFromMinutes('', '60', '120')).toEqual({
      ok: false,
      reason: 'incomplete',
    })
    expect(estimateInputFromMinutes('120', '60', '30')).toEqual({
      ok: false,
      reason: 'invalid',
    })
    expect(estimateInputFromMinutes('60', '240', '481')).toEqual({
      ok: false,
      reason: 'too_large',
    })
  })

  it('computes PERT in the same unit as the inputs', () => {
    expect(pertHours(30, 60, 120)).toBe((30 + 120 + 240) / 6)
  })
})
