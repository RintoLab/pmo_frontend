import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/errors'
import { chatProblem, ChatWindowController } from '@/lib/chatWindow'
import type { ChatChannelEvent, ChatMessage, ChatMessagePage, ChatSession, ChatSubmission, ChatSendResult, ImageSubmissionStatus } from '@/types/chat'

const first: ChatSession = { status: 'active', agent_id: 'agent', id: 'one' }
const second: ChatSession = { ...first, id: 'two' }
const agent = { id: 'agent', name: 'Mei', description: 'Writes TypeScript', kind: 'agent', source: 'multica', avatar_url: null, archived_at: null } as const
const receipt = { message_id: 'user-1', task_id: 'run-1' }
const empty: ChatMessagePage = { messages: [], has_more: false, next_cursor: null }
const timeout = new ApiError({ status: 504, code: 'chat_timeout', message: 'Timed out' })
const missing = new ApiError({ status: 404, code: 'chat_session_not_found', message: 'Missing' })

function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error('Promise not initialized') }
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

function setup() {
  const listeners = new Map<string, (event: ChatChannelEvent) => void>()
  const leave = vi.fn()
  const sync = vi.fn(() => true)
  const createSession = vi.fn(async (_agentId: string) => first)
  const getSession = vi.fn(async (id: string) => id === first.id ? first : second)
  const listSessions = vi.fn(async () => [first])
  const listMessages = vi.fn(async (_id: string): Promise<ChatMessagePage> => empty)
  const sendMessage = vi.fn(async (_id: string, _body: ChatSubmission): Promise<ChatSendResult> => receipt)
  const getImageSubmission = vi.fn(async (_session: string, id: string): Promise<ImageSubmissionStatus> =>
    ({ status: 'pending_confirmation', submission_id: id, attachment_status: 'processing' }))
  const submissionId = vi.fn(() => 'submission-1')
  const subscribe = vi.fn((id: string, receive: (event: ChatChannelEvent) => void) => {
    listeners.set(id, receive)
    return { leave, sync }
  })
  const controller = new ChatWindowController({ createSession, getSession, listSessions, listMessages,
    sendMessage, getImageSubmission, submissionId, subscribe })
  const view = () => controller.getState().view
  const emit = (id: string, event: ChatChannelEvent) => listeners.get(id)?.(event)
  return { controller, view, emit, leave, sync, createSession, getSession, listSessions, listMessages,
    sendMessage, getImageSubmission, submissionId, subscribe }
}

