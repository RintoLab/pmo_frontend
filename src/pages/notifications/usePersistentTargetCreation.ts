import { useRef, useState } from 'react'
import { ApiError } from '@/api/errors'
import { notifyErrorCode } from '@/api/feishuNotify'
import { writeUncertain } from '@/api/notificationRules'
import { notifications } from '@/api/notifications'
import { persistentChannelName } from '@/lib/persistentChannelName'
import type { PersistentTarget, Target } from '@/types/notifications'

export type PersistentCreateError = 'invalidName' | 'nameTaken' | 'unauthorized' | 'rejected'
export type PersistentCreateState =
  | { kind: 'editing'; rawName: string; error?: PersistentCreateError }
  | { kind: 'saving'; rawName: string }
  | { kind: 'created'; target: PersistentTarget }
  | { kind: 'unknown'; rawName: string; checking: boolean }
  | { kind: 'matched'; target: Target }
  | { kind: 'notFound'; rawName: string }

export function persistentCreateError(error: unknown): PersistentCreateError | 'unknown' {
  if (writeUncertain(error)) return 'unknown'
  if (error instanceof ApiError) {
    if (error.status === 409 && notifyErrorCode(error) === 'channel_name_taken') return 'nameTaken'
    if (error.status === 401) return 'unauthorized'
    if (error.status === 422) return 'invalidName'
  }
  return 'rejected'
}

export function matchPersistentTarget(rows: Target[], rawName: string) {
  const { name } = persistentChannelName(rawName)
  return rows.find(target => target.kind === 'persistent' && target.name === name)
}

/** Lives with the single target resource, not with a tab or modal. */
export function usePersistentTargetCreation(reload: () => Promise<Target[] | undefined>) {
  const [state, setState] = useState<PersistentCreateState>({ kind: 'editing', rawName: '' })
  const busy = useRef(false)
  function begin() {
    if (busy.current || state.kind === 'unknown' || state.kind === 'notFound') return
    if (state.kind !== 'editing') setState({ kind: 'editing', rawName: '' })
  }
  function edit(rawName: string) {
    if (!busy.current && state.kind === 'editing') setState({ kind: 'editing', rawName })
  }
  function backToEditing() {
    if (!busy.current && state.kind === 'notFound') setState({ kind: 'editing', rawName: state.rawName })
  }
  async function submit() {
    if (busy.current || state.kind !== 'editing') return
    const { rawName } = state
    if (!persistentChannelName(rawName).valid) {
      setState({ kind: 'editing', rawName, error: 'invalidName' })
      return
    }
    busy.current = true
    setState({ kind: 'saving', rawName })
    try {
      const target = await notifications.createPersistentTarget(rawName)
      setState({ kind: 'created', target })
    } catch (e) {
      const error = persistentCreateError(e)
      setState(error === 'unknown' ? { kind: 'unknown', rawName, checking: false } : { kind: 'editing', rawName, error })
      busy.current = false
      return
    }
    // The write is settled. A list failure cannot make it uncertain again.
    try {
      await reload()
    } finally {
      busy.current = false
    }
  }
  async function verify() {
    if (busy.current || state.kind !== 'unknown') return
    const { rawName } = state
    busy.current = true
    setState({ kind: 'unknown', rawName, checking: true })
    try {
      const rows = await reload()
      if (!rows) setState({ kind: 'unknown', rawName, checking: false })
      else {
        const target = matchPersistentTarget(rows, rawName)
        setState(target ? { kind: 'matched', target } : { kind: 'notFound', rawName })
      }
    } finally {
      busy.current = false
    }
  }
  return { state, begin, edit, backToEditing, submit, verify }
}

export type PersistentTargetCreation = ReturnType<typeof usePersistentTargetCreation>
