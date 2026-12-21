import type { WorksetDocument, WorksetDocumentInput } from '@/types/worksets'

export type WorksetDraft = WorksetDocumentInput & { base_version: number }
const key = (id: string) => `rinto:workset-document-draft:${id}`
const legacyKey = (id: string) => `rinto:review-document-draft:${id}`

export function documentDraft(document: WorksetDocument): WorksetDraft {
  return { title: document.title, markdown: document.markdown, base_version: document.version }
}

export function readWorksetDraft(id: string): WorksetDraft | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key(id)) ?? sessionStorage.getItem(legacyKey(id)) ?? 'null') as Partial<WorksetDraft> | null
    if (value && typeof value.title === 'string' && typeof value.markdown === 'string' && typeof value.base_version === 'number' && Number.isInteger(value.base_version) && value.base_version > 0) return value as WorksetDraft
  } catch { /* Storage may be disabled, or contain an obsolete draft. */ }
  return null
}

export function clearWorksetDrafts() {
  try {
    const prefixes = [key(''), legacyKey('')]
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const entry = sessionStorage.key(index)
      if (entry && prefixes.some(prefix => entry.startsWith(prefix))) sessionStorage.removeItem(entry)
    }
  } catch { /* Storage may be disabled. */ }
}

export function storeWorksetDraft(id: string, draft: WorksetDraft | null) {
  try {
    if (draft) sessionStorage.setItem(key(id), JSON.stringify(draft))
    else sessionStorage.removeItem(key(id))
    sessionStorage.removeItem(legacyKey(id))
  } catch { /* beforeunload still protects an unsaved editor if storage is full. */ }
}
