export type ActorKind = 'human' | 'ai'
export type ThinkingLevel = 'off' | 'low' | 'medium' | 'high' | 'max'
export type ProjectStatus = 'active' | 'archived'

export interface Actor {
  id: string
  kind: ActorKind
  name: string
  description: string | null
  enabled: boolean
  provider: string | null
  model: string | null
  thinking_level: ThinkingLevel | null
  system_prompt: string | null
  injection_profile: Record<string, unknown> | null
  inserted_at: string | null
  updated_at: string | null
}

export type HumanActorCreateInput = {
  kind: 'human'
  name: string
  description?: string | null
  enabled?: boolean
}

export type AIActorCreateInput = {
  kind: 'ai'
  name: string
  description?: string | null
  enabled?: boolean
  provider: string
  model: string
  thinking_level: ThinkingLevel
  system_prompt?: string | null
  injection_profile?: Record<string, unknown> | null
}

export type ActorCreateInput = HumanActorCreateInput | AIActorCreateInput

export type ActorUpdateInput = {
  kind?: ActorKind
  name?: string
  description?: string | null
  enabled?: boolean
  provider?: string
  model?: string
  thinking_level?: ThinkingLevel
  system_prompt?: string | null
  injection_profile?: Record<string, unknown> | null
}

export interface ProjectSummary {
  id: string
  name: string
  slug: string
  description: string
  status: ProjectStatus
  inserted_at: string | null
  updated_at: string | null
}

export interface ProjectRepo {
  id: string
  project_id: string
  name: string
  git_url: string
  branch: string
  credential_id: string | null
  last_synced_at: string | null
  last_sync_error: string | null
  inserted_at: string | null
  updated_at: string | null
}

export interface Project extends ProjectSummary {
  repos: ProjectRepo[]
}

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

export type ProjectRepoCreateInput = {
  name: string
  git_url: string
  branch: string
  credential_id?: string | null
}

export type ProjectRepoUpdateInput = {
  name?: string
  git_url?: string
  branch?: string
  credential_id?: string | null
}

export interface RepoCredential {
  id: string
  name: string
  username: string
  inserted_at: string | null
  updated_at: string | null
}

export type RepoCredentialCreateInput = {
  name: string
  username: string
  token: string
}

export type RepoCredentialUpdateInput = {
  name?: string
  username?: string
  token?: string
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
