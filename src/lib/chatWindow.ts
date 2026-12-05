import { createChatSession, getImageSubmission, getChatSession, listChatMessages, listChatSessions, sendChatMessage } from '@/api/chat'
import { subscribeChat, type ChatSubscription } from '@/api/chatChannel'
import { ApiError } from '@/api/errors'
import { PendingChatImages } from '@/lib/pendingChatImages'
import { appendPageRefs } from '@/lib/chatReferences'
import { applyChatEvent, emptyChatThread, mergeChatPage, sameChatCursor, type ChatThread } from '@/lib/chatThread'
import type { ChatAgent, ChatChannelEvent, ChatRealtime, ChatSession, ChatSubmission, ChatSendResult } from '@/types/chat'
import type { MessageRefInput } from '@/types/conversations'

type WindowSendResult = ChatSendResult | { status: 'delivery_unknown'; submission_id: string }

export type ChatProblem = { code: string; message?: string }

type Draft = {
  kind: 'draft'
  agentId: string | null
  problem: ChatProblem | null
  /** A create may have succeeded; these are options, never auto-selected. */
  uncertainCreate: { candidates: readonly ChatSession[] | null; readProblem?: ChatProblem } | null
}

type ThreadView = {
  kind: 'session'
  session: ChatSession
  thread: ChatThread
  access: 'active' | 'archived' | 'missing'
  realtime: ChatRealtime | 'connecting'
  loadingHistory: boolean
  loadingOlder: boolean
  historyProblem: ChatProblem | null
  metadataProblem: ChatProblem | null
  realtimeProblem: ChatProblem | null
  olderProblem: ChatProblem | null
  pendingImages: readonly string[]
  imageProblem: ChatProblem | null
  sendFailure: { problem: ChatProblem; uncertain: boolean; reconciled: boolean } | null
}

export type ChatWindowState = {
  view: { kind: 'list' } | Draft | ThreadView
  sending: boolean
  /** Reload the server list when this counter changes (creation/deletion). */
  listRevision: number
}

type Attempt = {
  payload: ChatSubmission
  uncertain: boolean
  needsHistory: boolean
  problem: ChatProblem | null
}

function submissionId(): string {
  const crypto = globalThis.crypto
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // getRandomValues is available even when the intranet is served over HTTP.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

const defaults = {
  createSession: createChatSession,
  getSession: getChatSession,
  listSessions: listChatSessions,
  listMessages: listChatMessages,
  sendMessage: sendChatMessage,
  getImageSubmission,
  subscribe: subscribeChat,
  submissionId,
}

type Dependencies = typeof defaults

export function chatProblem(error: unknown): ChatProblem {
  if (error instanceof ApiError) return { code: error.code, message: error.message }
  if (error instanceof ChatActionError) return { code: error.code }
  return { code: 'chat_unexpected_response' }
}

function couldHaveCommitted(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true
  if (['chat_not_configured', 'chat_unauthorized', 'chat_image_snapshot_unavailable'].includes(error.code)) return false
  return error.status === 0 || error.status >= 500 || error.status === 408 || error.status === 429 ||
    error.code === 'chat_conflict' || error.code === 'invalid_response'
}

function isMissing(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404 && error.code === 'chat_session_not_found'
}

class ChatActionError extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}

/** One PMO window; nothing here persists Multica history or the upstream credential. */
export class ChatWindowController {
  private state: ChatWindowState = { view: { kind: 'list' }, sending: false, listRevision: 0 }
  private listeners = new Set<() => void>()
  private attempts = new Map<string, Attempt>()
  private pendingImages = new PendingChatImages()
  private generation = 0
  private reading: AbortController | null = null
  private latestRead = 0
  private latestMetadataRead = 0
  private channel: ChatSubscription | null = null
  private readonly deps: Dependencies

  constructor(dependencies: Partial<Dependencies> = {}) {
    this.deps = { ...defaults, ...dependencies }
  }

  getState = (): ChatWindowState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private update(patch: Partial<ChatWindowState>): void {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }

