import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { LabelMatch, LibraryFilters } from '@/api/knowledge'

const booleanFilter = (value: string | null) => value === 'true' ? true : value === 'false' ? false : undefined

// A partial page without pending rows cannot rule out pending facts on other pages.
export function hasPendingFacts(confirmed: boolean | undefined, page: {
  total: number
  records: { pending: string | null }[]
}): boolean | undefined {
  if (confirmed === false) return page.total > 0
  if (confirmed === true) return undefined
  if (page.records.some(row => row.pending !== null)) return true
  return page.records.length === page.total ? false : undefined
}

export function readLibraryFilters(params: URLSearchParams): LibraryFilters {
  const status = { confirmed: booleanFilter(params.get('confirmed')), archived: booleanFilter(params.get('archived')) }
  const ids = params.get('label_ids')
  if (ids !== null) return {
    ...status,
    labelIds: [...new Set(ids.split(',').filter(Boolean))],
    labelMatch: ids && params.get('label_match') === 'all' ? 'all' : 'any',
  }
  const labelId = params.get('label_id')
  return labelId ? { ...status, labelId } : status
}

export function withLibraryLabels(params: URLSearchParams, ids: string[], mode: LabelMatch) {
  const next = new URLSearchParams(params)
  next.delete('page')
  next.delete('label_id')
  if (next.get('projection') === 'management') next.delete('cursor')
  if (ids.length) {
    next.set('label_ids', ids.join(','))
    next.set('label_match', mode)
  } else {
    next.delete('label_ids')
    next.delete('label_match')
  }
  return next
}

export function useLibraryFilters() {
  const [params, setParams] = useSearchParams()
  const query = useMemo(() => readLibraryFilters(params), [params])
  const labelIds = query.labelIds ?? (query.labelId ? [query.labelId] : [])
  const labelMatch = query.labelMatch ?? 'any'

  function setFilter(key: 'confirmed' | 'archived', value: string) {
    const next = new URLSearchParams(params)
    next.delete('page')
    if (value === 'true' || value === 'false') next.set(key, value)
    else next.delete(key)
    setParams(next)
  }

  return {
    query, confirmed: query.confirmed, archived: query.archived, setFilter, labelIds, labelMatch,
    setLabelIds: (ids: string[]) => setParams(withLibraryLabels(params, ids, labelMatch)),
    setLabelMatch: (mode: LabelMatch) => setParams(withLibraryLabels(params, labelIds, mode)),
  }
}
