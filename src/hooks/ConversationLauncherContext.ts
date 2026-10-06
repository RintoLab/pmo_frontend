import { createContext, useContext } from 'react'
import type { ComposerResourceRef } from '@/components/chat/ResourceMentionMenu'

export const ConversationLauncherContext = createContext<
  ((resource: ComposerResourceRef, prompt?: string) => Promise<boolean>) | null
>(null)

export function useConversationLauncher() {
  return useContext(ConversationLauncherContext)
}
