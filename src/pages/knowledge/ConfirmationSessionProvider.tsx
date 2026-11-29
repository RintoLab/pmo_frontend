import { useRef, useState, type ReactNode } from 'react'
import type { ConfirmationSession } from '@/api/knowledge'
import { ConfirmationSessionContext } from './ConfirmationSessionContext'

export function ConfirmationSessionProvider({ children }: { children: ReactNode }) {
  const session = useRef<ConfirmationSession | null>(null)
  const [unavailable, setUnavailable] = useState(false)

  return (
    <ConfirmationSessionContext value={{
      unavailable,
      markUnavailable() {
        session.current = null
        setUnavailable(true)
      },
      getSession() {
        if (session.current && Date.parse(session.current.expires_at) <= Date.now()) {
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
