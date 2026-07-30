import { config } from '@/config'
import { ApiError, parseApiError } from '@/api/errors'
import { getActiveLocale, translate } from '@/i18n'

type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

export type RequestOptions = {
  method?: HttpMethod
  body?: unknown
  signal?: AbortSignal
  /** Skip JSON parse for 204 etc. */
  expectEmpty?: boolean
}

function buildUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${config.apiBaseUrl}${normalized}`
}

function buildHeaders(hasBody: boolean): HeadersInit {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (hasBody) {
    headers['Content-Type'] = 'application/json'
  }
  if (config.apiToken) {
    headers.Authorization = `Bearer ${config.apiToken}`
  }
  return headers
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET'
  const hasBody = options.body !== undefined && options.body !== null

  let response: Response
  try {
    response = await fetch(buildUrl(path), {
      method,
      headers: buildHeaders(hasBody),
      body: hasBody ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    })
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'AbortError'
        ? translate(getActiveLocale(), 'error.network.aborted')
        : translate(getActiveLocale(), 'error.network.unreachable')
    throw new ApiError({ status: 0, code: 'network_error', message })
  }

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
  if (!contentType.includes('application/json')) {
    throw new ApiError({
      status: response.status,
      code: 'invalid_response',
      message: translate(getActiveLocale(), 'error.network.invalidJson'),
    })
  }

  return (await response.json()) as T
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) =>
    apiRequest<T>(path, { method: 'GET', signal }),

  post: <T>(path: string, body?: unknown, signal?: AbortSignal) =>
    apiRequest<T>(path, { method: 'POST', body, signal }),

  patch: <T>(path: string, body?: unknown, signal?: AbortSignal) =>
    apiRequest<T>(path, { method: 'PATCH', body, signal }),

  put: <T>(path: string, body?: unknown, signal?: AbortSignal) =>
    apiRequest<T>(path, { method: 'PUT', body, signal }),

  delete: (path: string, signal?: AbortSignal) =>
    apiRequest<void>(path, { method: 'DELETE', expectEmpty: true, signal }),
}
