import { ApiError } from './errors'

export const libraryPageSizes = [10, 20, 50] as const
export const defaultPageSize = 20

export function pageSize(params: URLSearchParams) {
  return libraryPageSizes.find(size => String(size) === params.get('limit')) ?? defaultPageSize
}

export function setLibraryPage(query: URLSearchParams, params: URLSearchParams) {
  const limit = pageSize(params)
  const requested = Number(params.get('page'))
  const page = Number.isSafeInteger(requested) && requested > 0 && (requested - 1) * limit <= 2_147_483_647
    ? requested : 1
  query.set('sort', 'revision_desc')
  query.set('limit', String(limit))
  query.set('offset', String((page - 1) * limit))
  return { page, limit }
}

function invalid(): never {
  throw new ApiError({ status: 200, code: 'invalid_response', message: 'Invalid library page' })
}

export function libraryPage({ total }: Record<string, unknown>, { page, limit }: { page: number; limit: number }) {
  if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0) invalid()
  return { page, total, pages: Math.max(1, Math.ceil(total / limit)) }
}

export function updatedTime(value: unknown) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isFinite(time) ? time : invalid()
}
