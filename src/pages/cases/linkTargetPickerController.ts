import {
  listCases,
  searchCases,
  type CaseLinkTargetKind,
  type CasePeerItem,
  type CaseRelationKind,
  type CaseSummary,
} from '@/api/cases'
import { ApiError } from '@/api/errors'
import { listKnowledge, type FactDetail, type Habit } from '@/api/knowledge'
import { validateSearchQuery } from '@/lib/cases/validation'
import { habitDisplaySummary } from '@/pages/knowledge/habitDisplayName'

export type PickerDisabledReason =
  | 'self_link'
  | 'already_linked'
  | 'reverse_edge_exists'
  | 'different_kind_exists'

export interface PickerOption {
  id: string
  shortId: string
  targetKind: CaseLinkTargetKind
  title: string
  subtitle: string | null
  badges: string[]
  alreadyLinked: boolean
  disabledReason: PickerDisabledReason | null
}

export interface LinkTargetPickerState {
  targetKind: CaseLinkTargetKind
  query: string
  queryError: string | null
  status: 'idle' | 'loading' | 'ready' | 'error'
  options: PickerOption[]
  nextCursor: string | null
  loadingMore: boolean
  loadMoreError: ApiError | null
  error: ApiError | null
}

export interface LinkTargetPickerContext {
  /** Source case ID when picking links from a Case detail page; null when picking from a Knowledge page. */
  sourceCaseId?: string | null
  /** Desired relation kind when picking a target Case. */
  relationKind?: CaseRelationKind
  /** Already-linked knowledge/case target IDs (for fact/habit or Knowledge->Case). */
  existingTargetIds?: ReadonlySet<string>
  /** Existing Case <-> Case edges on the source Case (both outbound and inbound). */
  existingCasePeers?: readonly CasePeerItem[]
}

export interface LinkTargetPickerApi {
  listKnowledge: typeof listKnowledge
  listCases: typeof listCases
  searchCases: typeof searchCases
}

const defaultApi: LinkTargetPickerApi = {
  listKnowledge,
  listCases,
  searchCases,
}

function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err
  return new ApiError({
    status: 0,
    code: 'unknown',
    message: err instanceof Error ? err.message : 'Unknown error',
  })
}

function projectFactOption(
  fact: FactDetail,
  existingTargetIds: ReadonlySet<string>,
): PickerOption {
  const linked = existingTargetIds.has(fact.id)
  const badges: string[] = []
  if (fact.current_revision_id !== null) badges.push('confirmed')
  else if (fact.pending.length > 0) badges.push('pending')
  else badges.push('unconfirmed')
  return {
    id: fact.id,
    shortId: fact.id.slice(0, 8),
    targetKind: 'fact',
    title: fact.subject,
    subtitle: fact.applies_to,
    badges,
    alreadyLinked: linked,
    disabledReason: linked ? 'already_linked' : null,
  }
}

function projectHabitOption(
  habit: Habit,
  existingTargetIds: ReadonlySet<string>,
): PickerOption {
  const linked = existingTargetIds.has(habit.id)
  const summary = habitDisplaySummary(habit).text
  const badges: string[] = [habit.confirmed_at ? 'confirmed' : 'pending']
  return {
    id: habit.id,
    shortId: habit.id.slice(0, 8),
    targetKind: 'habit',
    title: summary,
    subtitle: habit.reference,
    badges,
    alreadyLinked: linked,
    disabledReason: linked ? 'already_linked' : null,
  }
}

