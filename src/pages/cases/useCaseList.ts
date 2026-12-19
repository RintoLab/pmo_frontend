import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  listCases,
  searchCases,
  type CaseLabelMatch,
  type CaseSummary,
} from '@/api/cases'
import { ApiError } from '@/api/errors'
import { labelCatalogue, type Label } from '@/api/labels'
import { useAsync } from '@/hooks/useAsync'
import {
  getCaseListInvalidationVersion,
  subscribeCaseInvalidation,
} from '@/hooks/useCaseInvalidation'
import { useLabelRevision } from '@/hooks/useLabelRevision'
import { useRevalidateOnFocus } from '@/hooks/useRevalidateOnFocus'
import { validateSearchQuery } from '@/lib/cases/validation'

export const CASE_LIST_MAX_LABELS = 50

export interface CaseListFilters {
  q: string
  pendingDelete: boolean | undefined
  labelIds: string[]
  labelMatch: CaseLabelMatch
}

export interface CaseListState {
  queryKey: string
  status: 'loading' | 'ready' | 'empty' | 'error'
  items: CaseSummary[]
  nextCursor: string | null
  error: ApiError | null
  unauthorized: boolean
  loadingMore: boolean
  loadMoreError: ApiError | null
  queryValidationError: string | null
}

export function readCaseListFilters(params: URLSearchParams): CaseListFilters {
  const q = params.get('q') ?? ''
  const rawPending = params.get('pending_delete')
  const pendingDelete = rawPending === 'true' ? true : rawPending === 'false' ? false : undefined
  const rawLabels = params.get('label_ids')
  const labelIds = rawLabels
    ? [...new Set(rawLabels.split(',').map((v) => v.trim()).filter(Boolean))].slice(0, CASE_LIST_MAX_LABELS)
    : []
  const labelMatch: CaseLabelMatch =
    labelIds.length > 0 && params.get('label_match') === 'any' ? 'any' : 'all'
  return { q, pendingDelete, labelIds, labelMatch }
}

export function writeCaseListFilters(filters: CaseListFilters): URLSearchParams {
  const params = new URLSearchParams()
  const trimmedQ = filters.q.trim()
  if (trimmedQ) params.set('q', trimmedQ)
  if (filters.pendingDelete !== undefined) {
    params.set('pending_delete', String(filters.pendingDelete))
  }
  const deduped = [...new Set(filters.labelIds.filter(Boolean))].slice(0, CASE_LIST_MAX_LABELS)
  if (deduped.length > 0) {
    params.set('label_ids', deduped.join(','))
    params.set('label_match', filters.labelMatch)
  }
  return params
}

function filtersSignature(filters: CaseListFilters): string {
  return JSON.stringify({
    q: filters.q.trim(),
    pendingDelete: filters.pendingDelete ?? null,
    labelIds: filters.labelIds,
    labelMatch: filters.labelIds.length > 0 ? filters.labelMatch : null,
  })
}

function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err
  return new ApiError({
    status: 0,
    code: 'unknown',
    message: err instanceof Error ? err.message : 'Unknown error',
  })
}

export interface CaseListApi {
  listCases: typeof listCases
  searchCases: typeof searchCases
}

const defaultApi: CaseListApi = { listCases, searchCases }

export class CaseListController {
  private filters: CaseListFilters
  private state: CaseListState
  private listeners = new Set<() => void>()
  private generation = 0
  private abort: AbortController | null = null
  private loadMoreAbort: AbortController | null = null
  private lastVersion = getCaseListInvalidationVersion()
  private unsubscribeInvalidation: (() => void) | null = null
  private disposed = false
  private readonly api: CaseListApi

