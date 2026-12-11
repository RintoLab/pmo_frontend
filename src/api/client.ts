import { config } from '@/config'
import { getApiToken } from '@/api/apiToken'
import { ApiError, parseApiError } from '@/api/errors'
import { getActiveLocale, translate } from '@/i18n'

type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

export type RequestOptions = {
  method?: HttpMethod
  body?: unknown
  signal?: AbortSignal
  headers?: Record<string, string>
  credentials?: RequestCredentials
  redirect?: RequestRedirect
  cache?: RequestCache
  /** Skip JSON parse for 204 etc. */
  expectEmpty?: boolean
}

function buildUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${config.apiBaseUrl}${normalized}`
}

function buildHeaders(hasJsonBody: boolean, accept = 'application/json'): Record<string, string> {
  const headers: Record<string, string> = { Accept: accept }
  if (hasJsonBody) {
    headers['Content-Type'] = 'application/json'
  }
  const token = getApiToken()
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  return headers
}

/** Shared authenticated transport for endpoints that need their own response decoding. */
export async function apiResponse(path: string, options: RequestOptions = {}): Promise<Response> {
  const method = options.method ?? 'GET'
  const hasBody = options.body !== undefined && options.body !== null
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData

  try {
    return await fetch(buildUrl(path), {
      method,
      headers: { ...buildHeaders(hasBody && !isFormData), ...options.headers },
      body: hasBody
        ? isFormData
          ? (options.body as FormData)
          : JSON.stringify(options.body)
        : undefined,
      signal: options.signal,
      credentials: options.credentials,
      redirect: options.redirect,
      cache: options.cache,
    })
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'AbortError'
        ? translate(getActiveLocale(), 'error.network.aborted')
        : translate(getActiveLocale(), 'error.network.unreachable')
    throw new ApiError({ status: 0, code: 'network_error', message })
  }
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await apiResponse(path, options)
  if (response.status === 204 || options.expectEmpty) {
    if (!response.ok) {
      throw await parseApiError(response)
    }
    return undefined as T
  }

  if (!response.ok) {
    throw await parseApiError(response)
  }

  if (response.status === 204) {
    return undefined as T
  }

  const contentType = response.headers.get('content-type') ?? ''
  try {
    if (contentType.includes('application/json')) return (await response.json()) as T
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
  }
  throw new ApiError({
    status: response.status,
    code: 'invalid_json',
    message: translate(getActiveLocale(), 'error.network.invalidJson'),
  })
}

export async function apiBlob(path: string, signal?: AbortSignal): Promise<Blob> {
  let response: Response
  try {
    response = await fetch(buildUrl(path), {
      headers: buildHeaders(false, '*/*'),
      signal,
    })
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'AbortError'
        ? translate(getActiveLocale(), 'error.network.aborted')
        : translate(getActiveLocale(), 'error.network.unreachable')
    throw new ApiError({ status: 0, code: 'network_error', message })
  }
  if (!response.ok) throw await parseApiError(response)
  return response.blob()
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) =>
    apiRequest<T>(path, { method: 'GET', signal }),

  post: <T>(path: string, body?: unknown, signal?: AbortSignal) =>
    apiRequest<T>(path, { method: 'POST', body, signal }),

  postForm: <T>(path: string, body: FormData, signal?: AbortSignal) =>
    apiRequest<T>(path, { method: 'POST', body, signal }),

  patch: <T>(path: string, body?: unknown, signal?: AbortSignal) =>
    apiRequest<T>(path, { method: 'PATCH', body, signal }),

  put: <T>(path: string, body?: unknown, signal?: AbortSignal) =>
    apiRequest<T>(path, { method: 'PUT', body, signal }),

  delete: (path: string, signal?: AbortSignal) =>
    apiRequest<void>(path, { method: 'DELETE', expectEmpty: true, signal }),

  deleteJson: <T>(path: string, signal?: AbortSignal) =>
    apiRequest<T>(path, { method: 'DELETE', signal }),
}
