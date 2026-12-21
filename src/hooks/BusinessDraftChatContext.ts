import { createContext, useContext } from 'react'
import type { DraftLinkMatch, OpenWithDraftRequest, OpenWithDraftResult } from '@/lib/openWithDraft'

export const BusinessDraftChatContext = createContext<{
  openWithDraft(request: OpenWithDraftRequest): Promise<OpenWithDraftResult>
  clearDraftLink(target: DraftLinkMatch): void
} | null>(null)

export function useBusinessDraftChat() {
  return useContext(BusinessDraftChatContext)
}
