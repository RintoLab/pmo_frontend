import { useRef, useState } from 'react'
import { ApiError } from '@/api/errors'

type ConfirmationAction = {
  id: 'habit.confirm' | 'fact.confirm' | 'fact.archive'
  run: () => Promise<unknown>
}

type Feedback =
  | { kind: 'success' }
  | { kind: 'unknown'; error: ApiError | null }
  | { kind: 'error'; error: ApiError }
  | { kind: 'conflict'; error: ApiError; actionId: ConfirmationAction['id'] }

export function useConfirmationAction(reload: () => Promise<void>) {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)

  const rejected = feedback?.kind === 'error' &&
    (feedback.error.status === 404 || feedback.error.status === 403)
  const disabled = busy || feedback?.kind === 'conflict' || rejected

  async function submit(action: ConfirmationAction) {
    if (running.current || disabled) return
    setFeedback(null)
    running.current = true
    setBusy(true)
    try {
      await action.run()
      await reload()
      setFeedback({ kind: 'success' })
    } catch (error) {
      if (error instanceof ApiError) {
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

  return { busy, feedback, disabled, submit, reread }
}

export type ConfirmationActionState = ReturnType<typeof useConfirmationAction>
