import { afterEach, expect, it, vi } from 'vitest'
import { readWorksetDraft, storeWorksetDraft } from './worksetDraft'

afterEach(() => vi.unstubAllGlobals())

it('preserves draft content and its original base version separately for each document', () => {
  const values = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) })
  const draft = { title: 'Unsaved', markdown: '# Keep\n\nthis', base_version: 2 }
  storeWorksetDraft('a', draft)
  expect(readWorksetDraft('a')).toEqual(draft)
  expect(readWorksetDraft('b')).toBeNull()
  storeWorksetDraft('a', null)
  expect(readWorksetDraft('a')).toBeNull()
})

it.each(['broken json', '{"title":"X","markdown":"Y","base_version":0}', '{"title":42,"markdown":"Y","base_version":1}'])('ignores unusable draft data: %s', (value) => {
  vi.stubGlobal('sessionStorage', { getItem: () => value })
  expect(readWorksetDraft('a')).toBeNull()
})

it('does not crash the editor when browser storage is disabled', () => {
  vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('Disabled') }, setItem: () => { throw new Error('Disabled') }, removeItem: () => { throw new Error('Disabled') } })
  expect(readWorksetDraft('a')).toBeNull()
  expect(() => storeWorksetDraft('a', { title: 'A', markdown: 'B', base_version: 1 })).not.toThrow()
  expect(() => storeWorksetDraft('a', null)).not.toThrow()
})

it('recovers legacy review drafts and removes them after saving or discarding', () => {
  const draft = { title: 'Before the rename', markdown: 'Keep my changes', base_version: 3 }
  const values = new Map([['rinto:review-document-draft:a', JSON.stringify(draft)]])
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) })
  expect(readWorksetDraft('a')).toEqual(draft)
  storeWorksetDraft('a', { ...draft, markdown: 'Continued in a workset' })
  expect(values.has('rinto:review-document-draft:a')).toBe(false)
  expect(readWorksetDraft('a')?.markdown).toBe('Continued in a workset')
  values.set('rinto:review-document-draft:a', JSON.stringify(draft))
  storeWorksetDraft('a', null)
  expect(readWorksetDraft('a')).toBeNull()
})
