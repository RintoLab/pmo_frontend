import { useEffect, useRef, useState } from 'react'
import { ConversationActivityMonitor, type ConversationActivity } from '@/api/conversationActivity'
import type { Conversation } from '@/types/conversations'

export function useConversationActivities(
  conversations: readonly Conversation[] | null,
  reload: () => Promise<void>,
) {
  const [activities, setActivities] = useState<Record<string, ConversationActivity>>({})
  const monitorRef = useRef<ConversationActivityMonitor | null>(null)
  const reloadRef = useRef(reload)
  reloadRef.current = reload

  useEffect(() => {
    const monitor = new ConversationActivityMonitor(setActivities)
    monitorRef.current = monitor
    let stopped = false
    let refreshing = false
    const refresh = async () => {
      if (stopped || refreshing || document.visibilityState === 'hidden') return
      refreshing = true
      try {
        await reloadRef.current()
      } finally {
        refreshing = false
      }
    }
    // REST 元数据用于发现其他窗口新启动/替换的进程，回复与提问通过频道实时推送。
    const timer = window.setInterval(() => void refresh(), 5000)
    const onFocus = () => void refresh()
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      stopped = true
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
      monitor.dispose()
      monitorRef.current = null
    }
  }, [])

  useEffect(() => {
    monitorRef.current?.update(conversations ?? [])
  }, [conversations])

  return activities
}