export function projectCaseOption(
  item: CaseSummary,
  ctx: LinkTargetPickerContext,
): PickerOption {
  const badges: string[] = []
  if (item.pending_delete) badges.push('pending_delete')

  if (ctx.sourceCaseId && item.id.toLowerCase() === ctx.sourceCaseId.toLowerCase()) {
    return {
      id: item.id,
      shortId: item.id.slice(0, 8),
      targetKind: 'case',
      title: item.title,
      subtitle: item.decision,
      badges,
      alreadyLinked: false,
      disabledReason: 'self_link',
    }
  }

  let alreadyLinked = Boolean(ctx.existingTargetIds?.has(item.id))
  let disabledReason: PickerDisabledReason | null = alreadyLinked ? 'already_linked' : null

  if (!disabledReason && ctx.existingCasePeers) {
    const existing = ctx.existingCasePeers.find((edge) => edge.target_id === item.id)
    if (existing) {
      if (existing.direction === 'inbound') {
        alreadyLinked = true
        disabledReason = 'reverse_edge_exists'
      } else if (ctx.relationKind && existing.kind !== ctx.relationKind) {
        alreadyLinked = true
        disabledReason = 'different_kind_exists'
      } else {
        alreadyLinked = true
        disabledReason = 'already_linked'
      }
    }
  }

  return {
    id: item.id,
    shortId: item.id.slice(0, 8),
    targetKind: 'case',
    title: item.title,
    subtitle: item.decision,
    badges,
    alreadyLinked,
    disabledReason,
  }
}

function filterKnowledgeOptions(options: readonly PickerOption[], query: string): PickerOption[] {
  const term = query.trim().toLowerCase()
  if (!term) return [...options]
  return options.filter((opt) =>
    opt.title.toLowerCase().includes(term) ||
    (opt.subtitle?.toLowerCase().includes(term) ?? false) ||
    opt.id.toLowerCase().includes(term),
  )
}

export class LinkTargetPickerController {
  private state: LinkTargetPickerState
  private context: LinkTargetPickerContext
  private rawKnowledgeOptions: PickerOption[] | null = null
  private rawCases: CaseSummary[] = []
  private listeners = new Set<() => void>()
  private generation = 0
  private abort: AbortController | null = null
  private disposed = false
  private readonly api: LinkTargetPickerApi

