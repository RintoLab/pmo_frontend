import { createContext, useContext } from 'react'
import type { ComposerResourceRef } from '@/components/chat/ResourceMentionMenu'

export const ConversationLauncherContext = createContext<
  ((resource: ComposerResourceRef | undefined, prompt?: string) => Promise<boolean>) | null
>(null)

export const ConversationOpenContext = createContext(false)

export function useConversationOpen() {
  return useContext(ConversationOpenContext)
}

export function useConversationLauncher() {
  return useContext(ConversationLauncherContext)
}
