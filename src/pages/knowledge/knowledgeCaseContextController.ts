import {
  linkKnowledge,
  listKnowledgeCaseContext,
  unlinkKnowledge,
  type CaseSummary,
  type KnowledgeCaseKind,
} from '@/api/cases'
import { ApiError } from '@/api/errors'
import {
  getKnowledgeCaseContextInvalidationVersion,
  invalidateKnowledgeCaseLink,
  knowledgeContextKey,
  subscribeCaseInvalidation,
} from '@/hooks/useCaseInvalidation'

export type CaseContextStatus = 'loading' | 'ready' | 'empty' | 'error'
export type CaseContextMutationKind = 'link' | 'unlink'

export interface KnowledgeCaseContextState {
  kind: KnowledgeCaseKind
  knowledgeId: string
  targetKey: string
  status: CaseContextStatus
  items: CaseSummary[]
  nextCursor: string | null
  error: ApiError | null
  unauthorized: boolean
  loadingMore: boolean
  loadMoreError: ApiError | null
  mutating: boolean
  mutationError: ApiError | null
  lastMutation: { kind: CaseContextMutationKind; caseId: string } | null
  canLink: boolean
  canUnlink: boolean
}

function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err
  return new ApiError({
    status: 0,
    code: 'unknown',
    message: err instanceof Error ? err.message : 'Unknown error',
  })
}

function isAuthError(err: ApiError): boolean {
  return err.status === 401 || err.status === 403
}

function mergeUniqueCases(existing: readonly CaseSummary[], incoming: readonly CaseSummary[]): CaseSummary[] {
  const seen = new Set(existing.map((item) => item.id))
  const out = [...existing]
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id)
      out.push(item)
    }
  }
  return out
}

export interface KnowledgeCaseContextApi {
  list: typeof listKnowledgeCaseContext
  link: typeof linkKnowledge
  unlink: typeof unlinkKnowledge
}

const defaultApi: KnowledgeCaseContextApi = {
  list: listKnowledgeCaseContext,
  link: linkKnowledge,
  unlink: unlinkKnowledge,
}

/**
 * Object-level async controller for Knowledge -> Case context (first page limit=5).
 * Guards against rapid Fact <-> Habit switching, late responses, auth leakage,
 * and archived-knowledge link attempts while isolating failures from the main reader.
 */
export class KnowledgeCaseContextController {
  private state: KnowledgeCaseContextState
  private listeners = new Set<() => void>()
  private generation = 0
  private listAbort: AbortController | null = null
  private loadMoreAbort: AbortController | null = null
  private mutatingLock = false
  private lastInvalidationVersion: number
  private unsubscribeInvalidation: (() => void) | null = null
  private disposed = false
  private readonly api: KnowledgeCaseContextApi

