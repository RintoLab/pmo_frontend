import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router-dom'
import {
  getCase,
  linkCase,
  linkKnowledge,
  listCaseEdits,
  listCaseLinks,
  unlinkCase,
  unlinkKnowledge,
  unvoidCase,
  voidCase,
  type CaseDetail,
  type CaseEditSummary,
  type CaseLinkTargetKind,
  type CasePeerItem,
  type CaseRelationKind,
  type KnowledgeCaseKind,
  type KnowledgePeerItem,
  type PeerItem,
} from '@/api/cases'
import { ApiError } from '@/api/errors'
import {
  getCaseInvalidationVersion,
  invalidateCaseDeleted,
  invalidateCaseLink,
  invalidateCaseMutation,
  invalidateKnowledgeCaseLink,
  subscribeCaseInvalidation,
} from '@/hooks/useCaseInvalidation'
import { useRevalidateOnFocus } from '@/hooks/useRevalidateOnFocus'
import { readCaseReturnTarget } from '@/lib/cases/returnLocation'

export interface PaginatedSlice<T> {
  status: 'idle' | 'loading' | 'ready' | 'error'
  items: T[]
  nextCursor: string | null
  loadingMore: boolean
  error: ApiError | null
  loadMoreError: ApiError | null
}

export type CaseActionFeedback =
  | null
  | { kind: 'voided'; changed: boolean }
  | { kind: 'unvoided'; changed: boolean }
  | { kind: 'linked'; targetKind: CaseLinkTargetKind; changed: boolean }
  | { kind: 'unlinked'; targetKind: CaseLinkTargetKind; changed: boolean }
  | { kind: 'conflict'; action: 'unvoid' | 'link' | 'unlink'; error: ApiError }
  | { kind: 'error'; action: 'void' | 'unvoid' | 'link' | 'unlink'; error: ApiError }
  | { kind: 'unknown'; action: 'void' | 'unvoid' | 'link' | 'unlink'; error: ApiError }

export interface CaseDetailState {
  caseId: string
  status: 'loading' | 'ready' | 'not_found' | 'unauthorized' | 'error'
  detail: CaseDetail | null
  error: ApiError | null
  edits: PaginatedSlice<CaseEditSummary>
  links: {
    fact: PaginatedSlice<KnowledgePeerItem>
    habit: PaginatedSlice<KnowledgePeerItem>
    case: PaginatedSlice<CasePeerItem>
  }
  mutating: boolean
  feedback: CaseActionFeedback
}

function emptySlice<T>(): PaginatedSlice<T> {
  return {
    status: 'idle',
    items: [],
    nextCursor: null,
    loadingMore: false,
    error: null,
    loadMoreError: null,
  }
}

function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err
  return new ApiError({
    status: 0,
    code: 'unknown',
    message: err instanceof Error ? err.message : 'Unknown error',
  })
}

function isUnknownOutcomeError(err: ApiError): boolean {
  return (
    err.status === 0 ||
    err.status === 408 ||
    err.status >= 500 ||
    err.code === 'invalid_response' ||
    err.code === 'invalid_json'
  )
}

function mergeByKey<T>(existing: readonly T[], incoming: readonly T[], keyOf: (item: T) => string | number): T[] {
  const seen = new Set(existing.map(keyOf))
  const out = [...existing]
  for (const item of incoming) {
    const k = keyOf(item)
    if (!seen.has(k)) {
      seen.add(k)
      out.push(item)
    }
  }
  return out
}

export interface CaseDetailApi {
  getCase: typeof getCase
  listCaseEdits: typeof listCaseEdits
  listCaseLinks: typeof listCaseLinks
  voidCase: typeof voidCase
  unvoidCase: typeof unvoidCase
  linkKnowledge: typeof linkKnowledge
  unlinkKnowledge: typeof unlinkKnowledge
  linkCase: typeof linkCase
  unlinkCase: typeof unlinkCase
}

const defaultApi: CaseDetailApi = {
  getCase,
  listCaseEdits,
  listCaseLinks,
  voidCase,
  unvoidCase,
  linkKnowledge,
  unlinkKnowledge,
  linkCase,
  unlinkCase,
}

export class CaseDetailController {
  private state: CaseDetailState
  private listeners = new Set<() => void>()
  private generation = 0
  private abort: AbortController | null = null
  private mutatingLock = false
  private lastVersion: number
  private unsubscribeInvalidation: (() => void) | null = null
  private disposed = false
  private readonly api: CaseDetailApi

