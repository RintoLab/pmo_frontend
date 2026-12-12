import { api } from './client'
import { invalidCatalogueResponse, isId, isOption, type Option } from './labels'

export type PropertyKey = {
  id: string
  name: string
  value_type: 'multi_select'
  lock_version: number
  options: Option[]
}
export type PropertyDraft = { name: string; options: { id?: string; value: string }[] }

export function isProperty(value: unknown): value is PropertyKey {
  const key = value as Partial<PropertyKey> | null
  return isId(key?.id) && typeof key?.name === 'string' && key.value_type === 'multi_select' &&
    typeof key.lock_version === 'number' && Number.isSafeInteger(key.lock_version) && key.lock_version >= 1 &&
    Array.isArray(key.options) && key.options.every((row, i) => isOption(row) && row.property_id === key.id && row.position === i) &&
    new Set(key.options.map(row => row.id)).size === key.options.length
}

export async function listProperties(signal: AbortSignal) {
  const body = await api.get<{ data: unknown }>('/properties', signal)
  if (!Array.isArray(body?.data) || !body.data.every(isProperty)) invalidCatalogueResponse()
  return body.data
}

function single(body: { data: unknown }, id?: string) {
  if (!isProperty(body?.data) || (id && body.data.id !== id)) invalidCatalogueResponse()
  return body.data
}

export async function getProperty(id: string, signal: AbortSignal) {
  return single(await api.get(`/properties/${encodeURIComponent(id)}`, signal), id)
}

export function changedOptions(base: PropertyKey, draft: PropertyDraft) {
  return base.options.length !== draft.options.length || draft.options.some(({ id, value }, i) =>
    id !== base.options[i].id || value !== base.options[i].value)
}

export async function saveProperty(base: PropertyKey | null, draft: PropertyDraft) {
  // Trimming and case mapping are server rules. The original bytes matter even
  // when a change will normalize to the same name in the database.
  const { name } = draft
  const options = draft.options.map(({ id, value }) => id ? { id, value } : { value })
  if (!base) return single(await api.post('/properties', { name, options }))
  return single(await api.patch(`/properties/${base.id}`, {
    expected_lock_version: base.lock_version,
    ...(name !== base.name && { name }),
    ...(changedOptions(base, draft) && { options }),
  }), base.id)
}