  private patchSession(patch: Partial<ThreadView>): void {
    if (this.state.view.kind === 'session') this.update({ view: { ...this.state.view, ...patch } })
  }

  private detach(): void {
    this.generation++
    this.reading?.abort()
    this.reading = null
    this.channel?.leave()
    this.channel = null
  }

  showList(): boolean {
    if (this.state.sending) return false
    this.close()
    return true
  }

  /** Forced cleanup on unmount. No new write is started by a stale response. */
  close(): void {
    this.detach()
    this.update({ view: { kind: 'list' }, sending: false })
  }

  startDraft(agent?: ChatAgent): boolean {
    if (this.state.sending) return false
    this.detach()
    this.update({ view: { kind: 'draft', agentId: agent && !agent.archived_at ? agent.id : null,
      problem: null, uncertainCreate: null } })
    return true
  }

  selectAgent(agent: ChatAgent): boolean {
    const { view, sending } = this.state
    if (view.kind !== 'draft' || view.uncertainCreate || sending || agent.archived_at) return false
    this.update({ view: { ...view, agentId: agent.id, problem: null } })
    return true
  }

  openSession(session: ChatSession): boolean {
    if (this.state.sending) return false
    this.activate(session)
    void this.refresh()
    return true
  }

  private failure(id: string): ThreadView['sendFailure'] {
    const attempt = this.attempts.get(id)
    return attempt?.problem ? {
      problem: attempt.problem, uncertain: attempt.uncertain, reconciled: !attempt.needsHistory,
    } : null
  }

  private activate(session: ChatSession): number {
    this.detach()
    const generation = this.generation
    this.reading = new AbortController()
    this.update({ view: {
      kind: 'session', session, thread: emptyChatThread(), access: session.status, realtime: 'connecting',
      loadingHistory: true, loadingOlder: false, historyProblem: null, metadataProblem: null,
      realtimeProblem: null, olderProblem: null, sendFailure: this.failure(session.id),
      pendingImages: this.pendingImages.list(session.id), imageProblem: null,
    } })
    this.join(generation)
    return generation
  }

  private join(generation: number): void {
    const view = this.sessionView(generation)
    if (!view || view.access === 'missing' || this.channel) return
    try {
      const channel = this.deps.subscribe(view.session.id, (event) => this.receive(generation, event))
      if (generation !== this.generation || this.sessionView(generation)?.access === 'missing') channel.leave()
      else this.channel = channel
    } catch {
      // REST reads and writes do not require a live WebSocket transport.
      this.patchSession({ realtime: 'disconnected', realtimeProblem: { code: 'chat_unavailable' } })
    }
  }

  private sessionView(generation: number): ThreadView | undefined {
    const { view } = this.state
    return generation === this.generation && view.kind === 'session' ? view : undefined
  }

  private markMissing(): void {
    const { view } = this.state
    if (view.kind !== 'session' || view.access === 'missing') return
    this.channel?.leave()
    this.channel = null
    this.reading?.abort()
    this.attempts.delete(view.session.id)
    this.update({ listRevision: this.state.listRevision + 1, view: {
      ...view, access: 'missing', realtime: 'disconnected', loadingHistory: false, loadingOlder: false,
      realtimeProblem: null, sendFailure: null,
    } })
  }

  private receive(generation: number, event: ChatChannelEvent): void {
    const view = this.sessionView(generation)
    if (!view || view.access === 'missing') return
    switch (event.type) {
      case 'deleted':
        this.markMissing()
        break
      case 'realtime':
        this.patchSession({ realtime: event.status })
        break
      case 'sync_error':
        this.patchSession({ realtimeProblem: { code: event.code } })
        break
      case 'snapshot':
        // The newest snapshot is already a successful latest read. Don't let a slow
        // earlier REST response replace its cursor/error state.
        this.latestRead++
        this.patchSession({ thread: applyChatEvent(view.thread, event),
          realtimeProblem: null, historyProblem: null, loadingHistory: false })
        break
      default:
        this.patchSession({ thread: applyChatEvent(view.thread, event) })
    }
  }

