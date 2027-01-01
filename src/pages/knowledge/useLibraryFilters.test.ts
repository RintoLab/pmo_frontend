import { describe, expect, it } from 'vitest'
import { hasPendingFacts, readLibraryFilters, withLibraryLabels } from './useLibraryFilters'

describe('library filter links', () => {
  it('opens unrestricted, including historical explicit all values', () => {
    for (const search of ['', 'confirmed=all&archived=all']) {
      expect(readLibraryFilters(new URLSearchParams(search))).toEqual({ confirmed: undefined, archived: undefined })
    }
  })

  it('preserves a legacy single-label query until the selection changes', () => {
    const legacy = new URLSearchParams('label_id=A&confirmed=false&archived=true&other=kept')
    expect(readLibraryFilters(legacy)).toEqual({ labelId: 'A', confirmed: false, archived: true })
    const multi = withLibraryLabels(legacy, ['A', 'B'], 'all')
    expect(multi.has('label_id')).toBe(false)
    expect(readLibraryFilters(new URLSearchParams(multi.toString()))).toEqual({
      confirmed: false, archived: true, labelIds: ['A', 'B'], labelMatch: 'all',
    })
    expect(Object.fromEntries(withLibraryLabels(multi, [], 'all'))).toEqual({
      confirmed: 'false', archived: 'true', other: 'kept',
    })
    expect(legacy.get('label_id')).toBe('A')
  })

  it('keeps management open but resets its page when labels change', () => {
    const params = new URLSearchParams('projection=management&cursor=page2&page=3')
    expect(Object.fromEntries(withLibraryLabels(params, ['A'], 'all'))).toEqual({
      projection: 'management', label_ids: 'A', label_match: 'all',
    })
  })

  it('uses ANY when a multi-label link omits the mode and never combines both label formats', () => {
    expect(readLibraryFilters(new URLSearchParams('label_ids=A,B,A&label_id=C'))).toEqual({
      labelIds: ['A', 'B'], labelMatch: 'any', confirmed: undefined, archived: undefined,
    })
  })
})

describe('pending fact availability', () => {
  const records = [{ pending: null }]

  it('uses the pending total even on an empty page', () => {
    expect(hasPendingFacts(false, { records: [], total: 0 })).toBe(false)
    expect(hasPendingFacts(false, { records: [], total: 1 })).toBe(true)
  })

  it('requires a separate check for confirmed or incomplete results', () => {
    expect(hasPendingFacts(true, { records: [], total: 0 })).toBeUndefined()
    expect(hasPendingFacts(undefined, { records, total: 2 })).toBeUndefined()
  })

  it('uses complete results or a visible pending revision directly', () => {
    expect(hasPendingFacts(undefined, { records, total: 1 })).toBe(false)
    expect(hasPendingFacts(undefined, { records: [{ pending: 'B' }], total: 2 })).toBe(true)
  })
})
