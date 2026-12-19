import { api, apiResponse } from './client'
import { ApiError, parseApiError } from './errors'
import { getActiveLocale, translate } from '@/i18n'

export type Option = { id: string; property_id: string; value: string; position: number }
export type Label = Option & { name: string }
export type LabelTarget = { kind: 'requirements' | 'documents' | 'cases'; id: string }

export function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value)
}

export function isOption(value: unknown): value is Option {
  const row = value as Partial<Option> | null
  return isId(row?.id) && isId(row?.property_id) && typeof row.value === 'string' &&
    typeof row.position === 'number' && Number.isSafeInteger(row.position) && row.position >= 0
}

function isLabel(value: unknown): value is Label {
  return isOption(value) && 'name' in value && typeof value.name === 'string'
}

export function isLabels(value: unknown): value is Label[] {
  return Array.isArray(value) && value.every(isLabel) && new Set(value.map(row => row.id)).size === value.length
}

export function invalidCatalogueResponse(status = 200): never {
  throw new ApiError({ status, code: 'invalid_response', message: translate(getActiveLocale(), 'labels.invalid') })
}

export async function labelCatalogue(signal?: AbortSignal) {
  const rows = await api.get<unknown>('/labels', signal)
  if (!isLabels(rows)) invalidCatalogueResponse()
  return rows
}

function path({ kind, id }: LabelTarget) {
  return `/${kind}/${encodeURIComponent(id)}/labels`
}

export async function boundLabels(target: LabelTarget, signal?: AbortSignal) {
  const result = await api.get<{ data: unknown }>(path(target), signal)
  if (!isLabels(result?.data)) invalidCatalogueResponse()
  return result.data
}

export async function setBound(target: LabelTarget, label: Label, selected: boolean, signal: AbortSignal) {
  const url = `${path(target)}/${encodeURIComponent(label.id)}`
  if (!selected) {
    const response = await apiResponse(url, { method: 'DELETE', signal, redirect: 'error' })
    if (!response.ok) throw await parseApiError(response)
    // A proxy can return a 200 HTML page instead of the expected empty 204.
    // The write outcome is then unknown: verify bindings rather than retrying.
    if (response.status !== 204) invalidCatalogueResponse(response.status)
    return null
  }
  const result = await api.put<{ data: unknown }>(url, undefined, signal)
  if (!isLabel(result?.data) || result.data.id !== label.id || result.data.property_id !== label.property_id) invalidCatalogueResponse()
  return result.data
}
