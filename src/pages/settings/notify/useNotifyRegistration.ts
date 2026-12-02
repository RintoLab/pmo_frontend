import { useEffect, useRef, useState } from 'react'
import { feishuNotify, notifyErrorCode, type NotifyRegistration } from '@/api/feishuNotify'

const storageKey = 'pmo.feishu-notify.registration-id'

function restoreId() {
  try { return sessionStorage.getItem(storageKey) } catch { return null }
}

function rememberId(id: string | null) {
  try {
    if (id) sessionStorage.setItem(storageKey, id)
    else sessionStorage.removeItem(storageKey)
  } catch { /* Registration still works when browser storage is disabled. */ }
}

export function registrationPollDelay(session: NotifyRegistration, now = Date.now()) {
  const untilPoll = Date.parse(session.poll_after ?? '') - now + 1000
  const untilExpiry = Date.parse(session.expires_at) - now + 250
  const delay = Math.min(untilPoll || 2500, untilExpiry || 2500)
  return Math.max(1500, Math.min(10_000, delay))
}

export function useNotifyRegistration(onRegistered: () => void) {
  const [id, setId] = useState(restoreId)
  const [session, setSession] = useState<NotifyRegistration | null>(null)
  const [readError, setReadError] = useState<string | null>(null)
  const [startError, setStartError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [retryCount, setRetryCount] = useState(0)
  const createRequest = useRef<AbortController | null>(null)
  const stopPolling = useRef<(() => void) | null>(null)

  useEffect(() => () => createRequest.current?.abort(), [])

  useEffect(() => {
    if (!id) return
    const request = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    function stop() {
      request.abort()
      clearTimeout(timer)
    }
    stopPolling.current = stop

    async function read(registrationId: string) {
      try {
        const current = await feishuNotify.getRegistration(registrationId, request.signal)
        if (request.signal.aborted) return
        setReadError(null)
        setSession(current)
        if (current.state === 'registered') onRegistered()
        if (current.state === 'pending') {
          timer = setTimeout(() => void read(registrationId), registrationPollDelay(current))
        }
      } catch (error) {
        if (request.signal.aborted) return
        const code = notifyErrorCode(error)
        setReadError(code)
        if (code === 'not_found') {
          rememberId(null)
          setSession(null)
          setId(null)
        } else {
          timer = setTimeout(() => void read(registrationId), 5000)
        }
      }
    }

    void read(id)
    return () => {
      stop()
      stopPolling.current = null
    }
  }, [id, retryCount, onRegistered])

  // The dialog calls this before unmounting. Unmount alone must preserve the ID for reload.
  function abandon() {
    createRequest.current?.abort()
    stopPolling.current?.()
    rememberId(null)
  }

  async function start(name: string) {
    if (createRequest.current || (id && (!session || session.state === 'pending'))) return false
    const request = new AbortController()
    createRequest.current = request
    setStarting(true)
    setStartError(null)
    try {
      const created = await feishuNotify.startRegistration(name.trim(), request.signal)
      if (request.signal.aborted) return false
      rememberId(created.id)
      setReadError(null)
      setRetryCount(0)
      setSession(created)
      setId(created.id)
      return true
    } catch (error) {
      if (!request.signal.aborted) setStartError(notifyErrorCode(error))
      return false
    } finally {
      createRequest.current = null
      if (!request.signal.aborted) setStarting(false)
    }
  }

  return {
    session, restoring: !!id && !session, readError, startError, starting, start, abandon,
    retry: () => setRetryCount(count => count + 1),
  }
}
