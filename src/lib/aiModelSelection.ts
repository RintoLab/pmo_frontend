import type { AiProviderModels, ThinkingLevel } from '@/types/api'
import type {
  Conversation,
  ConversationCreateInput,
} from '@/types/conversations'

export type AiModelSelection = {
  provider: string
  model: string
  thinking_level: ThinkingLevel
}

export const CONVERSATION_AI_SELECTION_KEY = 'rinto-conversation-ai-selection'

export function conversationAiModelSelection(
  conversation: Conversation | null,
): AiModelSelection | null {
  if (
    conversation?.mode !== 'chat' ||
    !conversation.provider ||
    !conversation.model ||
    !conversation.thinking_level
  ) return null
  return {
    provider: conversation.provider,
    model: conversation.model,
    thinking_level: conversation.thinking_level,
  }
}

export function chatConversationInput(
  selection: AiModelSelection,
): ConversationCreateInput {
  return {
    mode: 'chat',
    provider: selection.provider,
    model: selection.model,
    thinking_level: selection.thinking_level,
  }
}

const PREFERRED_THINKING_LEVELS: ThinkingLevel[] = [
  'medium',
  'high',
  'low',
  'off',
  'max',
  'minimal',
  'xhigh',
]

function pickThinkingLevel(
  levels: readonly ThinkingLevel[],
  preferred?: ThinkingLevel | null,
): ThinkingLevel {
  if (preferred && levels.includes(preferred)) return preferred
  return (
    PREFERRED_THINKING_LEVELS.find((level) => levels.includes(level)) ??
    levels[0] ??
    'off'
  )
}

export function resolveAiModelSelection(
  catalog: readonly AiProviderModels[],
  preferred?: Partial<AiModelSelection> | null,
): AiModelSelection | null {
  const availableProviders = catalog.filter((item) => item.models.length > 0)
  const provider =
    availableProviders.find((item) => item.provider === preferred?.provider) ??
    availableProviders[0]
  if (!provider) return null

  const model =
    provider.models.find((item) => item.model === preferred?.model) ??
    provider.models[0]
  if (!model) return null

  return {
    provider: provider.provider,
    model: model.model,
    thinking_level: pickThinkingLevel(
      model.thinking_levels,
      preferred?.thinking_level,
    ),
  }
}

export function loadAiModelSelection(): AiModelSelection | null {
  try {
    const raw = localStorage.getItem(CONVERSATION_AI_SELECTION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<AiModelSelection>
    if (
      typeof parsed.provider !== 'string' ||
      typeof parsed.model !== 'string' ||
      typeof parsed.thinking_level !== 'string'
    ) {
      return null
    }
    return parsed as AiModelSelection
  } catch {
    return null
  }
}

export function saveAiModelSelection(selection: AiModelSelection): void {
  try {
    localStorage.setItem(CONVERSATION_AI_SELECTION_KEY, JSON.stringify(selection))
  } catch {
    /* Browsers may deny storage; the in-memory selection still works. */
  }
}
