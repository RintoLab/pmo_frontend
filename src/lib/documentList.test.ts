import { describe, expect, it } from 'vitest'
import { filterAndSortDocuments } from '@/lib/documentList'
import type { Document } from '@/types/docs'

function document(id: string, title: string, revisedAt: string): Document {
  return {
    id,
    project_id: null,
    kind: 'general',
    requirement_id: null,
    pin: false,
    status: 'draft',
    archived_at: null,
    inserted_at: revisedAt,
    updated_at: revisedAt,
    latest_revision: {
      id: `revision-${id}`,
      document_id: id,
      title,
      change_summary: null,
      parent_id: null,
      inserted_at: revisedAt,
    },
  }
}

describe('filterAndSortDocuments', () => {
  const documents = [
    document('older', 'Architecture Notes', '2026-08-01T10:00:00Z'),
    document('newer', 'API Design', '2026-09-01T10:00:00Z'),
    document('newest', 'Product Plan', '2026-09-02T10:00:00Z'),
  ]

  it('sorts documents by latest revision time, newest first', () => {
    expect(filterAndSortDocuments(documents, '').map((item) => item.id)).toEqual([
      'newest',
      'newer',
      'older',
    ])
  })

  it('filters titles case-insensitively and keeps newest first', () => {
    expect(filterAndSortDocuments(documents, '  aP  ').map((item) => item.id)).toEqual([
      'newer',
    ])
  })

  it('puts pinned documents first, newest first within each group, without mutating input', () => {
    const input = [
      documents[2],
      { ...documents[0], pin: true },
      documents[1],
      { ...document('pinned-newer', 'API Reference', '2026-08-15T10:00:00Z'), pin: true },
    ]

    expect(filterAndSortDocuments(input, '').map((item) => item.id)).toEqual([
      'pinned-newer', 'older', 'newest', 'newer',
    ])
    expect(input.map((item) => item.id)).toEqual([
      'newest', 'older', 'newer', 'pinned-newer',
    ])
    expect(filterAndSortDocuments(input, ' api ').map((item) => item.id)).toEqual([
      'pinned-newer', 'newer',
    ])
  })

  it('prioritizes pinned documents before pagination', () => {
    const input = [
      ...Array.from({ length: 100 }, (_, index) =>
        document(`regular-${index}`, 'Recent document', '2026-09-01T10:00:00Z'),
      ),
      { ...documents[0], pin: true },
    ]
    const sorted = filterAndSortDocuments(input, '')
    expect(sorted.slice(0, 100)[0].id).toBe('older')
    expect(sorted.slice(100).every((item) => !item.pin)).toBe(true)
  })

  it('treats a missing pin from an older response as unpinned', () => {
    const { pin: _pin, ...legacyDocument } = documents[2]
    const input = [legacyDocument as Document, { ...documents[0], pin: true }]
    expect(filterAndSortDocuments(input, '').map((item) => item.id)).toEqual([
      'older', 'newest',
    ])
  })
})