  constructor(
    targetKind: CaseLinkTargetKind,
    context: LinkTargetPickerContext = {},
    api: LinkTargetPickerApi = defaultApi,
  ) {
    this.api = api
    this.context = context
    this.state = {
      targetKind,
      query: '',
      queryError: null,
      status: 'idle',
      options: [],
      nextCursor: null,
      loadingMore: false,
      loadMoreError: null,
      error: null,
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.disposed = false
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getState = (): LinkTargetPickerState => this.state

  private setState(next: LinkTargetPickerState) {
    this.state = next
    this.listeners.forEach((listener) => listener())
  }

  dispose(): void {
    this.disposed = true
    this.abort?.abort()
    // A replayed mount must restart the aborted request.
    this.state = { ...this.state, status: 'idle', loadingMore: false }
    this.listeners.clear()
  }

  updateContext(context: LinkTargetPickerContext): void {
    this.context = context
    if (this.state.targetKind === 'case' && this.rawCases.length > 0) {
      this.setState({
        ...this.state,
        options: this.rawCases.map((item) => projectCaseOption(item, this.context)),
      })
    } else if (this.state.targetKind !== 'case' && this.rawKnowledgeOptions) {
      const existing = this.context.existingTargetIds ?? new Set<string>()
      const reprojected = this.rawKnowledgeOptions.map((opt) => {
        const linked = existing.has(opt.id)
        return {
          ...opt,
          alreadyLinked: linked,
          disabledReason: linked ? ('already_linked' as const) : null,
        }
      })
      this.rawKnowledgeOptions = reprojected
      this.setState({
        ...this.state,
        options: filterKnowledgeOptions(reprojected, this.state.query),
      })
    }
  }

  setTargetKind(targetKind: CaseLinkTargetKind): void {
    if (targetKind === this.state.targetKind) return
    this.abort?.abort()
    this.generation += 1
    this.rawKnowledgeOptions = null
    this.rawCases = []
    this.setState({
      targetKind,
      query: '',
      queryError: null,
      status: 'idle',
      options: [],
      nextCursor: null,
      loadingMore: false,
      loadMoreError: null,
      error: null,
    })
    void this.load()
  }

  setQuery(query: string): void {
    const queryError = this.state.targetKind === 'case' ? validateSearchQuery(query) : null
    if (this.state.targetKind !== 'case' && this.rawKnowledgeOptions) {
      this.setState({
        ...this.state,
        query,
        queryError: null,
        options: filterKnowledgeOptions(this.rawKnowledgeOptions, query),
      })
      return
    }
    this.setState({ ...this.state, query, queryError })
    if (!queryError) {
      void this.load()
    }
  }

  async load(): Promise<void> {
    if (this.disposed) return
    const { targetKind, query } = this.state
    if (targetKind === 'case') {
      const queryError = validateSearchQuery(query)
      if (queryError) {
        this.setState({ ...this.state, queryError })
        return
      }
    }

    this.abort?.abort()
    const controller = new AbortController()
    this.abort = controller
    const gen = ++this.generation

    this.setState({
      ...this.state,
      status: 'loading',
      error: null,
      loadingMore: false,
      loadMoreError: null,
    })

    try {
      if (targetKind === 'case') {
        const trimmed = query.trim()
        const page = trimmed
          ? await this.api.searchCases({ q: trimmed, limit: 20 }, controller.signal)
          : await this.api.listCases({ limit: 20 }, controller.signal)
        if (this.disposed || controller.signal.aborted || gen !== this.generation) return
        this.rawCases = page.items
        this.setState({
          ...this.state,
          status: 'ready',
          options: page.items.map((item) => projectCaseOption(item, this.context)),
          nextCursor: page.next_cursor,
          error: null,
        })
        return
      }

      const existing = this.context.existingTargetIds ?? new Set<string>()
      const options = targetKind === 'fact'
        ? (await this.api.listKnowledge('fact', { archived: false }, controller.signal)).records
            .map((fact) => projectFactOption(fact, existing))
        : (await this.api.listKnowledge('habit', { archived: false }, controller.signal)).records
            .map((habit) => projectHabitOption(habit, existing))

      if (this.disposed || controller.signal.aborted || gen !== this.generation) return
      this.rawKnowledgeOptions = options
      this.setState({
        ...this.state,
        status: 'ready',
        options: filterKnowledgeOptions(options, this.state.query),
        nextCursor: null,
        error: null,
      })
    } catch (err) {
      if (this.disposed || controller.signal.aborted || gen !== this.generation) return
      this.setState({
        ...this.state,
        status: 'error',
        error: toApiError(err),
      })
    }
  }

  async loadMore(): Promise<void> {
    if (
      this.disposed ||
      this.state.targetKind !== 'case' ||
      this.state.loadingMore ||
      this.state.status !== 'ready' ||
      !this.state.nextCursor
    ) {
      return
    }
    const gen = this.generation
    const cursor = this.state.nextCursor
    const trimmed = this.state.query.trim()
    const controller = new AbortController()
    this.abort = controller

    this.setState({ ...this.state, loadingMore: true, loadMoreError: null })

    try {
      const page = trimmed
        ? await this.api.searchCases({ q: trimmed, cursor, limit: 20 }, controller.signal)
        : await this.api.listCases({ cursor, limit: 20 }, controller.signal)
      if (this.disposed || controller.signal.aborted || gen !== this.generation) return
      const seen = new Set(this.rawCases.map((item) => item.id))
      const merged = [...this.rawCases]
      for (const item of page.items) {
        if (!seen.has(item.id)) {
          seen.add(item.id)
          merged.push(item)
        }
      }
      this.rawCases = merged
      this.setState({
        ...this.state,
        options: merged.map((item) => projectCaseOption(item, this.context)),
        nextCursor: page.next_cursor,
        loadingMore: false,
        loadMoreError: null,
      })
    } catch (err) {
      if (this.disposed || controller.signal.aborted || gen !== this.generation) return
      this.setState({
        ...this.state,
        loadingMore: false,
        loadMoreError: toApiError(err),
      })
    }
  }
}
