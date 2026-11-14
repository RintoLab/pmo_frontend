import type { ReviewDocument, ReviewDocumentInput } from '@/types/reviews'

export type ReviewDraft = ReviewDocumentInput & { base_version: number }
const key = (id: string) => `rinto:review-document-draft:${id}`

export function documentDraft(document: ReviewDocument): ReviewDraft {
  return { title: document.title, markdown: document.markdown, base_version: document.version }
}

export function readReviewDraft(id: string): ReviewDraft | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key(id)) ?? 'null') as Partial<ReviewDraft> | null
    if (value && typeof value.title === 'string' && typeof value.markdown === 'string' && typeof value.base_version === 'number' && Number.isInteger(value.base_version) && value.base_version > 0) return value as ReviewDraft
  } catch { /* Storage may be disabled, or contain an obsolete draft. */ }
  return null
}

export function storeReviewDraft(id: string, draft: ReviewDraft | null) {
  try {
    if (draft) sessionStorage.setItem(key(id), JSON.stringify(draft))
    else sessionStorage.removeItem(key(id))
  } catch { /* beforeunload still protects an unsaved editor if storage is full. */ }
}
