import { afterEach, describe, expect, it } from 'vitest'
import {
  clearCachedEstimationJobId,
  getCachedEstimationJobId,
  setCachedEstimationJobId,
} from '@/lib/estimationJobCache'

const store = new Map<string, string>()

const memoryStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    store.set(key, value)
  },
  removeItem: (key: string) => {
    store.delete(key)
  },
}

afterEach(() => {
  store.clear()
})

Object.defineProperty(globalThis, 'localStorage', {
  value: memoryStorage,
  configurable: true,
})

describe('estimationJobCache', () => {
  it('stores a job id per task and kind', () => {
    setCachedEstimationJobId('t-sum', 'difficulty', 4242)
    setCachedEstimationJobId('t-sum', 'time', 4243)
    expect(getCachedEstimationJobId('t-sum', 'difficulty')).toBe(4242)
    expect(getCachedEstimationJobId('t-sum', 'time')).toBe(4243)
    expect(getCachedEstimationJobId('t-work', 'difficulty')).toBeNull()
  })

  it('clears one slot without touching the other', () => {
    setCachedEstimationJobId('t-sum', 'difficulty', 4242)
    setCachedEstimationJobId('t-sum', 'time', 4243)
    clearCachedEstimationJobId('t-sum', 'difficulty')
    expect(getCachedEstimationJobId('t-sum', 'difficulty')).toBeNull()
    expect(getCachedEstimationJobId('t-sum', 'time')).toBe(4243)
  })

  it('ignores non-integer ids', () => {
    setCachedEstimationJobId('t-sum', 'difficulty', 1.5)
    expect(getCachedEstimationJobId('t-sum', 'difficulty')).toBeNull()
  })
})
