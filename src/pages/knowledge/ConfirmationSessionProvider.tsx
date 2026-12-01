import { useRef, type ReactNode } from 'react'
import type { ConfirmationSession } from '@/api/knowledge'
import { ConfirmationSessionContext } from './ConfirmationSessionContext'

export function ConfirmationSessionProvider({ children }: { children: ReactNode }) {
  const session = useRef<ConfirmationSession | null>(null)

  return (
    <ConfirmationSessionContext value={{
      getSession() {
        if (session.current && session.current.expiresAt <= Date.now()) {
          session.current = null
        }
        return session.current
      },
      setSession(next) {
        session.current = next
      },
    }}>
      {children}
    </ConfirmationSessionContext>
  )
}
