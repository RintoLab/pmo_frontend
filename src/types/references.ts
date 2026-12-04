export type ReferenceState = 'ok' | 'broken' | 'unknown_type' | 'invalid'

export type ReferenceType =
  | 'project'
  | 'requirement'
  | 'draft_book'
  | 'document'
  | 'block'
  | 'annotation'
  | 'proposal'
  | 'task'
  | 'attachment'

export interface ResolvedReference {
  uri: string
  /** Supplied by the resolver for supported, readable targets; never synthesize a web URL. */
  id?: string
  web_url?: string
  type: ReferenceType | string | null
  state: ReferenceState
  title: string | null
  subtitle: string | null
  excerpt: string | null
  document_id: string | null
  document_title: string | null
  project_slug: string | null
  archived: boolean
}

export type ResolveReferencesResponse = {
  data: ResolvedReference[]
}

export type BacklinkSourceType =
  | 'document_block'
  | 'annotation'
  | 'annotation_reply'
  | 'task'

export interface Backlink {
  source_type: BacklinkSourceType
  source_id: string
  document_id: string | null
  document_title: string | null
  title: string | null
  excerpt: string | null
  label: string
  position: number
  archived: boolean
}

export interface BacklinkGroup {
  source_type: BacklinkSourceType
  count: number
  entries: Backlink[]
}

export type Backlinks = {
  total: number
  groups: BacklinkGroup[]
}

export type BacklinksResponse = {
  data: Backlinks
}
