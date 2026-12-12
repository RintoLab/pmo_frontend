import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '@/api/errors'
import { getActiveLocale, translate } from '@/i18n'

export type AsyncState<T> =
  | { status: 'idle' | 'loading'; data: T | null; error: ApiError | null }
  | { status: 'success'; data: T; error: null }
  | { status: 'error'; data: T | null; error: ApiError }

function toApiError(err: unknown): ApiError {
  return err instanceof ApiError
    ? err
    : new ApiError({
        status: 0,
        code: 'unknown',
        message:
          err instanceof Error
            ? err.message
            : translate(getActiveLocale(), 'common.unknownError'),
      })
}

export function useAsync<T>(
  loader: (signal: AbortSignal) => Promise<T>,
  deps: unknown[] = [],
) {
  const [state, setState] = useState<AsyncState<T>>({
    status: 'loading',
    data: null,
    error: null,
  })
  const loaderRef = useRef(loader)
  loaderRef.current = loader
  const abortRef = useRef<AbortController | null>(null)

  const run = useCallback(async () => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setState((prev) => ({
      status: 'loading',
      data: prev.data,
      error: null,
    }))

    try {
      const data = await loaderRef.current(controller.signal)
      if (!controller.signal.aborted) {
        setState({ status: 'success', data, error: null })
      }
    } catch (err) {
      if (controller.signal.aborted) return
      setState((prev) => ({ status: 'error', data: prev.data, error: toApiError(err) }))
    }
  }, [])

  useEffect(() => {
    void run()
    return () => {
      abortRef.current?.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  // Apply a confirmed write to the cached read; an older in-flight read must not undo it.
  function updateData(update: (data: NonNullable<T>) => NonNullable<T>) {
    abortRef.current?.abort()
    setState((prev) => prev.data == null ? prev : { status: 'success', data: update(prev.data), error: null })
  }

  // A complete read can also seed an empty cache (e.g. a dialog reopened
  // during reconciliation). Never let an older in-flight load overwrite it.
  function replaceData(data: NonNullable<T>) {
    abortRef.current?.abort()
    setState({ status: 'success', data, error: null })
  }

  return { ...state, reload: run, updateData, replaceData }
}