  constructor(initialFilters: CaseListFilters, api: CaseListApi = defaultApi) {
    this.api = api
    this.filters = initialFilters
    this.state = {
      queryKey: filtersSignature(initialFilters),
      status: 'loading',
      items: [],
      nextCursor: null,
      error: null,
      unauthorized: false,
      loadingMore: false,
      loadMoreError: null,
      queryValidationError: validateSearchQuery(initialFilters.q),
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getState = (): CaseListState => this.state

  private setState(next: CaseListState) {
    this.state = next
    this.listeners.forEach((listener) => listener())
  }

  start(): void {
    if (this.unsubscribeInvalidation) return
    // StrictMode replays setup after cleanup on the same controller.
    this.disposed = false
    this.unsubscribeInvalidation = subscribeCaseInvalidation(() => {
      if (this.disposed) return
      const nextVersion = getCaseListInvalidationVersion()
      if (nextVersion !== this.lastVersion) {
        this.lastVersion = nextVersion
        void this.reload({ silent: true })
      }
    })
    void this.reload()
  }

  dispose(): void {
    this.disposed = true
    this.abort?.abort()
    this.loadMoreAbort?.abort()
    this.unsubscribeInvalidation?.()
    this.unsubscribeInvalidation = null
    this.listeners.clear()
  }

  setFilters(nextFilters: CaseListFilters): void {
    const nextKey = filtersSignature(nextFilters)
    if (nextKey === this.state.queryKey) return
    this.filters = nextFilters
    this.abort?.abort()
    this.loadMoreAbort?.abort()
    this.generation += 1
    const qErr = validateSearchQuery(nextFilters.q)
    this.setState({
      queryKey: nextKey,
      status: qErr ? 'error' : 'loading',
      items: [],
      nextCursor: null,
      error: null,
      unauthorized: false,
      loadingMore: false,
      loadMoreError: null,
      queryValidationError: qErr,
    })
    if (!qErr) void this.reload()
  }

  async reload(options: { silent?: boolean } = {}): Promise<void> {
    if (this.disposed) return
    const qErr = validateSearchQuery(this.filters.q)
    if (qErr) {
      this.setState({ ...this.state, status: 'error', queryValidationError: qErr })
      return
    }
    this.abort?.abort()
    this.loadMoreAbort?.abort()
    const controller = new AbortController()
    this.abort = controller
    const gen = ++this.generation
    const key = this.state.queryKey

    if (!options.silent || this.state.items.length === 0) {
      this.setState({
        ...this.state,
        status: 'loading',
        error: null,
        loadingMore: false,
        loadMoreError: null,
        queryValidationError: null,
      })
    } else {
      this.setState({ ...this.state, loadingMore: false, loadMoreError: null })
    }

    try {
      const trimmedQ = this.filters.q.trim()
      const shared = {
        pending_delete: this.filters.pendingDelete,
        label_ids: this.filters.labelIds.length > 0 ? this.filters.labelIds : undefined,
        label_match: this.filters.labelIds.length > 0 ? this.filters.labelMatch : undefined,
        limit: 20,
      }
      const page = trimmedQ
        ? await this.api.searchCases({ ...shared, q: trimmedQ }, controller.signal)
        : await this.api.listCases(shared, controller.signal)

      if (this.disposed || controller.signal.aborted || gen !== this.generation || key !== this.state.queryKey) {
        return
      }
      this.setState({
        ...this.state,
        status: page.items.length > 0 ? 'ready' : 'empty',
        items: page.items,
        nextCursor: page.next_cursor,
        error: null,
        unauthorized: false,
        loadingMore: false,
        loadMoreError: null,
      })
    } catch (err) {
      if (this.disposed || controller.signal.aborted || gen !== this.generation || key !== this.state.queryKey) {
        return
      }
      const apiErr = toApiError(err)
      if (apiErr.status === 401 || apiErr.status === 403) {
        this.setState({
          ...this.state,
          status: 'error',
          items: [],
          nextCursor: null,
          error: apiErr,
          unauthorized: true,
          loadingMore: false,
          loadMoreError: null,
        })
        return
      }
      this.setState({ ...this.state, status: 'error', error: apiErr, loadingMore: false })
    }
  }

  async loadMore(): Promise<void> {
    if (
      this.disposed ||
      this.state.loadingMore ||
      this.state.status !== 'ready' ||
      !this.state.nextCursor
    ) {
      return
    }
    this.loadMoreAbort?.abort()
    const controller = new AbortController()
    this.loadMoreAbort = controller
    const gen = this.generation
    const key = this.state.queryKey
    const cursor = this.state.nextCursor

    this.setState({ ...this.state, loadingMore: true, loadMoreError: null })

    try {
      const trimmedQ = this.filters.q.trim()
      const shared = {
        pending_delete: this.filters.pendingDelete,
        label_ids: this.filters.labelIds.length > 0 ? this.filters.labelIds : undefined,
        label_match: this.filters.labelIds.length > 0 ? this.filters.labelMatch : undefined,
        cursor,
        limit: 20,
      }
      const page = trimmedQ
        ? await this.api.searchCases({ ...shared, q: trimmedQ }, controller.signal)
        : await this.api.listCases(shared, controller.signal)

      if (this.disposed || controller.signal.aborted || gen !== this.generation || key !== this.state.queryKey) {
        return
      }
      const seen = new Set(this.state.items.map((item) => item.id))
      const merged = [...this.state.items]
      for (const item of page.items) {
        if (!seen.has(item.id)) {
          seen.add(item.id)
          merged.push(item)
        }
      }
      this.setState({
        ...this.state,
        items: merged,
        nextCursor: page.next_cursor,
        loadingMore: false,
        loadMoreError: null,
      })
    } catch (err) {
      if (this.disposed || controller.signal.aborted || gen !== this.generation || key !== this.state.queryKey) {
        return
      }
      const apiErr = toApiError(err)
      if (apiErr.status === 401 || apiErr.status === 403) {
        this.setState({
          ...this.state,
          status: 'error',
          items: [],
          nextCursor: null,
          error: apiErr,
          unauthorized: true,
          loadingMore: false,
          loadMoreError: null,
        })
        return
      }
      this.setState({ ...this.state, loadingMore: false, loadMoreError: apiErr })
    }
  }
}

export interface UseCaseListResult extends CaseListState {
  filters: CaseListFilters
  hasActiveFilters: boolean
  labels: Label[] | null
  setQuery: (q: string) => void
  setPendingDelete: (value: boolean | undefined) => void
  setLabelIds: (ids: string[]) => void
  setLabelMatch: (mode: CaseLabelMatch) => void
  clearFilters: () => void
  reload: () => Promise<void>
  loadMore: () => Promise<void>
}

export function useCaseList(): UseCaseListResult {
  const [params, setParams] = useSearchParams()
  const filters = useMemo(() => readCaseListFilters(params), [params])
  const labelRevision = useLabelRevision()
  const labelsQuery = useAsync((signal) => labelCatalogue(signal), [labelRevision])

  const controllerRef = useRef<CaseListController | null>(null)
  if (!controllerRef.current) {
    controllerRef.current = new CaseListController(filters)
  }
  const controller = controllerRef.current

  useEffect(() => {
    controller.start()
    return () => {
      controller.dispose()
    }
  }, [controller])

  useEffect(() => {
    controller.setFilters(filters)
  }, [controller, filters])

  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)

  const silentReload = useCallback(() => {
    void controller.reload({ silent: true })
  }, [controller])
  useRevalidateOnFocus(silentReload, !state.unauthorized && state.queryValidationError === null)

  const updateFilters = useCallback(
    (patch: Partial<CaseListFilters>) => {
      const next: CaseListFilters = { ...filters, ...patch }
      setParams(writeCaseListFilters(next))
    },
    [filters, setParams],
  )

  const setQuery = useCallback((q: string) => updateFilters({ q }), [updateFilters])
  const setPendingDelete = useCallback(
    (pendingDelete: boolean | undefined) => updateFilters({ pendingDelete }),
    [updateFilters],
  )
  const setLabelIds = useCallback((labelIds: string[]) => updateFilters({ labelIds }), [updateFilters])
  const setLabelMatch = useCallback(
    (labelMatch: CaseLabelMatch) => updateFilters({ labelMatch }),
    [updateFilters],
  )
  const clearFilters = useCallback(() => setParams(new URLSearchParams()), [setParams])
  const reload = useCallback(() => controller.reload(), [controller])
  const loadMore = useCallback(() => controller.loadMore(), [controller])

  const hasActiveFilters = Boolean(
    filters.q.trim() || filters.pendingDelete !== undefined || filters.labelIds.length > 0,
  )

  return {
    ...state,
    filters,
    hasActiveFilters,
    labels: labelsQuery.data,
    setQuery,
    setPendingDelete,
    setLabelIds,
    setLabelMatch,
    clearFilters,
    reload,
    loadMore,
  }
}
