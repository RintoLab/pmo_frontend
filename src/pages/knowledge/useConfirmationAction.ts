import { useRef, useState } from 'react'
import { ApiError } from '@/api/errors'
import { canUseConfirmationSession } from '@/api/knowledge'
import type { MessageKey } from '@/i18n'
import { useConfirmationSession } from './ConfirmationSessionContext'

export type ConfirmationAction = {
  id: 'habit.confirm' | 'fact.confirm' | 'fact.archive'
  label: MessageKey
  target: string
  run: (csrfToken: string) => Promise<unknown>
}

type Feedback =
  | { kind: 'success' | 'verified' }
  | { kind: 'unknown'; error: ApiError | null }
  | { kind: 'error'; error: ApiError; conflict: boolean }

export function useConfirmationAction(reload: () => Promise<void>) {
  const session = useConfirmationSession()
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [verification, setVerification] = useState<ConfirmationAction | null>(null)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const disabledReason: MessageKey | null = session.unavailable
    ? 'knowledge.session.unavailable'
    : !canUseConfirmationSession()
      ? 'knowledge.session.https'
      : null

  const rejected = feedback?.kind === 'error' && (
    feedback.error.status === 404 ||
    (feedback.error.status === 403 && !isMissingSession(feedback.error))
  )

  async function submit(action: ConfirmationAction, element: HTMLElement | null) {
    if (running.current || disabledReason || rejected || (feedback?.kind === 'error' && feedback.conflict)) return
    trigger.current = element
    setFeedback(null)
    const activeSession = session.getSession()
    if (!activeSession) {
      setVerification(action)
      return
    }

    running.current = true
    setBusy(true)
    try {
      await action.run(activeSession.csrf_token)
      await reload()
      setFeedback({ kind: 'success' })
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === 'confirmation_not_configured') session.markUnavailable()
        if (isMissingSession(error)) {
          session.setSession(null)
          setVerification(action)
        }
        if (error.status !== 0 && error.status < 500 && error.code !== 'invalid_response') {
          setFeedback({ kind: 'error', error, conflict: action.id === 'fact.confirm' && error.status === 409 })
          return
        }
      }
      await reload()
      setFeedback({ kind: 'unknown', error: error instanceof ApiError ? error : null })
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  async function reread() {
    setFeedback(null)
    await reload()
  }

  return {
    busy, verification, feedback, disabledReason, rejected, submit, reread,
    closeVerification(verified: boolean) {
      setVerification(null)
      if (verified) setFeedback({ kind: 'verified' })
    },
    restoreFocus() {
      trigger.current?.focus()
    },
  }
}

export type ConfirmationActionState = ReturnType<typeof useConfirmationAction>

function isMissingSession(error: ApiError) {
  return error.status === 403 &&
    ['confirmation_session_required', 'confirmation_session_expired'].includes(error.code)
}
