import { expect, it } from 'vitest'
import { canEstimateDifficulty, canEstimateTime } from '@/lib/taskEstimation'

it('estimates only missing task measurements', () => {
  expect(canEstimateDifficulty({ difficulty: null })).toBe(true)
  expect(canEstimateDifficulty({ difficulty: 5 })).toBe(false)
  expect(canEstimateTime({ hasEstimate: false })).toBe(true)
  expect(canEstimateTime({ hasEstimate: true })).toBe(false)
})
