import { api } from './client'
import { ApiError } from './errors'
import { getActiveLocale, translate } from '@/i18n'
import type { DataResponse } from '@/types/api'

export interface PrototypeSummary {
  id: string
  title: string
  entry_path: string
  ready: boolean
  file_count: number
  byte_size: number
}

export interface PrototypeFile { path: string; content_base64: string }
const collection = (book: string) => `/worksets/${encodeURIComponent(book)}/prototypes`
const item = (book: string, id: string) => `${collection(book)}/${encodeURIComponent(id)}`

function invalidSummary(): never {
  throw new ApiError({ status: 0, code: 'invalid_response', message: translate(getActiveLocale(), 'prototypes.invalidResponse') })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function summary(value: unknown, book: string): PrototypeSummary {
  if (!isRecord(value) || value.workset_id !== book) return invalidSummary()
  const { id, title, entry_path, ready, file_count, byte_size } = value
  if (typeof id !== 'string' || typeof title !== 'string' || typeof entry_path !== 'string' ||
    typeof ready !== 'boolean' || typeof file_count !== 'number' || !Number.isSafeInteger(file_count) || file_count < 1 ||
    typeof byte_size !== 'number' || !Number.isSafeInteger(byte_size) || byte_size < 0) return invalidSummary()
  return { id, title, entry_path, ready, file_count, byte_size }
}

export async function listPrototypes(book: string, signal: AbortSignal) {
  const response = await api.get<DataResponse<unknown>>(collection(book), signal)
  if (!Array.isArray(response?.data)) return invalidSummary()
  return response.data.map(value => summary(value, book))
}
export async function createPrototype(book: string, title: string, entry_path: string, files: PrototypeFile[]) {
  const response = await api.post<DataResponse<unknown>>(collection(book), { title, entry_path, files })
  return summary(response?.data, book)
}
export async function appendPrototype(book: string, id: string, files: PrototypeFile[]) {
  const response = await api.post<DataResponse<unknown>>(`${item(book, id)}/files`, { files })
  return summary(response?.data, book)
}
export function grantPreview(book: string, id: string, signal: AbortSignal) {
  return api.post<DataResponse<{ url: string; expires_in: number }>>(`${item(book, id)}/preview`, {}, signal)
}
