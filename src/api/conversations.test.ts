import { afterEach, describe, expect, it, vi } from 'vitest'
import { deleteConversation, listCompletedTurnMessages, listConversations } from '@/api/conversations'
import type { ConversationMessage } from '@/types/conversations'

function message(role: 'user' | 'assistant', position: number): ConversationMessage {
  return {
    id: `${role}-${position}`,
    conversation_id: 'conversation-1',
    actor_id: `${role}-actor`,
    role,
    provider: null,
    model: null,
    thinking_level: null,
    content: role,
    position,
    refs: [],
    inserted_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
}

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('deleteConversation', () => {
  it('deletes an encoded conversation ID and accepts an empty response', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    const signal = new AbortController().signal

    await expect(deleteConversation('topic/1', signal)).resolves.toBeUndefined()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/conversations/topic%2F1',
      expect.objectContaining({ method: 'DELETE', signal, body: undefined }),
    )
  })

  it('propagates deletion failures to the caller', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 500 })))
    await expect(deleteConversation('topic-1')).rejects.toMatchObject({ status: 500 })
  })
})

describe('listCompletedTurnMessages', () => {
  it('loads only messages after the persisted position cursor', async () => {
    const assistant = message('assistant', 8)
    const fetchMock = vi.fn(async () => jsonResponse({ data: [assistant] }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(listCompletedTurnMessages('conversation-1', 7)).resolves.toEqual({
      data: [assistant],
      complete: true,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/conversations/conversation-1/messages?after_position=7&limit=200',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('omits the cursor for a new conversation with no persisted messages', async () => {
    const assistant = message('assistant', 1)
    const fetchMock = vi.fn(async () => jsonResponse({ data: [assistant] }))
    vi.stubGlobal('fetch', fetchMock)

    await listCompletedTurnMessages('conversation-1', -1)

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/conversations/conversation-1/messages?limit=200',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('retries the delta while Recorder has only exposed the user message', async () => {
    vi.useFakeTimers()
    const user = message('user', 8)
    const assistant = message('assistant', 9)
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: [user] }))
      .mockResolvedValueOnce(jsonResponse({ data: [user, assistant] }))
    vi.stubGlobal('fetch', fetchMock)

    const result = listCompletedTurnMessages('conversation-1', 7)
    await vi.runAllTimersAsync()

    await expect(result).resolves.toEqual({
      data: [user, assistant],
      complete: true,
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('listConversations', () => {
  it('passes actor and document filters together', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: [] }))
    vi.stubGlobal('fetch', fetchMock)

    await listConversations({ actor_id: 'actor-1', document_id: 'document-1' })

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/conversations?actor_id=actor-1&document_id=document-1',
      expect.objectContaining({ method: 'GET' }),
    )
  })
})
