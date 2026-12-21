import { createContext, useContext, useLayoutEffect } from 'react'
import type { ApiError } from '@/api/errors'

export const DraftBookWorkspaceContext = createContext<{
  registerDirty: (token: object) => () => void
  mayReplaceDraft: () => boolean
  loseAccess: (error: ApiError) => void
} | null>(null)

export function useDraftBookWorkspace() { return useContext(DraftBookWorkspaceContext) }

export function useDraftBookUnsaved(dirty: boolean) {
  const workspace = useDraftBookWorkspace()
  useLayoutEffect(() => dirty ? workspace?.registerDirty({}) : undefined, [dirty, workspace])
}
