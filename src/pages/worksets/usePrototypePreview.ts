import { useState } from 'react'
import { ApiError } from '@/api/errors'
import { grantPreview, type PrototypeSummary } from '@/api/worksetPrototypes'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { isolatedGrant } from './prototypeBundle'

export function usePrototypePreview(book: string, selected?: PrototypeSummary) {
  const t = useT()
  const [attempt, setAttempt] = useState(0)
  const id = selected?.ready ? selected.id : undefined
  const count = selected?.file_count
  const grant = useAsync(async signal => {
    if (!id) return null
    const target = { id, count, attempt }
    try {
      const { data } = await grantPreview(book, id, signal)
      const url = isolatedGrant(data?.url, new URL(window.location.href))
      return url ? { ...target, url } : { ...target, error: t('prototypes.unsafeGrant') }
    } catch (error) {
      return { ...target, error: error instanceof ApiError ? error.summary : t('prototypes.previewFailed') }
    }
  }, [book, id, count, attempt])

  // useAsync retains the previous response until the next load starts. Never
  // show it on a different route or reuse it while refreshing the same URL.
  const result = grant.data
  const current = grant.status === 'success' && result && result.id === id &&
    result.count === count && result.attempt === attempt ? result : null
  const busy = !!id && !current
  function refresh() {
    if (id && !busy) setAttempt(attempt + 1)
  }
  return {
    busy, refresh,
    url: current && 'url' in current ? current.url : null,
    error: current && 'error' in current ? current.error : null,
  }
}