  constructor(caseId: string, api: CaseDetailApi = defaultApi) {
    this.api = api
    this.lastVersion = getCaseInvalidationVersion(caseId)
    this.state = {
      caseId,
      status: 'loading',
      detail: null,
      error: null,
      edits: emptySlice(),
      links: {
        fact: emptySlice(),
        habit: emptySlice(),
        case: emptySlice(),
      },
      mutating: false,
      feedback: null,
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getState = (): CaseDetailState => this.state

  private setState(next: CaseDetailState) {
    this.state = next
    this.listeners.forEach((listener) => listener())
  }

  start(): void {
    if (this.unsubscribeInvalidation) return
    // StrictMode replays setup after cleanup on the same controller.
    this.disposed = false
    this.unsubscribeInvalidation = subscribeCaseInvalidation(() => {
      if (this.disposed) return
      const nextVersion = getCaseInvalidationVersion(this.state.caseId)
      if (nextVersion !== this.lastVersion) {
        this.lastVersion = nextVersion
        if (this.state.status === 'not_found' || this.state.status === 'unauthorized') return
        void this.reload({ silent: true })
      }
    })
    void this.reload()
  }

  dispose(): void {
    this.disposed = true
    this.abort?.abort()
    this.unsubscribeInvalidation?.()
    this.unsubscribeInvalidation = null
    this.listeners.clear()
  }

  clearFeedback(): void {
    if (this.state.feedback !== null) {
      this.setState({ ...this.state, feedback: null })
    }
  }

  async reload(options: { silent?: boolean } = {}): Promise<void> {
    if (this.disposed) return
    this.abort?.abort()
    const controller = new AbortController()
    this.abort = controller
    const gen = ++this.generation
    const id = this.state.caseId

    if (!options.silent || !this.state.detail) {
      this.setState({ ...this.state, status: 'loading', error: null })
    }

    try {
      const detail = await this.api.getCase(id, controller.signal)
      if (this.disposed || controller.signal.aborted || gen !== this.generation) return
      this.setState({
        ...this.state,
        status: 'ready',
        detail,
        error: null,
      })
      void this.loadAllLinkGroups(gen, controller.signal)
    } catch (err) {
      if (this.disposed || controller.signal.aborted || gen !== this.generation) return
      const apiErr = toApiError(err)
      if (apiErr.status === 401 || apiErr.status === 403) {
        this.setState({
          ...this.state,
          status: 'unauthorized',
          detail: null,
          error: apiErr,
          edits: emptySlice(),
          links: { fact: emptySlice(), habit: emptySlice(), case: emptySlice() },
        })
        return
      }
      if (apiErr.status === 404) {
        this.setState({
          ...this.state,
          status: 'not_found',
          detail: null,
          error: apiErr,
          edits: emptySlice(),
          links: { fact: emptySlice(), habit: emptySlice(), case: emptySlice() },
        })
        return
      }
      this.setState({ ...this.state, status: 'error', error: apiErr })
    }
  }

  private async loadAllLinkGroups(gen: number, signal: AbortSignal): Promise<void> {
    await Promise.all([
      this.loadLinkGroup('fact', gen, signal),
      this.loadLinkGroup('habit', gen, signal),
      this.loadLinkGroup('case', gen, signal),
    ])
  }

  private async loadLinkGroup(
    targetKind: CaseLinkTargetKind,
    gen: number,
    signal: AbortSignal,
  ): Promise<void> {
    const id = this.state.caseId
    const current = this.state.links[targetKind]
    this.setState({
      ...this.state,
      links: {
        ...this.state.links,
        [targetKind]: { ...current, status: current.items.length ? 'ready' : 'loading', error: null, loadMoreError: null },
      },
    })
    try {
      const page = await this.api.listCaseLinks(id, { target_kind: targetKind, limit: 20 }, signal)
      if (this.disposed || signal.aborted || gen !== this.generation) return
      this.setState({
        ...this.state,
        links: {
          ...this.state.links,
          [targetKind]: {
            status: 'ready',
            items: page.items as never,
            nextCursor: page.next_cursor,
            loadingMore: false,
            error: null,
            loadMoreError: null,
          },
        },
      })
    } catch (err) {
      if (this.disposed || signal.aborted || gen !== this.generation) return
      this.setState({
        ...this.state,
        links: {
          ...this.state.links,
          [targetKind]: { ...this.state.links[targetKind], status: 'error', error: toApiError(err), loadingMore: false },
        },
      })
    }
  }

  async loadMoreLinks(targetKind: CaseLinkTargetKind): Promise<void> {
    const slice = this.state.links[targetKind]
    if (this.disposed || slice.loadingMore || !slice.nextCursor) return
    const gen = this.generation
    const id = this.state.caseId
    const cursor = slice.nextCursor
    this.setState({
      ...this.state,
      links: { ...this.state.links, [targetKind]: { ...slice, loadingMore: true, loadMoreError: null } },
    })
    try {
      const page = await this.api.listCaseLinks(id, { target_kind: targetKind, cursor, limit: 20 })
      if (this.disposed || gen !== this.generation) return
      const merged = mergeByKey(
        this.state.links[targetKind].items as PeerItem[],
        page.items,
        (item) => item.edge_id,
      )
      this.setState({
        ...this.state,
        links: {
          ...this.state.links,
          [targetKind]: {
            status: 'ready',
            items: merged as never,
            nextCursor: page.next_cursor,
            loadingMore: false,
            error: null,
            loadMoreError: null,
          },
        },
      })
    } catch (err) {
      if (this.disposed || gen !== this.generation) return
      this.setState({
        ...this.state,
        links: {
          ...this.state.links,
          [targetKind]: { ...this.state.links[targetKind], loadingMore: false, loadMoreError: toApiError(err) },
        },
      })
    }
  }

  async loadEdits(reset = false): Promise<void> {
    if (this.disposed) return
    if (!reset && (this.state.edits.loadingMore || (this.state.edits.status === 'ready' && !this.state.edits.nextCursor))) {
      return
    }
    const gen = this.generation
    const id = this.state.caseId
    const cursor = reset ? null : this.state.edits.nextCursor
    this.setState({
      ...this.state,
      edits: {
        ...this.state.edits,
        status: reset || this.state.edits.status === 'idle' ? 'loading' : this.state.edits.status,
        loadingMore: !reset && this.state.edits.status === 'ready',
        error: null,
        loadMoreError: null,
      },
    })
    try {
      const page = await this.api.listCaseEdits(id, { cursor, limit: 20 })
      if (this.disposed || gen !== this.generation) return
      const items = reset
        ? page.items
        : mergeByKey(this.state.edits.items, page.items, (e) => e.seq)
      this.setState({
        ...this.state,
        edits: {
          status: 'ready',
          items,
          nextCursor: page.next_cursor,
          loadingMore: false,
          error: null,
          loadMoreError: null,
        },
      })
    } catch (err) {
      if (this.disposed || gen !== this.generation) return
      const apiErr = toApiError(err)
      this.setState({
        ...this.state,
        edits: {
          ...this.state.edits,
          status: reset || this.state.edits.items.length === 0 ? 'error' : 'ready',
          loadingMore: false,
          error: reset || this.state.edits.items.length === 0 ? apiErr : null,
          loadMoreError: reset || this.state.edits.items.length === 0 ? null : apiErr,
        },
      })
    }
  }

  async markPendingDelete(): Promise<void> {
    if (this.disposed || this.mutatingLock || !this.state.detail) return
    this.mutatingLock = true
    const id = this.state.caseId
    this.setState({ ...this.state, mutating: true, feedback: null })
    try {
      const receipt = await this.api.voidCase(id)
      if (this.disposed) return
      this.setState({
        ...this.state,
        mutating: false,
        feedback: { kind: 'voided', changed: receipt.changed },
      })
      if (receipt.changed) {
        invalidateCaseMutation(id)
      }
    } catch (err) {
      await this.handleMutationError('void', toApiError(err))
    } finally {
      this.mutatingLock = false
    }
  }

  /**
   * Unvoid using the exact observed `detail.seq`.
   * On 409 `case_seq_conflict`, reloads to inspect the newer mark and NEVER auto-retries.
   * On 404, marks missing and NEVER treats 404 as unvoided.
   */
  async clearPendingDelete(): Promise<void> {
    if (this.disposed || this.mutatingLock || !this.state.detail) return
    this.mutatingLock = true
    const id = this.state.caseId
    const expectedSeq = this.state.detail.seq
    this.setState({ ...this.state, mutating: true, feedback: null })
    try {
      const receipt = await this.api.unvoidCase(id, expectedSeq)
      if (this.disposed) return
      this.setState({
        ...this.state,
        mutating: false,
        feedback: { kind: 'unvoided', changed: receipt.changed },
      })
      if (receipt.changed) {
        invalidateCaseMutation(id)
      }
    } catch (err) {
      await this.handleMutationError('unvoid', toApiError(err))
    } finally {
      this.mutatingLock = false
    }
  }

  async addKnowledgeLink(kind: KnowledgeCaseKind, targetId: string): Promise<boolean> {
    if (this.disposed || this.mutatingLock || !this.state.detail) return false
    this.mutatingLock = true
    const id = this.state.caseId
    this.setState({ ...this.state, mutating: true, feedback: null })
    try {
      const receipt = await this.api.linkKnowledge(id, kind, targetId)
      if (this.disposed) return true
      this.setState({
        ...this.state,
        mutating: false,
        feedback: { kind: 'linked', targetKind: kind, changed: receipt.changed },
      })
      if (receipt.changed) {
        invalidateKnowledgeCaseLink(id, kind, targetId)
      }
      return true
    } catch (err) {
      await this.handleMutationError('link', toApiError(err))
      return false
    } finally {
      this.mutatingLock = false
    }
  }

  async removeKnowledgeLink(kind: KnowledgeCaseKind, targetId: string): Promise<boolean> {
    if (this.disposed || this.mutatingLock || !this.state.detail) return false
    this.mutatingLock = true
    const id = this.state.caseId
    this.setState({ ...this.state, mutating: true, feedback: null })
    try {
      const receipt = await this.api.unlinkKnowledge(id, kind, targetId)
      if (this.disposed) return true
      this.setState({
        ...this.state,
        mutating: false,
        feedback: { kind: 'unlinked', targetKind: kind, changed: receipt.changed },
      })
      if (receipt.changed) {
        invalidateKnowledgeCaseLink(id, kind, targetId)
      }
      return true
    } catch (err) {
      await this.handleMutationError('unlink', toApiError(err))
      return false
    } finally {
      this.mutatingLock = false
    }
  }

  async addCaseLink(targetId: string, kind: CaseRelationKind): Promise<boolean> {
    if (this.disposed || this.mutatingLock || !this.state.detail) return false
    this.mutatingLock = true
    const id = this.state.caseId
    this.setState({ ...this.state, mutating: true, feedback: null })
    try {
      const receipt = await this.api.linkCase(id, targetId, kind)
      if (this.disposed) return true
      this.setState({
        ...this.state,
        mutating: false,
        feedback: { kind: 'linked', targetKind: 'case', changed: receipt.changed },
      })
      if (receipt.changed) {
        invalidateCaseLink(id, targetId)
      }
      return true
    } catch (err) {
      await this.handleMutationError('link', toApiError(err))
      return false
    } finally {
      this.mutatingLock = false
    }
  }

  async removeCaseLink(
    fromId: string,
    toId: string,
    kind: CaseRelationKind,
  ): Promise<boolean> {
    if (this.disposed || this.mutatingLock || !this.state.detail) return false
    this.mutatingLock = true
    this.setState({ ...this.state, mutating: true, feedback: null })
    try {
      const receipt = await this.api.unlinkCase(fromId, toId, kind)
      if (this.disposed) return true
      this.setState({
        ...this.state,
        mutating: false,
        feedback: { kind: 'unlinked', targetKind: 'case', changed: receipt.changed },
      })
      if (receipt.changed) {
        invalidateCaseLink(fromId, toId)
      }
      return true
    } catch (err) {
      await this.handleMutationError('unlink', toApiError(err))
      return false
    } finally {
      this.mutatingLock = false
    }
  }

  private async handleMutationError(
    action: 'void' | 'unvoid' | 'link' | 'unlink',
    apiErr: ApiError,
  ): Promise<void> {
    if (this.disposed) return
    const id = this.state.caseId
    if (apiErr.status === 401 || apiErr.status === 403) {
      this.abort?.abort()
      this.generation += 1
      this.setState({
        ...this.state,
        status: 'unauthorized',
        detail: null,
        error: apiErr,
        mutating: false,
        feedback: null,
      })
      return
    }
    if (apiErr.status === 404) {
      if (action === 'void' || action === 'unvoid') {
        this.abort?.abort()
        this.generation += 1
        this.setState({
          ...this.state,
          status: 'not_found',
          detail: null,
          error: apiErr,
          mutating: false,
          feedback: null,
        })
        invalidateCaseDeleted(id)
        this.lastVersion = getCaseInvalidationVersion(id)
        return
      }
      this.setState({
        ...this.state,
        mutating: false,
        feedback: { kind: 'error', action, error: apiErr },
      })
      await this.reload({ silent: true })
      return
    }
    if (apiErr.status === 409 && action !== 'void') {
      this.setState({
        ...this.state,
        mutating: false,
        feedback: { kind: 'conflict', action, error: apiErr },
      })
      // Reload fresh detail/links so user can inspect the new state before acting again.
      await this.reload({ silent: true })
      return
    }
    if (isUnknownOutcomeError(apiErr)) {
      this.setState({
        ...this.state,
        mutating: false,
        feedback: { kind: 'unknown', action, error: apiErr },
      })
      await this.reload({ silent: true })
      return
    }
    this.setState({
      ...this.state,
      mutating: false,
      feedback: { kind: 'error', action, error: apiErr },
    })
  }
}

export interface UseCaseDetailResult extends CaseDetailState {
  returnTarget: ReturnType<typeof readCaseReturnTarget>
  reload: () => Promise<void>
  loadEdits: (reset?: boolean) => Promise<void>
  loadMoreLinks: (targetKind: CaseLinkTargetKind) => Promise<void>
  markPendingDelete: () => Promise<void>
  clearPendingDelete: () => Promise<void>
  addKnowledgeLink: (kind: KnowledgeCaseKind, targetId: string) => Promise<boolean>
  removeKnowledgeLink: (kind: KnowledgeCaseKind, targetId: string) => Promise<boolean>
  addCaseLink: (targetId: string, kind: CaseRelationKind) => Promise<boolean>
  removeCaseLink: (fromId: string, toId: string, kind: CaseRelationKind) => Promise<boolean>
  clearFeedback: () => void
}

export function useCaseDetail(
  caseId: string,
  options: { pauseFocusRevalidate?: boolean } = {},
): UseCaseDetailResult {
  const location = useLocation()
  const returnTarget = readCaseReturnTarget(location.state)

  const controllerRef = useRef<CaseDetailController | null>(null)
  if (!controllerRef.current || controllerRef.current.getState().caseId !== caseId) {
    controllerRef.current?.dispose()
    controllerRef.current = new CaseDetailController(caseId)
  }
  const controller = controllerRef.current

  useEffect(() => {
    controller.start()
    return () => {
      controller.dispose()
    }
  }, [controller])

  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)

  const silentReload = useCallback(() => {
    void controller.reload({ silent: true })
  }, [controller])
  useRevalidateOnFocus(
    silentReload,
    !options.pauseFocusRevalidate && !state.mutating && state.status === 'ready',
  )

  return {
    ...state,
    returnTarget,
    reload: useCallback(() => controller.reload(), [controller]),
    loadEdits: useCallback((reset?: boolean) => controller.loadEdits(reset), [controller]),
    loadMoreLinks: useCallback((k: CaseLinkTargetKind) => controller.loadMoreLinks(k), [controller]),
    markPendingDelete: useCallback(() => controller.markPendingDelete(), [controller]),
    clearPendingDelete: useCallback(() => controller.clearPendingDelete(), [controller]),
    addKnowledgeLink: useCallback(
      (k: KnowledgeCaseKind, targetId: string) => controller.addKnowledgeLink(k, targetId),
      [controller],
    ),
    removeKnowledgeLink: useCallback(
      (k: KnowledgeCaseKind, targetId: string) => controller.removeKnowledgeLink(k, targetId),
      [controller],
    ),
    addCaseLink: useCallback(
      (targetId: string, k: CaseRelationKind) => controller.addCaseLink(targetId, k),
      [controller],
    ),
    removeCaseLink: useCallback(
      (fromId: string, toId: string, k: CaseRelationKind) => controller.removeCaseLink(fromId, toId, k),
      [controller],
    ),
    clearFeedback: useCallback(() => controller.clearFeedback(), [controller]),
  }
}
