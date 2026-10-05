import type { ThinkingLevel } from '@/types/api'

export type AIRoleKey = 'topic_naming' | 'task_estimation' | 'requirement_prioritization'

/** A system-owned AI job and the model configuration used to run it. */
export interface AIRole {
  id: string
  key: AIRoleKey
  provider: string
  model: string
  thinking_level: ThinkingLevel
  system_prompt: string | null
  inserted_at: string
  updated_at: string
}

/** The API always returns both known keys; an unconfigured role is null. */
export type AIRoles = Record<AIRoleKey, AIRole | null>

/** PUT replaces the complete model configuration for one role. */
export type AIRolePutInput = {
  provider: string
  model: string
  thinking_level: ThinkingLevel
  system_prompt: string | null
}
