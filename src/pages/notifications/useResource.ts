import { useCallback, useEffect, useRef, useState } from 'react'
import { notifyErrorCode } from '@/api/feishuNotify'

export function useResource<T>(load: (signal: AbortSignal) => Promise<T>) {
  const active = useRef<AbortController | null>(null)
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  // Callers reconciling a write need this read's result, never the cached data.
  const reload = useCallback(async (): Promise<T | undefined> => {
    active.current?.abort()
    const ctl = new AbortController()
    active.current = ctl
    setLoading(true)
    setError('')
    try {
      const value = await load(ctl.signal)
      if (ctl.signal.aborted) return
      setData(value)
      return value
    } catch (e) {
      if (!ctl.signal.aborted) setError(notifyErrorCode(e))
    } finally {
      if (!ctl.signal.aborted) {
        active.current = null
        setLoading(false)
      }
    }
  }, [load])
  useEffect(() => {
    void reload()
    return () => active.current?.abort()
  }, [reload])
  return { data, error, loading, reload }
}
