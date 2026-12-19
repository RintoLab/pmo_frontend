import { useEffect, useRef } from 'react'

export const DEFAULT_REVALIDATE_THROTTLE_MS = 1500

export function useRevalidateOnFocus(
  revalidate: () => void,
  enabled: boolean,
  throttleMs = DEFAULT_REVALIDATE_THROTTLE_MS,
): void {
  const revalidateRef = useRef(revalidate)
  revalidateRef.current = revalidate
  const lastTriggeredRef = useRef(0)

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return

    const trigger = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      const now = Date.now()
      if (now - lastTriggeredRef.current < throttleMs) return
      lastTriggeredRef.current = now
      revalidateRef.current()
    }

    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        trigger()
      }
    }

    window.addEventListener('focus', trigger)
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility)
    }
    return () => {
      window.removeEventListener('focus', trigger)
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility)
      }
    }
  }, [enabled, throttleMs])
}