describe('chat window application flow', () => {
  it('does not create a session on draft start, agent selection, or discard', () => {
    const { controller, createSession, sendMessage, view } = setup()
    controller.startDraft()
    expect(controller.selectAgent({ ...agent, archived_at: '2026-12-01T11:56:00Z' })).toBe(false)
    expect(controller.selectAgent(agent)).toBe(true)
    controller.showList()
    expect(view()).toEqual({ kind: 'list' })
    expect(createSession).not.toHaveBeenCalled()
    expect(sendMessage).not.toHaveBeenCalled()
  })

  it('retains the new session and immutable first-send payload after a timeout; reconciles before explicit retry', async () => {
    const { controller, view, createSession, listMessages, sendMessage, submissionId } = setup()
    const composerRefs = [{ type: 'document', id: 'doc' }, { type: 'project', slug: 'one' }]
    const page = { type: 'document', id: 'page-a' }
    sendMessage.mockImplementationOnce(async (id) => {
      expect(id).toBe(first.id)
      expect(view()).toMatchObject({ kind: 'session', session: first })
      expect(controller.selectAgent({ ...agent, id: 'different' })).toBe(false)
      page.id = 'page-b'
      throw timeout
    })
    controller.startDraft(agent)
    await expect(controller.send('Please review [project](reference#1)', composerRefs, [page, { type: 'project', slug: 'one' }]))
      .rejects.toBe(timeout)
    expect(sendMessage).toHaveBeenCalledTimes(1)
    expect(listMessages).toHaveBeenCalledWith(first.id, undefined, expect.any(AbortSignal))
    expect(view()).toMatchObject({ kind: 'session', sendFailure: { uncertain: true, reconciled: true } })
    await expect(controller.send('Different message')).rejects.toMatchObject({ code: 'chat_send_unresolved' })
    await expect(controller.retrySend()).resolves.toEqual(receipt)
    expect(sendMessage.mock.calls).toEqual(Array(2).fill([first.id, {
      content: 'Please review [project](reference#1)',
      refs: [...composerRefs, { type: 'document', id: 'page-a' }],
      submission_id: 'submission-1',
    }]))
    expect(createSession).toHaveBeenCalledTimes(1)
    expect(submissionId).toHaveBeenCalledTimes(1)
  })

  it.each(['lost-response', '202'])('reconciles an image after %s with GET only, even across 404', async mode => {
    const { controller, view, sendMessage, getImageSubmission, listMessages } = setup()
    const pending = { status: 'pending_confirmation', submission_id: 'submission-1', attachment_status: 'processing' } as const
    if (mode === '202') sendMessage.mockResolvedValueOnce(pending)
    else sendMessage.mockRejectedValueOnce(timeout)
    getImageSubmission.mockRejectedValue(new ApiError({ status: 404, code: 'chat_submission_not_found', message: 'not confirmed' }))
    controller.startDraft(agent)
    await expect(controller.send('Image', [{ type: 'attachment', id: 'key' }])).resolves.toEqual(mode === '202'
      ? pending : { status: 'delivery_unknown', submission_id: 'submission-1' })
    await controller.refresh()
    expect(view()).toMatchObject({ pendingImages: ['submission-1'], sendFailure: null })
    await expect(controller.retrySend()).rejects.toMatchObject({ code: 'chat_no_submission' })
    getImageSubmission.mockResolvedValue({ status: 'saved', submission_id: 'submission-1', attachment_status: 'ready', ...receipt })
    listMessages.mockResolvedValue({ ...empty, messages: [{ id: receipt.message_id, role: 'user', content: 'Image', chat_session_id: first.id }] })
    await controller.refresh()
    expect(view()).toMatchObject({ pendingImages: [], thread: { messages: [{ id: receipt.message_id }] } })
    expect(getImageSubmission).toHaveBeenCalledWith(first.id, 'submission-1', expect.any(AbortSignal))
    expect(sendMessage).toHaveBeenCalledTimes(1)
  })

  it('surfaces a confirmed rejection without leaving a retryable send behind', async () => {
    const { controller, view, sendMessage, getImageSubmission } = setup()
    sendMessage.mockResolvedValueOnce({ submission_id: 'submission-1', status: 'pending_confirmation', attachment_status: 'processing' })
    controller.startDraft(agent)
    await controller.send('Image', [{ type: 'attachment', id: 'key' }])
    getImageSubmission.mockResolvedValue({ submission_id: 'submission-1', status: 'rejected', error: 'chat_rejected' })
    await controller.refresh()
    expect(view()).toMatchObject({ pendingImages: [], imageProblem: { code: 'chat_rejected' }, sendFailure: null })
    await expect(controller.retrySend()).rejects.toMatchObject({ code: 'chat_no_submission' })
    expect(sendMessage).toHaveBeenCalledTimes(1)
  })

  it('does not retry an ambiguous write if the history reconciliation is still failing', async () => {
    const { controller, view, listMessages, sendMessage } = setup()
    sendMessage.mockRejectedValueOnce(timeout)
    listMessages.mockRejectedValue(timeout)
    controller.startDraft(agent)
    await expect(controller.send('First')).rejects.toBe(timeout)
    await expect(controller.retrySend()).rejects.toMatchObject({ code: 'chat_send_unresolved' })
    expect(view()).toMatchObject({ sendFailure: { uncertain: true, reconciled: false } })
    expect(sendMessage).toHaveBeenCalledTimes(1)
    listMessages.mockResolvedValue(empty)
    await expect(controller.retrySend()).resolves.toEqual(receipt)
    expect(sendMessage).toHaveBeenCalledTimes(2)
  })

  it('checks the list and never guesses or auto-creates again after an ambiguous create', async () => {
    const { controller, view, createSession, sendMessage, listSessions } = setup()
    createSession.mockRejectedValueOnce(timeout)
    listSessions.mockResolvedValueOnce([first, second, { ...first, id: 'other', agent_id: 'other-agent' }])
    controller.startDraft(agent)
    await expect(controller.send('First')).rejects.toBe(timeout)
    expect(listSessions).toHaveBeenCalledTimes(1)
    expect(view()).toMatchObject({ kind: 'draft', uncertainCreate: { candidates: [first, second] } })
    await expect(controller.send('First')).rejects.toMatchObject({ code: 'chat_create_unresolved' })
    expect(createSession).toHaveBeenCalledTimes(1)
    expect(sendMessage).not.toHaveBeenCalled()
    // Once the user recognizes the right remote session they explicitly open it.
    expect(controller.openSession(second)).toBe(true)
    await controller.send('First')
    expect(sendMessage).toHaveBeenCalledWith(second.id, expect.objectContaining({ content: 'First' }))
  })

  it('blocks double submit while a write is pending and does not turn a refresh failure into a failed write', async () => {
    const { controller, createSession, listMessages, sendMessage, view } = setup()
    listMessages.mockRejectedValue(timeout)
    controller.startDraft(agent)
    const write = controller.send('First')
    expect(controller.showList()).toBe(false)
    await expect(controller.send('First')).rejects.toMatchObject({ code: 'chat_send_in_progress' })
    await expect(write).resolves.toEqual(receipt)
    expect(createSession).toHaveBeenCalledTimes(1)
    expect(sendMessage).toHaveBeenCalledTimes(1)
    expect(view()).toMatchObject({ kind: 'session', historyProblem: { code: 'chat_timeout' }, sendFailure: null })
  })

  it('does not run the first message POST if unmounted during creation', async () => {
    const { controller, view, createSession, sendMessage, subscribe } = setup()
    const pending = deferred<ChatSession>()
    createSession.mockReturnValueOnce(pending.promise)
    controller.startDraft(agent)
    const sending = controller.send('First')
    controller.close()
    pending.resolve(first)
    await expect(sending).rejects.toMatchObject({ code: 'chat_no_session' })
    expect(view()).toEqual({ kind: 'list' })
    expect(sendMessage).not.toHaveBeenCalled()
    expect(subscribe).not.toHaveBeenCalled()
  })

  it('isolates late REST responses and old socket events across sessions of the same agent', async () => {
    const { controller, view, emit, leave, listMessages } = setup()
    const delayed = deferred<ChatMessagePage>()
    const row: ChatMessage = { id: 'old', chat_session_id: first.id, role: 'assistant', content: 'old' }
    listMessages.mockReturnValueOnce(delayed.promise)
    controller.openSession(first)
    controller.openSession(second)
    expect(leave).toHaveBeenCalledTimes(1)
    delayed.resolve({ ...empty, messages: [row] })
    emit(first.id, { type: 'message', message: row })
    emit(first.id, { type: 'deleted', code: 'chat_session_not_found' })
    await controller.refresh()
    expect(view()).toMatchObject({ kind: 'session', session: second, access: 'active', thread: { messages: [] } })
  })

  it('preserves a partial run during disconnect; only explicit not-found stops an existing chat', async () => {
    const { controller, view, emit, leave, listMessages, sendMessage } = setup()
    controller.openSession(first)
    await controller.refresh()
    emit(first.id, { type: 'text', taskId: 'run', fragment: { seq: 1, content: 'partial' } })
    emit(first.id, { type: 'realtime', status: 'disconnected' })
    const notFound = new ApiError({ status: 404, code: 'not_found', message: 'Unexpected route' })
    listMessages.mockRejectedValueOnce(notFound)
    await controller.refresh()
    expect(view()).toMatchObject({ kind: 'session', access: 'active', realtime: 'disconnected',
      historyProblem: { code: 'not_found' }, thread: { runs: new Map([
        ['run', { taskId: 'run', fragments: new Map([[1, 'partial']]) }],
      ]) } })
    expect(leave).not.toHaveBeenCalled()
    listMessages.mockRejectedValueOnce(missing)
    await controller.refresh()
    expect(view()).toMatchObject({ access: 'missing' })
    expect(controller.getState().listRevision).toBe(1)
    expect(leave).toHaveBeenCalledTimes(1)
    await expect(controller.send('No')).rejects.toMatchObject({ code: 'chat_session_not_found' })
    expect(sendMessage).not.toHaveBeenCalled()
  })

  it('opens an archived session for reading but never sends to it', async () => {
    const { controller, view, listMessages, sendMessage, getSession } = setup()
    const archived: ChatSession = { ...first, status: 'archived' }
    getSession.mockResolvedValue(archived)
    controller.openSession(archived)
    await controller.refresh()
    expect(view()).toMatchObject({ access: 'archived' })
    expect(listMessages).toHaveBeenCalledWith(first.id, undefined, expect.any(AbortSignal))
    await expect(controller.send('Read only').catch(chatProblem)).resolves.toEqual({ code: 'chat_archived' })
    expect(sendMessage).not.toHaveBeenCalled()
  })
})
