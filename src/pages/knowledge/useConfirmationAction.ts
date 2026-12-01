import { useRef, useState } from 'react'
import { ApiError } from '@/api/errors'
import { canUseConfirmationSession, getConfirmationConfigured } from '@/api/knowledge'
import { useAsync } from '@/hooks/useAsync'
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
  | { kind: 'error'; error: ApiError }
  | { kind: 'conflict'; error: ApiError; actionId: ConfirmationAction['id'] }

export function useConfirmationAction(reload: () => Promise<void>) {
  const session = useConfirmationSession()
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [verification, setVerification] = useState<ConfirmationAction | null>(null)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const configuration = useAsync(getConfirmationConfigured)
  let disabledReason: MessageKey | null = null
  if (!canUseConfirmationSession()) disabledReason = 'knowledge.session.https'
  else if (configuration.status === 'error') disabledReason = 'knowledge.session.statusError'
  else if (configuration.status !== 'success') disabledReason = 'knowledge.session.statusLoading'
  else if (!configuration.data) disabledReason = 'knowledge.session.unconfigured'

  const rejected = feedback?.kind === 'error' && (
    feedback.error.status === 404 ||
    (feedback.error.status === 403 && !isMissingSession(feedback.error))
  )
  const disabled = busy || disabledReason !== null || feedback?.kind === 'conflict' || rejected

  async function submit(action: ConfirmationAction, element: HTMLElement | null) {
    if (running.current || disabled) return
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
        if (isMissingSession(error)) {
          session.setSession(null)
          setVerification(action)
        }
        if (error.status === 409) {
          setFeedback({ kind: 'conflict', error, actionId: action.id })
          return
        }
        if (error.status !== 0 && error.status < 500 && error.code !== 'invalid_response') {
          setFeedback({ kind: 'error', error })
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
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      await reload()
      setFeedback(null)
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  return {
    busy, verification, feedback, disabled, disabledReason, submit, reread,
    configurationError: disabledReason === 'knowledge.session.statusError' ? configuration.error : null,
    rereadConfiguration: configuration.reload,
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
  return error.status === 403 && error.code === 'confirmation_required'
}
