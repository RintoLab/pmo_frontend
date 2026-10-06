import type { ReferenceType } from '@/types/references'

export type PromptShortcutResourceType = ReferenceType | 'requirement'

export interface PromptShortcut {
  id: string
  key: string
  resource_type: PromptShortcutResourceType | null
  label: string
  icon: string | null
  prompt: string
  default_prompt: string | null
  inserted_at: string
  updated_at: string
}

export type PromptShortcutInput = {
  resource_type?: PromptShortcutResourceType | null
  label: string
  icon?: string | null
  prompt: string
}

export type PromptShortcutUpdateInput = Partial<PromptShortcutInput>
