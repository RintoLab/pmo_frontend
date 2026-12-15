import type { WorksetDocument, WorksetDocumentSummary, WorksetRevision, WorksetRevisionSummary } from '@/types/worksets'
import type { WorksetDraft } from './worksetDraft'

export function validTitle(title: string) {
  const trimmed = title.trim()
  return trimmed.length > 0 && trimmed.length <= 255
}

export function matchesDocument(doc: WorksetDocument, book: string, id: string) {
  return !!doc && doc.workset_id === book && !!id && doc.id === id && Number.isSafeInteger(doc.version) && doc.version > 0 &&
    typeof doc.title === 'string' && typeof doc.markdown === 'string'
}

export function matchesRevision(item: WorksetRevisionSummary, snapshot: WorksetRevision) {
  return !!snapshot && snapshot.document_id === item.document_id && snapshot.id === item.id &&
    snapshot.version === item.version && typeof snapshot.title === 'string' && typeof snapshot.markdown === 'string'
}

export function orderedVersions(rows: WorksetRevisionSummary[], id: string, displayed: number, known: number) {
  const versions = new Set<number>()
  const ids = new Set<string>()
  for (const row of rows) {
    if (!row?.id || row.document_id !== id || !Number.isSafeInteger(row.version) || row.version < 1 ||
      typeof row.title !== 'string' || ids.has(row.id) || versions.has(row.version)) return null
    versions.add(row.version)
    ids.add(row.id)
  }
  const sorted = [...rows].sort((a, b) => b.version - a.version)
  return versions.has(displayed) && sorted[0].version >= known ? sorted : null
}

/** Directory reads may lag a successful create, rename or read of a newer document. */
export function mergeDirectory(rows: WorksetDocumentSummary[], confirmed: Iterable<WorksetDocumentSummary>) {
  const index = new Map(rows.map(row => [row.id, row]))
  for (const row of confirmed) {
    if ((index.get(row.id)?.version ?? 0) < row.version) index.set(row.id, row)
  }
  return Array.from(index.values())
}

export function dirtyDraft(draft: WorksetDraft, current: WorksetDocument) {
  return draft.base_version !== current.version || draft.title !== current.title || draft.markdown !== current.markdown
}

export function saveInput(draft: WorksetDraft, comparison?: WorksetDocument) {
  return { title: draft.title.trim(), markdown: draft.markdown, base_version: comparison?.version ?? draft.base_version }
}
