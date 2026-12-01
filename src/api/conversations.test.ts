import { afterEach, describe, expect, it, vi } from 'vitest'
import { deleteConversation, listConversations } from '@/api/conversations'
function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

afterEach(() => {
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
