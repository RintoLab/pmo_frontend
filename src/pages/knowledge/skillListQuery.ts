import { useSearchParams } from 'react-router-dom'
import type { Skill } from '@/api/knowledge'

const skillFilterKeys = ['q', 'label_id'] as const
type SkillFilterKey = typeof skillFilterKeys[number]

export function useSkillListFilters() {
  const [params, setParams] = useSearchParams()
  const name = params.get('q') ?? ''
  const labelId = params.get('label_id') ?? ''

  function setFilter(key: SkillFilterKey, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  function clear() {
    const next = new URLSearchParams(params)
    for (const key of skillFilterKeys) next.delete(key)
    setParams(next, { replace: true })
  }

  return { name, labelId, search: skillListSearch(params), active: Boolean(name.trim() || labelId), setFilter, clear }
}

// Preserve list navigation context, but never carry the record's source selection back to the list.
export function skillListSearch(params: URLSearchParams) {
  const filters = new URLSearchParams()
  for (const key of skillFilterKeys) {
    const value = params.get(key)
    if (value) filters.set(key, value)
  }
  return filters.size ? `?${filters}` : ''
}

export function matchSkillName(records: Skill[], name: string) {
  const needle = name.trim().toLowerCase()
  return needle ? records.filter(skill => skill.name.toLowerCase().includes(needle)) : records
}
