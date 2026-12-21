import { createContext, createElement, useContext, useLayoutEffect, useMemo, type ReactNode } from 'react'
import type { ApiError } from '@/api/errors'

export const DraftBookWorkspaceContext = createContext<{
  registerDirty: (token: object) => () => void
  mayReplaceDraft: () => boolean
  loseAccess: (error: ApiError) => void
  reconcileCommitted: () => void
} | null>(null)

type CredentialLossListener = (error: ApiError) => void

function createCredentialLossChannel() {
  const listeners = new Set<CredentialLossListener>()
  return {
    report(error: ApiError) {
      if (error.status === 401) for (const listener of listeners) listener(error)
    },
    subscribe(listener: CredentialLossListener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

const CredentialLossContext = createContext<ReturnType<typeof createCredentialLossChannel> | null>(null)

export function DraftBookCredentialBoundary({ children }: { children: ReactNode }) {
  const channel = useMemo(createCredentialLossChannel, [])
  return createElement(CredentialLossContext, { value: channel }, children)
}

export function useDraftBookCredentialLoss() { return useContext(CredentialLossContext) }

export function useDraftBookWorkspace() { return useContext(DraftBookWorkspaceContext) }

export function useDraftBookUnsaved(dirty: boolean) {
  const workspace = useDraftBookWorkspace()
  useLayoutEffect(() => dirty ? workspace?.registerDirty({}) : undefined, [dirty, workspace])
}