  /** Refresh metadata/history and ask the joined channel for its pending transcript. */
  async refresh(): Promise<void> {
    const { view } = this.state
    if (view.kind === 'draft' && view.uncertainCreate) {
      await this.reconcileCreate(this.generation)
    } else if (view.kind === 'session' && view.access !== 'missing') {
      const generation = this.generation
      this.join(generation)
      this.channel?.sync()
      await Promise.all([this.refreshMetadata(generation), this.refreshImageHistory(generation)])
    }
  }

  /** Read the original submission only. A 404 can race its initial write. */
  private async readImageStatus(session: string, id: string, generation: number) {
    try {
      const status = await this.deps.getImageSubmission(session, id, this.reading?.signal)
      if (!this.sessionView(generation) || !this.pendingImages.list(session).includes(id)) return
      if (status.status === 'rejected' || (status.status === 'saved' && status.attachment_status === 'ready')) {
        this.pendingImages.set(session, id, false)
      }
      this.patchSession({ pendingImages: this.pendingImages.list(session),
        ...(status.status === 'rejected' ? { imageProblem: { code: status.error } } : {}) })
      return status
    } catch (error) {
      if (this.sessionView(generation) && this.pendingImages.list(session).includes(id) &&
        !(error instanceof ApiError && error.code === 'chat_submission_not_found')) {
        this.patchSession({ imageProblem: chatProblem(error) })
      }
    }
  }

  private async refreshImageHistory(generation: number): Promise<void> {
    const view = this.sessionView(generation)
    if (!view) return
    const session = view.session.id
    const pending = this.pendingImages.list(session)
    if (pending.length) this.patchSession({ imageProblem: null })
    await Promise.all(pending.map(id => this.readImageStatus(session, id, generation)))
    // Fetch canonical rows, merged by message ID, not by matching body text.
    await this.readLatest(generation)
  }

  private async refreshMetadata(generation: number): Promise<void> {
    const view = this.sessionView(generation)
    if (!view) return
    const sequence = ++this.latestMetadataRead
    try {
      const session = await this.deps.getSession(view.session.id, this.reading?.signal)
      const current = this.sessionView(generation)
      if (current && current.access !== 'missing' && sequence === this.latestMetadataRead) {
        this.patchSession({ session, access: session.status, metadataProblem: null })
      }
    } catch (error) {
      const current = this.sessionView(generation)
      if (!current || current.access === 'missing' || sequence !== this.latestMetadataRead) return
      if (isMissing(error)) this.markMissing()
      else this.patchSession({ metadataProblem: chatProblem(error) })
    }
  }

  private noteReconciliation(id: string, expected: Attempt): void {
    if (this.attempts.get(id) !== expected || !expected.needsHistory) return
    expected.needsHistory = false
    const { view } = this.state
    if (view.kind === 'session' && view.session.id === id && view.access !== 'missing') {
      this.patchSession({ sendFailure: this.failure(id) })
    }
  }

  private async readLatest(generation: number): Promise<void> {
    const view = this.sessionView(generation)
    if (!view || view.access === 'missing') return
    const id = view.session.id
    const currentAttempt = this.attempts.get(id)
    const attemptToReconcile = currentAttempt?.needsHistory ? currentAttempt : null
    const sequence = ++this.latestRead
    this.patchSession({ loadingHistory: true })
    try {
      const page = await this.deps.listMessages(id, undefined, this.reading?.signal)
      const current = this.sessionView(generation)
      if (!current || current.access === 'missing') return
      if (sequence === this.latestRead) {
        this.patchSession({ thread: mergeChatPage(current.thread, page), historyProblem: null, loadingHistory: false })
      }
      if (attemptToReconcile) this.noteReconciliation(id, attemptToReconcile)
    } catch (error) {
      const current = this.sessionView(generation)
      if (!current || current.access === 'missing') return
      if (isMissing(error)) this.markMissing()
      else if (sequence === this.latestRead) {
        this.patchSession({ historyProblem: chatProblem(error), loadingHistory: false })
      }
    }
  }

