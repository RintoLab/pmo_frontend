import { createContext, useContext } from 'react'
import type { ConfirmationSession } from '@/api/knowledge'

type ConfirmationSessionState = {
  unavailable: boolean
  markUnavailable: () => void
  getSession: () => ConfirmationSession | null
  setSession: (session: ConfirmationSession | null) => void
}

export const ConfirmationSessionContext = createContext<ConfirmationSessionState | null>(null)

export function useConfirmationSession() {
  const context = useContext(ConfirmationSessionContext)
  if (!context) throw new Error('Missing ConfirmationSessionProvider')
  return context
}
