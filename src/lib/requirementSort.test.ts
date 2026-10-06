import { afterEach, expect, it, vi } from 'vitest'
import { loadRequirementSort, saveRequirementSort, REQUIREMENT_SORT_KEY } from './requirementSort'

afterEach(() => vi.unstubAllGlobals())

it('remembers the sorting choice across list mounts', () => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  })
  expect(loadRequirementSort()).toBe('created')
  saveRequirementSort('priority')
  expect(loadRequirementSort()).toBe('priority')
  values.set(REQUIREMENT_SORT_KEY, 'obsolete')
  expect(loadRequirementSort()).toBe('created')
})

it('still works when browser storage is denied', () => {
  vi.stubGlobal('localStorage', {
    getItem: () => { throw new Error('denied') },
    setItem: () => { throw new Error('denied') },
  })
  expect(loadRequirementSort()).toBe('created')
  expect(() => saveRequirementSort('updated')).not.toThrow()
})