  async loadOlder(): Promise<void> {
    const { view } = this.state
    if (view.kind !== 'session' || view.access === 'missing' || view.loadingOlder || !view.thread.olderCursor) return
    const cursor = view.thread.olderCursor
    const generation = this.generation
    this.patchSession({ loadingOlder: true, olderProblem: null })
    try {
      const page = await this.deps.listMessages(view.session.id, cursor, this.reading?.signal)
      const current = this.sessionView(generation)
      if (!current || current.access === 'missing') return
      if (sameChatCursor(current.thread.olderCursor, cursor) && sameChatCursor(page.next_cursor, cursor)) {
        this.patchSession({ olderProblem: { code: 'chat_unexpected_response' } })
      } else {
        this.patchSession({ thread: mergeChatPage(current.thread, page, cursor) })
      }
    } catch (error) {
      const current = this.sessionView(generation)
      if (!current || current.access === 'missing') return
      if (isMissing(error)) this.markMissing()
      else this.patchSession({ olderProblem: chatProblem(error) })
    } finally {
      const current = this.sessionView(generation)
      if (current && current.access !== 'missing') {
        this.patchSession({ loadingOlder: false })
      }
    }
  }

  private async reconcileCreate(generation: number): Promise<void> {
    const draft = this.state.view
    if (generation !== this.generation || draft.kind !== 'draft' || !draft.uncertainCreate) return
    try {
      const sessions = await this.deps.listSessions()
      if (generation !== this.generation || this.state.view.kind !== 'draft') return
      this.update({ listRevision: this.state.listRevision + 1, view: { ...draft,
        uncertainCreate: { candidates: sessions.filter((session) => session.agent_id === draft.agentId) },
      } })
    } catch (error) {
      if (generation !== this.generation || this.state.view.kind !== 'draft') return
      this.update({ view: { ...draft, uncertainCreate: { ...draft.uncertainCreate, readProblem: chatProblem(error) } } })
    }
  }

  /** Caller keeps the composer intact on rejection. This method never retries a write automatically. */
  async send(
    content: string,
    composerRefs: readonly MessageRefInput[] = [],
    pageRefs: readonly MessageRefInput[] = [],
  ): Promise<WindowSendResult> {
    return this.submit({ content, refs: structuredClone(appendPageRefs(composerRefs, pageRefs)) })
  }

  /** Explicitly retry the original payload, including the page refs at the time of the attempt. */
  async retrySend(): Promise<WindowSendResult> {
    return this.submit()
  }

  private async submit(input?: Pick<ChatSubmission, 'content' | 'refs'>): Promise<WindowSendResult> {
    let { view } = this.state
    if (this.state.sending) throw new ChatActionError('chat_send_in_progress')
    if (view.kind === 'list') throw new ChatActionError('chat_no_session')
    if (view.kind === 'draft' && (!view.agentId || !input || view.uncertainCreate)) {
      throw new ChatActionError(view.uncertainCreate ? 'chat_create_unresolved' : 'chat_agent_required')
    }
    if (input && !input.content.trim()) throw new ChatActionError('chat_invalid_request')
    let generation = this.generation
    this.update({ sending: true })
    try {
      if (view.kind === 'draft' && view.agentId) {
        let created: ChatSession
        try {
          created = await this.deps.createSession(view.agentId)
        } catch (error) {
          if (generation === this.generation) {
            const uncertain = couldHaveCommitted(error)
            this.update({ view: { ...view, problem: chatProblem(error),
              uncertainCreate: uncertain ? { candidates: null } : null } })
            if (uncertain) await this.reconcileCreate(generation)
          }
          throw error
        }
        // Publish the Multica id before starting the first POST, even if it later fails.
        this.update({ listRevision: this.state.listRevision + 1 })
        if (generation !== this.generation) throw new ChatActionError('chat_no_session')
        generation = this.activate(created)
        view = this.state.view
      }
      if (view.kind !== 'session') throw new ChatActionError('chat_no_session')
      return await this.submitToSession(view, generation, input)
    } finally {
      if (generation === this.generation) this.update({ sending: false })
    }
  }

