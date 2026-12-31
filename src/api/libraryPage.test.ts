import { expect, it } from 'vitest'
import { libraryPage, setLibraryPage } from './libraryPage'

it.each([[null, 1], ['2', 2], ['4', 4], ['0', 1], ['-1', 1], ['1.5', 1], ['bad', 1], ['2147483647', 1]] as const)(
  'converts URL page %s to a bounded offset', (raw, expected) => {
    const params = new URLSearchParams()
    expect(setLibraryPage(params, new URLSearchParams(raw ? { page: raw } : {}))).toEqual({ page: expected, limit: 20 })
    expect(Object.fromEntries(params)).toEqual({
      sort: 'revision_desc', limit: '20', offset: String((expected - 1) * 20),
    })
  },
)

it('uses the filtered total and preserves an out-of-range request for URL correction', () => {
  expect(libraryPage({ total: 0 }, { page: 1, limit: 20 })).toMatchObject({ page: 1, pages: 1 })
  expect(libraryPage({ total: 40 }, { page: 3, limit: 20 })).toMatchObject({ page: 3, pages: 2 })
  expect(libraryPage({ total: 41 }, { page: 3, limit: 20 })).toMatchObject({ page: 3, pages: 3 })
  expect(() => libraryPage({}, { page: 1, limit: 20 })).toThrow()
})

it.each([[10, 6], [20, 3], [50, 2], [999, 3]])('uses the selected size %i for offsets and page counts', (size, pages) => {
  const params = new URLSearchParams()
  const request = setLibraryPage(params, new URLSearchParams({ page: '2', limit: String(size) }))
  const limit = size === 999 ? 20 : size
  expect(params.get('limit')).toBe(String(limit))
  expect(params.get('offset')).toBe(String(limit))
  expect(libraryPage({ total: 51 }, request)).toEqual({ page: 2, total: 51, pages })
})
