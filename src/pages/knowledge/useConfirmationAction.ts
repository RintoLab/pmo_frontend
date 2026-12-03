import { useRef, useState } from 'react'
import type { ConfirmationStatus } from '@/api/knowledge'
import { ApiError } from '@/api/errors'
import { useFlash } from '@/components/ui/flashContext'
import { useT } from '@/i18n/context'

type ConfirmationAction = {
  id: 'habit.confirm' | 'fact.confirm' | 'skill.confirm'
  run: () => Promise<ConfirmationStatus>
}

type Feedback =
  | { kind: 'unknown'; error: ApiError | null }
  | { kind: 'error'; error: ApiError }
  | { kind: 'conflict'; error: ApiError; actionId: ConfirmationAction['id'] }

export function useConfirmationAction(reload: () => Promise<void>) {
  const flash = useFlash()
  const t = useT()
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)

  const rejected = feedback?.kind === 'error' &&
    (feedback.error.status === 404 || feedback.error.status === 403 ||
      feedback.error.code === 'skill_artifact_unverified')
  const disabled = busy || feedback?.kind === 'conflict' || rejected

  async function submit(action: ConfirmationAction) {
    if (running.current || disabled) return
    setFeedback(null)
    running.current = true
    setBusy(true)
    try {
      const status = await action.run()
      flash.success(t(status === 'already_confirmed' ? 'knowledge.action.alreadyConfirmed' : 'knowledge.action.confirmed'))
      await reload()
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 409 && error.code !== 'skill_artifact_unverified') {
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

  return { busy, feedback, disabled, submit, reread }
}

export type ConfirmationActionState = ReturnType<typeof useConfirmationAction>
