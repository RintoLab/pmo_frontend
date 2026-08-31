import { afterEach, describe, expect, it } from 'vitest'
import {
  clearCachedReviewJob,
  getCachedReviewJob,
  setCachedReviewJob,
} from '@/lib/reviewJobCache'

const STORAGE_KEY = 'pmo-review-jobs'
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

describe('reviewJobCache', () => {
  it('round-trips a job id and its annotation snapshot per document', () => {
    setCachedReviewJob('doc-a', 4227, ['ann-1', 'ann-2'])
    setCachedReviewJob('doc-b', 4228, [])
    expect(getCachedReviewJob('doc-a')).toEqual({
      jobId: 4227,
      before: ['ann-1', 'ann-2'],
    })
    expect(getCachedReviewJob('doc-b')).toEqual({ jobId: 4228, before: [] })
    expect(getCachedReviewJob('doc-c')).toBeNull()
  })

  it('clears one document without touching the others', () => {
    setCachedReviewJob('doc-a', 4227, ['ann-1'])
    setCachedReviewJob('doc-b', 4228, ['ann-2'])
    clearCachedReviewJob('doc-a')
    expect(getCachedReviewJob('doc-a')).toBeNull()
    expect(getCachedReviewJob('doc-b')).toEqual({ jobId: 4228, before: ['ann-2'] })
  })

  it('drops the storage key once the last entry is cleared', () => {
    setCachedReviewJob('doc-a', 4227, ['ann-1'])
    clearCachedReviewJob('doc-a')
    expect(store.has(STORAGE_KEY)).toBe(false)
  })

  it('refuses ids that cannot be a job', () => {
    setCachedReviewJob('doc-a', 0, [])
    setCachedReviewJob('doc-b', -1, [])
    setCachedReviewJob('doc-c', 1.5, [])
    setCachedReviewJob('', 4227, [])
    expect(getCachedReviewJob('doc-a')).toBeNull()
    expect(getCachedReviewJob('doc-b')).toBeNull()
    expect(getCachedReviewJob('doc-c')).toBeNull()
    expect(getCachedReviewJob('')).toBeNull()
  })

  it('keeps the job id when the snapshot is too large to be worth storing', () => {
    const huge = Array.from({ length: 1001 }, (_, i) => `ann-${i}`)
    setCachedReviewJob('doc-a', 4227, huge)
    expect(getCachedReviewJob('doc-a')).toEqual({ jobId: 4227, before: [] })
  })

  it('survives garbage in storage', () => {
    store.set(STORAGE_KEY, 'not json')
    expect(getCachedReviewJob('doc-a')).toBeNull()

    store.set(STORAGE_KEY, JSON.stringify(['nope']))
    expect(getCachedReviewJob('doc-a')).toBeNull()

    store.set(
      STORAGE_KEY,
      JSON.stringify({
        'doc-a': { jobId: 'x', before: [] },
        'doc-b': { jobId: 4228, before: 'not an array' },
        'doc-c': { jobId: 4229, before: ['ok', 7, '', null] },
      }),
    )
    // 坏 id 整条丢掉，坏快照只丢分组、保住作业把手
    expect(getCachedReviewJob('doc-a')).toBeNull()
    expect(getCachedReviewJob('doc-b')).toEqual({ jobId: 4228, before: [] })
    expect(getCachedReviewJob('doc-c')).toEqual({ jobId: 4229, before: ['ok'] })
  })

  it('overwrites the entry when a new review starts on the same document', () => {
    setCachedReviewJob('doc-a', 4227, ['ann-1'])
    setCachedReviewJob('doc-a', 4230, ['ann-1', 'ann-2'])
    expect(getCachedReviewJob('doc-a')).toEqual({
      jobId: 4230,
      before: ['ann-1', 'ann-2'],
    })
  })
})
