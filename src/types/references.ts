export type ReferenceState = 'ok' | 'broken' | 'unknown_type' | 'invalid'

export type ReferenceType =
  | 'project'
  | 'document'
  | 'block'
  | 'annotation'
  | 'proposal'
  | 'task'
  | 'conversation'
  | 'attachment'

export interface ResolvedReference {
  uri: string
  type: ReferenceType | string | null
  state: ReferenceState
  title: string | null
  subtitle: string | null
  excerpt: string | null
  document_id: string | null
  document_title: string | null
  archived: boolean
}

export type ResolveReferencesResponse = {
  data: ResolvedReference[]
}
