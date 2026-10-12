import { describe, expect, it } from 'vitest'
import {
  estimateInputFromMinutes,
  estimateSizeHint,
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
      ok: true,
      estimate: { optimistic: 60, likely: 240, pessimistic: 481 },
    })
  })

  it('saves estimates longer than a day or a week', () => {
    expect(estimateInputFromMinutes('600', '960', '3000')).toEqual({
      ok: true,
      estimate: { optimistic: 600, likely: 960, pessimistic: 3000 },
    })
  })

  it('distinguishes oversized work from a pessimistic overrun risk', () => {
    expect(estimateSizeHint(480, 480)).toBeNull()
    expect(estimateSizeHint(280, 600)).toBe('risk')
    expect(estimateSizeHint(1040, 1800)).toBe('split')
  })

  it('computes PERT in the same unit as the inputs', () => {
    expect(pertHours(30, 60, 120)).toBe((30 + 120 + 240) / 6)
  })
})
