import type { WorksetDocument, WorksetDocumentInput } from '@/types/worksets'

export type WorksetDraft = WorksetDocumentInput & { base_version: number; sourceVersion?: number }
const key = (id: string) => `rinto:workset-document-draft:${id}`
const legacyKey = (id: string) => `rinto:review-document-draft:${id}`

export function documentDraft(document: WorksetDocument): WorksetDraft {
  return { title: document.title, markdown: document.markdown, base_version: document.version }
}

function load(id: string): { draft: WorksetDraft | null; unavailable: boolean } {
  try {
    const value = sessionStorage.getItem(key(id)) ?? sessionStorage.getItem(legacyKey(id))
    if (value === null) return { draft: null, unavailable: false }
    const data: unknown = JSON.parse(value)
    if (data && typeof data === 'object' && 'title' in data && 'markdown' in data && 'base_version' in data) {
      const { title, markdown, base_version } = data
      if (typeof title === 'string' && typeof markdown === 'string' && typeof base_version === 'number' && Number.isSafeInteger(base_version) && base_version > 0) {
        const draft: WorksetDraft = { title, markdown, base_version }
        if ('sourceVersion' in data && typeof data.sourceVersion === 'number' && Number.isSafeInteger(data.sourceVersion) && data.sourceVersion > 0 && data.sourceVersion < base_version) {
          draft.sourceVersion = data.sourceVersion
        }
        return { draft, unavailable: false }
      }
    }
  } catch { /* A denied read is not evidence that the user has no draft. */ }
  return { draft: null, unavailable: true }
}

export function readWorksetDraft(id: string) {
  return load(id).draft
}

export function storeWorksetDraft(id: string, draft: WorksetDraft | null): boolean {
  try {
    if (draft) sessionStorage.setItem(key(id), JSON.stringify(draft))
    else sessionStorage.removeItem(key(id))
    sessionStorage.removeItem(legacyKey(id))
    return true
  } catch { return false }
}

/** One instance per mounted book. An older stored draft may have the same base version. */
export function createBookDrafts() {
  const pending = new Map<string, WorksetDraft | null>()
  return {
    read(id: string) {
      if (!pending.has(id)) return load(id)
      return { draft: pending.get(id) ?? null, unavailable: true }
    },
    write(id: string, draft: WorksetDraft | null) {
      // Synchronous input order; null masks a stale copy when removal failed.
      pending.set(id, draft)
      if (!storeWorksetDraft(id, draft)) return false
      pending.delete(id)
      return true
    },
    hasUnsynced() { return Array.from(pending.values()).some(Boolean) },
  }
}