  constructor(
    kind: KnowledgeCaseKind,
    knowledgeId: string,
    options: { archived?: boolean; api?: KnowledgeCaseContextApi } = {},
  ) {
    this.api = options.api ?? defaultApi
    const archived = Boolean(options.archived)
    this.lastInvalidationVersion = getKnowledgeCaseContextInvalidationVersion(kind, knowledgeId)
    this.state = {
      kind,
      knowledgeId,
      targetKey: knowledgeContextKey(kind, knowledgeId),
      status: 'loading',
      items: [],
      nextCursor: null,
      error: null,
      unauthorized: false,
      loadingMore: false,
      loadMoreError: null,
      mutating: false,
      mutationError: null,
      lastMutation: null,
      canLink: !archived,
      canUnlink: true,
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getState = (): KnowledgeCaseContextState => this.state

  private setState(next: KnowledgeCaseContextState) {
    this.state = next
    this.listeners.forEach((listener) => listener())
  }

  start(): void {
    if (this.unsubscribeInvalidation) return
    // StrictMode replays setup after cleanup on the same controller.
    this.disposed = false
    this.unsubscribeInvalidation = subscribeCaseInvalidation(() => {
      if (this.disposed) return
      const nextVersion = getKnowledgeCaseContextInvalidationVersion(
        this.state.kind,
        this.state.knowledgeId,
      )
      if (nextVersion !== this.lastInvalidationVersion) {
        this.lastInvalidationVersion = nextVersion
        void this.reload({ silent: true })
      }
    })
    void this.reload()
  }

  dispose(): void {
    this.disposed = true
    this.listAbort?.abort()
    this.loadMoreAbort?.abort()
    this.unsubscribeInvalidation?.()
    this.unsubscribeInvalidation = null
    this.listeners.clear()
  }

  setArchived(archived: boolean): void {
    const canLink = !archived
    if (this.state.canLink === canLink) return
    this.setState({ ...this.state, canLink })
  }

  /** Clear cached summaries immediately if parent knowledge load reports 401/403. */
  clearForAuthDenial(): void {
    this.listAbort?.abort()
    this.loadMoreAbort?.abort()
    this.generation += 1
    this.setState({
      ...this.state,
      status: 'error',
      items: [],
      nextCursor: null,
      loadingMore: false,
      loadMoreError: null,
      unauthorized: true,
    })
  }

  /** Switch to a different knowledge target, clearing old summaries immediately. */
  setTarget(kind: KnowledgeCaseKind, knowledgeId: string, archived = false): void {
    const nextKey = knowledgeContextKey(kind, knowledgeId)
    if (nextKey === this.state.targetKey) {
      this.setArchived(archived)
      return
    }
    this.listAbort?.abort()
    this.loadMoreAbort?.abort()
    this.generation += 1
    this.lastInvalidationVersion = getKnowledgeCaseContextInvalidationVersion(kind, knowledgeId)
    this.setState({
      kind,
      knowledgeId,
      targetKey: nextKey,
      status: 'loading',
      items: [],
      nextCursor: null,
      error: null,
      unauthorized: false,
      loadingMore: false,
      loadMoreError: null,
      mutating: false,
      mutationError: null,
      lastMutation: null,
      canLink: !archived,
      canUnlink: true,
    })
    void this.reload()
  }

  async reload(options: { silent?: boolean } = {}): Promise<void> {
    if (this.disposed) return
    this.listAbort?.abort()
    this.loadMoreAbort?.abort()
    const controller = new AbortController()
    this.listAbort = controller
    const gen = ++this.generation
    const { kind, knowledgeId, targetKey } = this.state

    if (!options.silent || this.state.items.length === 0) {
      this.setState({
        ...this.state,
        status: 'loading',
        error: null,
        loadingMore: false,
        loadMoreError: null,
      })
    } else {
      this.setState({ ...this.state, loadingMore: false, loadMoreError: null })
    }

    try {
      const page = await this.api.list(kind, knowledgeId, { limit: 5 }, controller.signal)
      if (this.disposed || controller.signal.aborted || gen !== this.generation || targetKey !== this.state.targetKey) {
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
      if (this.disposed || controller.signal.aborted || gen !== this.generation || targetKey !== this.state.targetKey) {
        return
      }
      const apiErr = toApiError(err)
      if (isAuthError(apiErr)) {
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
      this.setState({
        ...this.state,
        status: 'error',
        error: apiErr,
        unauthorized: false,
        loadingMore: false,
      })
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
    const { kind, knowledgeId, targetKey, nextCursor } = this.state

    this.setState({ ...this.state, loadingMore: true, loadMoreError: null })

    try {
      const page = await this.api.list(
        kind,
        knowledgeId,
        { cursor: nextCursor, limit: 5 },
        controller.signal,
      )
      if (this.disposed || controller.signal.aborted || gen !== this.generation || targetKey !== this.state.targetKey) {
        return
      }
      this.setState({
        ...this.state,
        status: 'ready',
        items: mergeUniqueCases(this.state.items, page.items),
        nextCursor: page.next_cursor,
        loadingMore: false,
        loadMoreError: null,
      })
    } catch (err) {
      if (this.disposed || controller.signal.aborted || gen !== this.generation || targetKey !== this.state.targetKey) {
        return
      }
      const apiErr = toApiError(err)
      if (isAuthError(apiErr)) {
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
      this.setState({
        ...this.state,
        loadingMore: false,
        loadMoreError: apiErr,
      })
    }
  }

  async linkCase(caseId: string): Promise<boolean> {
    if (this.disposed || this.mutatingLock || !this.state.canLink) return false
    this.mutatingLock = true
    const { kind, knowledgeId, targetKey } = this.state
    this.setState({ ...this.state, mutating: true, mutationError: null })
    try {
      await this.api.link(caseId, kind, knowledgeId)
      if (this.disposed || targetKey !== this.state.targetKey) return true
      this.setState({
        ...this.state,
        mutating: false,
        mutationError: null,
        lastMutation: { kind: 'link', caseId },
      })
      invalidateKnowledgeCaseLink(caseId, kind, knowledgeId)
      return true
    } catch (err) {
      if (!this.disposed && targetKey === this.state.targetKey) {
        const apiErr = toApiError(err)
        if (isAuthError(apiErr)) {
          this.setState({
            ...this.state,
            status: 'error',
            items: [],
            nextCursor: null,
            error: apiErr,
            unauthorized: true,
            mutating: false,
            mutationError: apiErr,
          })
        } else {
          this.setState({ ...this.state, mutating: false, mutationError: apiErr })
        }
      }
      return false
    } finally {
      this.mutatingLock = false
    }
  }

  async unlinkCase(caseId: string): Promise<boolean> {
    if (this.disposed || this.mutatingLock) return false
    this.mutatingLock = true
    const { kind, knowledgeId, targetKey } = this.state
    this.setState({ ...this.state, mutating: true, mutationError: null })
    try {
      await this.api.unlink(caseId, kind, knowledgeId)
      if (this.disposed || targetKey !== this.state.targetKey) return true
      this.setState({
        ...this.state,
        mutating: false,
        mutationError: null,
        lastMutation: { kind: 'unlink', caseId },
      })
      invalidateKnowledgeCaseLink(caseId, kind, knowledgeId)
      return true
    } catch (err) {
      if (!this.disposed && targetKey === this.state.targetKey) {
        const apiErr = toApiError(err)
        if (isAuthError(apiErr)) {
          this.setState({
            ...this.state,
            status: 'error',
            items: [],
            nextCursor: null,
            error: apiErr,
            unauthorized: true,
            mutating: false,
            mutationError: apiErr,
          })
        } else {
          this.setState({ ...this.state, mutating: false, mutationError: apiErr })
        }
      }
      return false
    } finally {
      this.mutatingLock = false
    }
  }
}
