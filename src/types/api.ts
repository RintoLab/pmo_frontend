export type ProjectStatus = 'active' | 'archived'

type ActorIdentity =
  | { kind: 'human'; source: 'human' }
  | { kind: 'agent'; source: 'multica' }

export type Actor = ActorIdentity & {
  id: string
  name: string
  description: string | null
  avatar_url: string | null
  enabled: boolean
  /** Deprecated by the API; not an identity or selection rule. */
  default: boolean
  inserted_at: string | null
  updated_at: string | null
}

export type ActorCreateInput = {
  kind: 'human'
  name: string
  description?: string | null
  avatar_url?: string | null
  enabled?: boolean
}

export type ActorUpdateInput = Partial<ActorCreateInput>

export interface ProjectSummary {
  id: string
  name: string
  slug: string
  description: string
  status: ProjectStatus
  inserted_at: string | null
  updated_at: string | null
}

export type Project = ProjectSummary

export type ProjectCreateInput = {
  name: string
  slug: string
  description: string
}

export type ProjectUpdateInput = {
  name?: string
  slug?: string
  description?: string
}

export interface Attachment {
  id: string
  actor_id: string
  filename: string | null
  mime_type: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'
  byte_size: number
  width: number
  height: number
  checksum: string
  inserted_at: string
  last_used_at: string | null
}

export type DataResponse<T> = { data: T }
export type ListResponse<T> = { data: T[] }

export type ValidationErrorBody = {
  status: 422
  code: 'validation_error'
  errors: Record<string, string[]>
}

export type NotFoundErrorBody = {
  status: 404
  code: 'not_found'
}

export type ApiErrorBody =
  | ValidationErrorBody
  | NotFoundErrorBody
  | {
      status?: number
      code?: string
      error?: string
      message?: string
      details?: unknown
      errors?: Record<string, string[]>
    }
