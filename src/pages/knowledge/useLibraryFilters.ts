import { useSearchParams } from 'react-router-dom'

export function useLibraryFilters() {
  const [params, setParams] = useSearchParams()
  const confirmation = params.get('confirmed')
  const archive = params.get('archived')
  const confirmed = confirmation === 'all' ? undefined : confirmation === 'true'
  const archived = archive === 'true' ? true : archive === 'false' ? false : undefined
  const labelId = params.get('label_id') ?? ''

  function setFilter(key: 'label_id' | 'confirmed' | 'archived', value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next)
  }

  return { confirmed, archived, labelId, setFilter }
}
