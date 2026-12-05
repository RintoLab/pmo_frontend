import { afterEach, describe, expect, it, vi } from 'vitest'
import { createChatSession, getImageSubmission, listChatAgents, listChatMessages, listChatSessions, sendChatMessage } from '@/api/chat'
import { decodeChatEvent } from '@/api/chatChannel'

const session = { id: 'session/one', status: 'active', agent_id: 'agent-1' }
const cursor = { created_at: '2026-12-01T12:00:01.123456789Z', id: 'first' }
const message = { id: 'first', chat_session_id: session.id, role: 'user', content: 'Read <rinto://document/abc>' }
const page = { messages: [message], has_more: true, next_cursor: cursor }

function response(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
}

afterEach(() => vi.unstubAllGlobals())

describe('Multica REST contract', () => {
  it('reads agents and sessions, preserving descriptions and archive state', async () => {
    const defaults = { source: 'multica', kind: 'agent', description: null, avatar_url: null, archived_at: null }
    const agents = [
      { ...defaults, avatar_url: 'https://example.test/a.png', id: 'agent-1', name: 'A', description: 'Reviews code' },
      { ...defaults, id: 'agent-2', name: 'B', archived_at: '2026-12-01T12:00:00Z' },
    ]
    const fetch = vi.fn()
      .mockResolvedValueOnce(response({ data: agents }))
      .mockResolvedValueOnce(response({ data: [{ ...session, status: 'archived' }] }))
    vi.stubGlobal('fetch', fetch)
    await expect(listChatAgents()).resolves.toEqual(agents)
    await expect(listChatSessions()).resolves.toEqual([{ ...session, status: 'archived' }])
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/api/v1/chat/agents', '/api/v1/chat/sessions'])
  })

  it('rejects a non-Multica entry instead of offering it as a chat agent', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ data: [{
      id: 'me', name: 'Me', source: 'human', kind: 'human', description: null, avatar_url: null, archived_at: null,
    }] })))
    await expect(listChatAgents()).rejects.toMatchObject({ code: 'chat_unexpected_response' })
  })

  it('creates in two steps and sends exactly the PMO refs and stable submission id', async () => {
    const submission = {
      content: 'Read [this](reference#0)',
      refs: [{ type: 'document', id: 'abc' }, { type: 'project', slug: 'work' }],
      submission_id: 'submit-1',
    }
    const receipt = { message_id: 'first', task_id: 'run' }
    const fetch = vi.fn()
      .mockResolvedValueOnce(response({ data: session }, 201))
      .mockResolvedValueOnce(response({ data: receipt }, 201))
    vi.stubGlobal('fetch', fetch)
    await expect(createChatSession('agent-1')).resolves.toEqual(session)
    await expect(sendChatMessage(session.id, submission)).resolves.toEqual(receipt)
    expect(fetch).toHaveBeenNthCalledWith(1, '/api/v1/chat/sessions', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ agent_id: 'agent-1' }),
    }))
    expect(fetch).toHaveBeenNthCalledWith(2, '/api/v1/chat/sessions/session%2Fone/messages', expect.objectContaining({
      method: 'POST', body: JSON.stringify(submission),
    }))
  })

  it('decodes pending and saved image submissions and only GETs their original receipt', async () => {
    const submission = { submission_id: 'original', content: 'Review', refs: [{ type: 'attachment', id: 'key' }] }
    const pending = { submission_id: 'original', status: 'pending_confirmation', attachment_status: 'processing' }
    const saved = { submission_id: 'original', status: 'saved', message_id: 'm', task_id: 't', attachment_status: 'processing' }
    const fetch = vi.fn()
      .mockResolvedValueOnce(response({ data: pending }, 202))
      .mockResolvedValueOnce(response({ data: saved }))
      .mockResolvedValueOnce(response({ data: { ...saved, submission_id: 'foreign' } }))
    vi.stubGlobal('fetch', fetch)
    await expect(sendChatMessage(session.id, submission)).resolves.toEqual(pending)
    await expect(getImageSubmission(session.id, 'original')).resolves.toMatchObject(saved)
    await expect(getImageSubmission(session.id, 'original')).rejects.toMatchObject({ code: 'chat_unexpected_response' })
    for (const [path, options] of fetch.mock.calls.slice(1)) {
      expect(path).toBe('/api/v1/chat/sessions/session%2Fone/submissions/original')
      expect(options.method).toBe('GET')
    }
  })

  it('does not round the older-page cursor or accept a foreign session row', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(response({ data: page }))
      .mockResolvedValueOnce(response({ data: { ...page, messages: [{ ...message, chat_session_id: 'other' }] } }))
    vi.stubGlobal('fetch', fetch)
    await expect(listChatMessages(session.id, cursor)).resolves.toEqual(page)
    expect(fetch.mock.calls[0]?.[0]).toBe(
      '/api/v1/chat/sessions/session%2Fone/messages?before_created_at=2026-12-01T12%3A00%3A01.123456789Z&before_id=first',
    )
    await expect(listChatMessages(session.id)).rejects.toMatchObject({ code: 'chat_unexpected_response' })
  })

  it('preserves the distinction between missing, PMO authentication and upstream failures', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(response({ error: 'chat_session_not_found' }, 404))
      .mockResolvedValueOnce(response({}, 401))
      .mockResolvedValueOnce(response({ error: 'chat_unauthorized' }, 502))
    vi.stubGlobal('fetch', fetch)
    for (const code of ['chat_session_not_found', 'unauthorized', 'chat_unauthorized']) {
      await expect(listChatMessages(session.id)).rejects.toMatchObject({ code })
    }
  })
})

describe('channel payload boundary', () => {
  it('parses a snapshot with unavailable transcript or an explicitly empty pending run', () => {
    const pending = { task_id: 'run', status: 'running', text: null }
    expect(decodeChatEvent('snapshot', { history: page, pending }, session.id))
      .toEqual({ type: 'snapshot', history: page, pending })
    expect(decodeChatEvent('snapshot', { history: page, pending: null }, session.id))
      .toMatchObject({ pending: null })
  })

  it('rejects foreign session messages, mismatched completions and invalid sequences', () => {
    expect(decodeChatEvent('message', message, 'other')).toBeUndefined()
    expect(decodeChatEvent('finished', {
      task_id: 'run', message: { ...message, role: 'assistant', task_id: 'other' },
    }, session.id)).toBeUndefined()
    expect(decodeChatEvent('text', { task_id: 'run', seq: 1.2, content: 'x' }, session.id)).toBeUndefined()
  })

  it('preserves valid fragments and only accepts explicit delete events', () => {
    expect(decodeChatEvent('text', { task_id: 'run', seq: 0, content: '' }, session.id))
      .toEqual({ type: 'text', taskId: 'run', fragment: { seq: 0, content: '' } })
    expect(decodeChatEvent('finished', { task_id: 'run', message: null }, session.id))
      .toEqual({ type: 'finished', taskId: 'run', message: null })
    expect(decodeChatEvent('deleted', { error: 'chat_unavailable' }, session.id)).toBeUndefined()
  })
})
