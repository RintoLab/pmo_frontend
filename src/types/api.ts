export type ActorKind = 'human' | 'ai'
/** 由 /ai_models 返回的候选值驱动；不同模型支持的集合不同。 */
export type ThinkingLevel =
  | 'off'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max'
  | (string & {})
export type ProjectStatus = 'active' | 'archived'

export interface AiModelInfo {
  name: string
  model: string
  context_window: number
  images: boolean
  max_output: number
  thinking: boolean
  thinking_levels: ThinkingLevel[]
}

export interface AiProviderModels {
  provider: string
  models: AiModelInfo[]
}

export interface Actor {
  id: string
  kind: ActorKind
  /** 系统自动维护的 AI 署名身份；不能用作可执行 assistant。 */
  default: boolean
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
  credential_id?: string | null
}

export type ProjectRepoUpdateInput = {
  name?: string
  git_url?: string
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
