import { afterEach, expect, it, vi } from 'vitest'
import { readRequirementEstimationCache, writeRequirementEstimationCache } from './requirementEstimationCache'
import type { RequirementEstimationEntry } from '@/types/requirements'

const entry: RequirementEstimationEntry = { requirement_id: 'req', title: 'Scope', reason: null, job: { id: 1, worker: 'EstimationWorker', status: 'running', error: null, inserted_at: null } }
afterEach(() => vi.unstubAllGlobals())

it('recovers only active jobs after refresh and removes completed handles', () => {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key), setItem: (key: string, value: string) => store.set(key, value), removeItem: (key: string) => store.delete(key) })
  writeRequirementEstimationCache([entry, { ...entry, requirement_id: 'done', job: { ...entry.job!, status: 'succeeded' } }])
  expect(readRequirementEstimationCache()).toEqual([entry])
  writeRequirementEstimationCache([{ ...entry, job: { ...entry.job!, status: 'failed' } }])
  expect(readRequirementEstimationCache()).toEqual([])
  expect(store.size).toBe(0)
})

it('ignores corrupt cache and survives disabled storage', () => {
  vi.stubGlobal('localStorage', { getItem: () => '{bad' })
  expect(readRequirementEstimationCache()).toEqual([])
  expect(() => writeRequirementEstimationCache([entry])).not.toThrow()
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify([{ ...entry, job: { ...entry.job, id: -1 } }, null]) })
  expect(readRequirementEstimationCache()).toEqual([])
})