  private async submitToSession(view: ThreadView, generation: number,
    input?: Pick<ChatSubmission, 'content' | 'refs'>): Promise<WindowSendResult> {
    const id = view.session.id
    if (view.access !== 'active') {
      throw new ChatActionError(view.access === 'missing' ? 'chat_session_not_found' : 'chat_archived')
    }
    let attempt = this.attempts.get(id)
    if (input) {
      const samePayload = attempt?.payload.content === input.content &&
        JSON.stringify(attempt.payload.refs ?? []) === JSON.stringify(input.refs ?? [])
      if (!samePayload) {
        if (attempt?.uncertain) throw new ChatActionError('chat_send_unresolved')
        attempt = { payload: { ...input, submission_id: this.deps.submissionId() },
          uncertain: false, needsHistory: false, problem: null }
        this.attempts.set(id, attempt)
      }
    }
    if (!attempt) throw new ChatActionError('chat_no_submission')
    if (attempt.needsHistory) {
      await this.readLatest(generation)
      if (attempt.needsHistory) throw new ChatActionError('chat_send_unresolved')
    }
    if (this.sessionView(generation)?.access !== 'active') throw new ChatActionError('chat_session_not_writable')
    const payload = attempt.payload
    const imageSend = payload.refs?.some(ref => ref.type === 'attachment') || /rinto:\/\/attachment\//i.test(payload.content)
    // Record the lookup key before dispatch so a page reload cannot lose it.
    if (imageSend) this.pendingImages.set(id, payload.submission_id, true)
    let result: ChatSendResult
    try {
      result = await this.deps.sendMessage(id, attempt.payload)
    } catch (error) {
      const uncertain = couldHaveCommitted(error)
      if (imageSend && this.attempts.get(id) === attempt) this.attempts.delete(id)
      if (imageSend && uncertain) {
        // Lost PMO response: keep only the read handle. Do not restore a sendable
        // draft or expose the plain-message retry action for this submission.
        if (this.sessionView(generation)) {
          this.patchSession({ pendingImages: this.pendingImages.list(id), imageProblem: null, sendFailure: null })
          const status = await this.readImageStatus(id, payload.submission_id, generation)
          await this.readLatest(generation)
          if (status?.status === 'rejected') throw new ChatActionError(status.error)
          if (status) return status
        }
        // Local uncertainty, not evidence that PMO has accepted the submission.
        return { status: 'delivery_unknown', submission_id: payload.submission_id }
      }
      if (imageSend) this.pendingImages.set(id, payload.submission_id, false)
      attempt.uncertain ||= uncertain
      attempt.needsHistory ||= uncertain
      attempt.problem = chatProblem(error)
      const current = this.sessionView(generation)
      if (current && current.access !== 'missing') {
        if (isMissing(error)) this.markMissing()
        else {
          const archived = error instanceof ApiError && error.status === 409 && error.code === 'chat_archived'
          if (archived) this.latestMetadataRead++
          this.patchSession({ access: archived ? 'archived' : current.access,
            session: archived ? { ...current.session, status: 'archived' } : current.session,
            sendFailure: this.failure(id),
          })
          // Also loads readable history after a failed first send. Never infer delivery
          // from equal message text: history does not expose the submission ID.
          await this.readLatest(generation)
        }
      }
      throw error
    }
    if (this.attempts.get(id) === attempt) this.attempts.delete(id)
    if (imageSend || 'attachment_status' in result) {
      this.pendingImages.set(id, payload.submission_id, 'attachment_status' in result && result.attachment_status === 'processing')
    }
    if (this.sessionView(generation)?.access === 'active') {
      this.patchSession({ sendFailure: null, pendingImages: this.pendingImages.list(id), imageProblem: null })
      this.channel?.sync()
      // The receipt is not a canonical message (e.g. refs are resolved upstream).
      // A read failure must not turn a successful POST into a retryable failure.
      void this.readLatest(generation)
    }
    return result
  }
}
