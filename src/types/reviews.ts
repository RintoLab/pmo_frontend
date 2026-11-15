export type ReviewStatus = 'open' | 'completed'
export type ReviewMeta = null | boolean | number | string | ReviewMeta[] | { [key: string]: ReviewMeta }

export interface Review {
  id: string
  title: string
  description: string
  status: ReviewStatus
  meta: ReviewMeta
  archived_at: string | null
  document_count: number
  inserted_at: string
  updated_at: string
}

export interface ReviewDocumentSummary {
  id: string
  review_id: string
  title: string
  version: number
  inserted_at: string
  updated_at: string
}

export interface ReviewDocument extends ReviewDocumentSummary { markdown: string }
export interface ReviewDetail extends Review { documents: ReviewDocumentSummary[] }
export interface ReviewInput { title: string; description: string }
export interface ReviewDocumentInput { title: string; markdown: string }
export interface ReviewRevisionSummary {
  id: string
  document_id: string
  title: string
  version: number
  inserted_at: string
}
export interface ReviewRevision extends ReviewRevisionSummary { markdown: string }
