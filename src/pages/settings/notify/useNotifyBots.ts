import { useCallback, useEffect, useRef, useState } from 'react'
import { feishuNotify, notifyErrorCode, type NotifyBot } from '@/api/feishuNotify'

export function useNotifyBots() {
  const [bots, setBots] = useState<NotifyBot[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(true)
  const [revision, setRevision] = useState(0)
  const activeRequest = useRef<AbortController | null>(null)

  const refresh = useCallback((updated?: NotifyBot) => {
    activeRequest.current?.abort()
    if (updated) {
      setBots(current => current?.map(bot =>
        bot.id === updated.id ? updated : updated.default ? { ...bot, default: false } : bot,
      ) ?? null)
    }
    setRefreshing(true)
    setRevision(value => value + 1)
  }, [])

  useEffect(() => {
    const request = new AbortController()
    activeRequest.current = request
    let timer: ReturnType<typeof setTimeout> | undefined

    async function read() {
      try {
        const response = await feishuNotify.listBots(request.signal)
        if (request.signal.aborted) return
        setError(null)
        setBots(response.bots)
        if (response.bots.some(bot => bot.state === 'testing' || bot.challenge_expires_at)) {
          timer = setTimeout(() => void read(), 3000)
        }
      } catch (err) {
        if (request.signal.aborted) return
        const code = notifyErrorCode(err)
        setError(code)
        if (code === 'network_error' || code === 'http_502' || code === 'http_503' || code === 'http_504') {
          timer = setTimeout(() => void read(), 5000)
        }
      } finally {
        if (!request.signal.aborted) setRefreshing(false)
      }
    }

    void read()
    return () => {
      request.abort()
      clearTimeout(timer)
    }
  }, [revision])

  return { bots, error, refreshing, refresh }
}
