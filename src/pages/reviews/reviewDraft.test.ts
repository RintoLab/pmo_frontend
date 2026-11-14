import { afterEach, expect, it, vi } from 'vitest'
import { readReviewDraft, storeReviewDraft } from './reviewDraft'

afterEach(() => vi.unstubAllGlobals())

it('preserves draft content and its original base version separately for each document', () => {
  const values = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) })
  const draft = { title: 'Unsaved', markdown: '# Keep\n\nthis', base_version: 2 }
  storeReviewDraft('a', draft)
  expect(readReviewDraft('a')).toEqual(draft)
  expect(readReviewDraft('b')).toBeNull()
  storeReviewDraft('a', null)
  expect(readReviewDraft('a')).toBeNull()
})

it.each(['broken json', '{"title":"X","markdown":"Y","base_version":0}', '{"title":42,"markdown":"Y","base_version":1}'])('ignores unusable draft data: %s', (value) => {
  vi.stubGlobal('sessionStorage', { getItem: () => value })
  expect(readReviewDraft('a')).toBeNull()
})

it('does not crash the editor when browser storage is disabled', () => {
  vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('Disabled') }, setItem: () => { throw new Error('Disabled') }, removeItem: () => { throw new Error('Disabled') } })
  expect(readReviewDraft('a')).toBeNull()
  expect(() => storeReviewDraft('a', { title: 'A', markdown: 'B', base_version: 1 })).not.toThrow()
  expect(() => storeReviewDraft('a', null)).not.toThrow()
})
