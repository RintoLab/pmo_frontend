import { expect, it } from 'vitest'
import { dirtyDraft, matchesDocument, matchesRevision, mergeDirectory, orderedVersions, saveInput, validTitle } from './documentSession'

const doc = { id: 'a', title: 'Report', version: 3, markdown: 'Current', workset_id: 'w', updated_at: '', inserted_at: '' }
const rows = [1, 3, 2].map(version => ({ document_id: doc.id, id: `r${version}`, version, title: 'Report', inserted_at: '' }))

it('does not mistake another book, document or revision for the requested content', () => {
  expect(matchesDocument(doc, 'w', 'a')).toBe(true)
  expect(matchesDocument(doc, 'other', 'a')).toBe(false)
  expect(matchesDocument(doc, 'w', 'b')).toBe(false)
  const first = { ...rows[0], markdown: '' }
  expect(matchesRevision(first, first)).toBe(true)
  expect(matchesRevision(first, { ...first, document_id: 'b' })).toBe(false)
  expect(matchesRevision(first, { ...first, id: 'r2' })).toBe(false)
  expect(matchesRevision(first, { ...first, version: 2 })).toBe(false)
})

it('orders history but rejects a missing selection, a regressed head or ambiguous rows', () => {
  expect(orderedVersions(rows, 'a', 1, 3)?.map(item => item.version)).toEqual([3, 2, 1])
  expect(orderedVersions(rows.slice(1), 'a', 1, 3)).toBeNull()
  expect(orderedVersions(rows, 'a', 3, 4)).toBeNull()
  expect(orderedVersions(rows, 'b', 3, 3)).toBeNull()
  expect(orderedVersions([...rows, rows[0]], 'a', 3, 3)).toBeNull()
})

it('keeps the acknowledged title on slow directory reads without masking newer rows', () => {
  const renamed = { ...doc, title: 'Renamed', version: 4 }
  const added = { ...doc, id: 'b' }
  expect(mergeDirectory([doc], [renamed, added])).toEqual([renamed, added])
  expect(mergeDirectory([renamed, added], [doc])).toEqual([renamed, added])
})

it('submits the verified base, not the historical source or local metadata', () => {
  const draft = { title: ' Report ', markdown: '', base_version: 3, sourceVersion: 1 }
  expect(saveInput(draft)).toEqual({ title: 'Report', markdown: '', base_version: 3 })
  expect(saveInput(draft, { ...doc, version: 6 }).base_version).toBe(6)
  expect(draft.base_version).toBe(3)
  expect(dirtyDraft({ ...draft, title: doc.title, markdown: doc.markdown, base_version: 2 }, doc)).toBe(true)
  expect(validTitle('  ')).toBe(false)
  expect(validTitle('x'.repeat(255))).toBe(true)
  expect(validTitle('x'.repeat(256))).toBe(false)
})
