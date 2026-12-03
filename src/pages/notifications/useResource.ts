import { useCallback, useEffect, useState } from 'react'
import { notifyErrorCode } from '@/api/feishuNotify'

export function useResource<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [revision, revise] = useState(0)
  const reload = useCallback(() => revise((n) => n + 1), [])
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    const ctl = new AbortController()
    setLoading(true)
    setError('')
    load(ctl.signal)
      .then(
        (value) => {
          if (!ctl.signal.aborted) setData(value)
        },
        (e) => {
          if (!ctl.signal.aborted) setError(notifyErrorCode(e))
        },
      )
      .finally(() => {
        if (!ctl.signal.aborted) setLoading(false)
      })
    return () => ctl.abort()
  }, [load, revision])
  return { data, error, loading, reload }
}
