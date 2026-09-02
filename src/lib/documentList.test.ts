import { describe, expect, it } from 'vitest'
import { filterAndSortDocuments } from '@/lib/documentList'
import type { Document } from '@/types/docs'

function document(id: string, title: string, revisedAt: string): Document {
  return {
    id,
    project_id: null,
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
})
