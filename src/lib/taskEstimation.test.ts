import { describe, expect, it } from 'vitest'
import { canEstimateDifficulty, canEstimateTime } from '@/lib/taskEstimation'

describe('canEstimateDifficulty', () => {
  it('is for empty work or a cover with unrated children', () => {
    expect(
      canEstimateDifficulty({ kind: 'work', difficulty: null, unrated_tasks: null }),
    ).toBe(true)
    expect(
      canEstimateDifficulty({ kind: 'work', difficulty: 5, unrated_tasks: null }),
    ).toBe(false)
    expect(
      canEstimateDifficulty({ kind: 'summary', difficulty: null, unrated_tasks: 2 }),
    ).toBe(true)
    expect(
      canEstimateDifficulty({ kind: 'summary', difficulty: null, unrated_tasks: 0 }),
    ).toBe(false)
  })
})

describe('canEstimateTime', () => {
  it('is for empty work or a cover with unestimated children', () => {
    expect(
      canEstimateTime({ kind: 'work', hasEstimate: false, unestimated_tasks: null }),
    ).toBe(true)
    expect(
      canEstimateTime({ kind: 'work', hasEstimate: true, unestimated_tasks: null }),
    ).toBe(false)
    expect(
      canEstimateTime({ kind: 'summary', hasEstimate: true, unestimated_tasks: 3 }),
    ).toBe(true)
    expect(
      canEstimateTime({ kind: 'summary', hasEstimate: false, unestimated_tasks: 0 }),
    ).toBe(false)
  })
})
