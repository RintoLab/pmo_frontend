import { useSearchParams } from 'react-router-dom'
import type { LabelMatch, Skill } from '@/api/knowledge'

const skillFilterKeys = ['q', 'label_id', 'label_ids', 'label_match'] as const

export function readSkillLabelFilters(params: URLSearchParams) {
  // Accept links from the old single-label filter; the multi-label form takes precedence.
  const labelIds = [...new Set((params.get('label_ids') ?? params.get('label_id') ?? '').split(',').map(id => id.trim()).filter(Boolean))]
  const labelMatch: LabelMatch = labelIds.length && params.get('label_match') === 'all' ? 'all' : 'any'
  return { labelIds, labelMatch }
}

function writeSkillLabelFilters(params: URLSearchParams, ids: string[], match: LabelMatch) {
  params.delete('label_id')
  params.delete('label_ids')
  params.delete('label_match')
  if (ids.length) {
    params.set('label_ids', ids.join(','))
    params.set('label_match', match)
  }
}

export function useSkillListFilters() {
  const [params, setParams] = useSearchParams()
  const name = params.get('q') ?? ''
  const { labelIds, labelMatch } = readSkillLabelFilters(params)

  function setName(value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set('q', value)
    else next.delete('q')
    setParams(next, { replace: true })
  }

  function setLabels(ids: string[], match: LabelMatch) {
    const next = new URLSearchParams(params)
    writeSkillLabelFilters(next, ids, match)
    setParams(next, { replace: true })
  }

  function clear() {
    const next = new URLSearchParams(params)
    for (const key of skillFilterKeys) next.delete(key)
    setParams(next, { replace: true })
  }

  return { name, labelIds, labelMatch, search: skillListSearch(params), active: Boolean(name.trim() || labelIds.length), setName, setLabels, clear }
}

// Preserve list navigation context, but never carry the record's source selection back to the list.
export function skillListSearch(params: URLSearchParams) {
  const filters = new URLSearchParams()
  const name = params.get('q')
  if (name) filters.set('q', name)
  const { labelIds, labelMatch } = readSkillLabelFilters(params)
  writeSkillLabelFilters(filters, labelIds, labelMatch)
  return filters.size ? `?${filters}` : ''
}

export function matchSkillName(records: Skill[], name: string) {
  const needle = name.trim().toLowerCase()
  return needle ? records.filter(skill => skill.name.toLowerCase().includes(needle)) : records
}
