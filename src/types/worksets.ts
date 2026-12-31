import type { Label } from '@/api/labels'

export type WorksetStatus = 'open' | 'completed'
export type WorksetMeta = null | boolean | number | string | WorksetMeta[] | { [key: string]: WorksetMeta }

export interface Workset {
  id: string
  title: string
  description: string
  status: WorksetStatus
  meta: WorksetMeta
  archived_at: string | null
  document_count: number
  inserted_at: string
  updated_at: string
}

export interface WorksetDocumentSummary {
  id: string
  workset_id: string
  title: string
  version: number
  inserted_at: string
  updated_at: string
}

export interface WorksetDirectoryRow extends WorksetDocumentSummary {
  content_document_id: string
  content_labels: Label[]
}

export interface WorksetDocument extends WorksetDocumentSummary { markdown: string }
export interface WorksetDetail extends Workset { documents: WorksetDocumentSummary[] }
export interface WorksetInput { title: string; description: string }
export interface WorksetDocumentInput { title: string; markdown: string }
export interface WorksetRevisionSummary {
  id: string
  document_id: string
  title: string
  version: number
  inserted_at: string
}
export interface WorksetRevision extends WorksetRevisionSummary { markdown: string }
