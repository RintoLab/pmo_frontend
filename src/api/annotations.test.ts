import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  confirmAnnotation,
  createAnnotation,
  listAnnotations,
  normalizeAnnotation,
  replyAnnotation,
  requestAnnotationReply,
  unconfirmAnnotation,
} from '@/api/annotations'
import type { ApiAnnotation } from '@/types/docs'

const rawAnnotation: ApiAnnotation = {
  id: 'annotation-1',
  document_id: 'doc-1',
  actor_id: 'human-1',
  block_id: 'block-1',
  block_text: 'A whole paragraph',
  selected_text: 'paragraph',
  content: 'Please clarify this.',
  confirmed_at: null,
  confirmed_by_revision_id: null,
  inserted_at: '2026-08-28T08:00:00Z',
  updated_at: '2026-08-28T08:00:00Z',
  replies: [],
}

const job = {
  id: 4242,
  worker: 'RintoPMO.Annotations.ReplyWorker',
  status: 'running',
  error: null,
  inserted_at: '2026-08-28T08:01:00Z',
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function emptyResponse() {
  return new Response(null, { status: 204 })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('annotation normalization', () => {
  it('uses confirmation facts and keeps replies as peer-authored entries', () => {
    const normalized = normalizeAnnotation({
      ...rawAnnotation,
      confirmed_at: '2026-08-28T09:00:00Z',
      confirmed_by_revision_id: 'revision-1',
      replies: [
        {
          id: 'reply-1',
          annotation_id: rawAnnotation.id,
          actor_id: 'ai-1',
          content: 'The wording conflicts with section two.',
          position: 3,
          inserted_at: '2026-08-28T08:30:00Z',
          updated_at: '2026-08-28T08:30:00Z',
        },
      ],
    })

    expect(normalized.confirmed_at).toBe('2026-08-28T09:00:00Z')
    expect(normalized.confirmed_by_revision_id).toBe('revision-1')
    expect(normalized.replies[0]).toMatchObject({
      actor_id: 'ai-1',
      content: 'The wording conflicts with section two.',
      position: 3,
    })
  })
})

describe('annotation REST API', () => {
  it('preserves an empty comment and the selected text when creating a chat reference', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/actors')) return jsonResponse({ data: [] })
      return jsonResponse({ data: { ...rawAnnotation, content: '' } })
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await createAnnotation('doc-1', {
      actor_id: 'human-1',
      kind: 'comment',
      body: '',
      anchors: [{
        block_id: 'block-1',
        block_text: 'A whole paragraph',
        selected_text: 'paragraph',
      }],
    })

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc-1/annotations',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          actor_id: 'human-1',
          content: '',
          block_id: 'block-1',
          block_text: 'A whole paragraph',
          selected_text: 'paragraph',
        }),
      }),
    )
    expect(result.data.body).toBe('')
    expect(result.data.replies).toEqual([])
  })

  it('submits a version or fixed proposal target rather than a mutable excerpt', async () => {
    const selection = { start: 3, end: 7 }
    const target = { proposal_id: 'p1', side: 'after' as const, selection }
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/actors')) return jsonResponse({ data: [] })
      return jsonResponse({ data: { ...rawAnnotation, revision_id: 'r1', ...target } })
    })
    vi.stubGlobal('fetch', fetchMock)
    const { data } = await createAnnotation('doc-1', { actor_id: 'human-1', body: 'Note', anchors: [], target })
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/documents/doc-1/annotations', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ actor_id: 'human-1', content: 'Note', ...target }),
    }))
    expect(data).toMatchObject({ revision_id: 'r1', ...target })
  })

  it('encodes confirmation and block filters and consumes preloaded replies without N+1 detail GETs', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/actors')) return jsonResponse({ data: [] })
      return jsonResponse({
        data: [
          {
            ...rawAnnotation,
            id: 'ann-a',
            replies: [
              {
                id: 'r-1',
                annotation_id: 'ann-a',
                actor_id: 'human-1',
                content: 'Preloaded reply',
                position: 1,
                inserted_at: '2026-08-28T08:10:00Z',
                updated_at: '2026-08-28T08:10:00Z',
              },
            ],
          },
          { ...rawAnnotation, id: 'ann-b', replies: [] },
        ],
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const listed = await listAnnotations(
      'doc/1',
      { confirmed: false, block_id: 'none' },
    )

    expect(listed.data).toHaveLength(2)
    expect(listed.data[0].replies).toHaveLength(1)
    expect(listed.data[0].replies[0].content).toBe('Preloaded reply')
    const annotationGets = fetchMock.mock.calls
      .map(([url]) => String(url))
      .filter((url) => url.includes('/annotations'))
    expect(annotationGets).toEqual([
      '/api/v1/documents/doc%2F1/annotations?confirmed=false&block_id=none',
    ])
  })

  it('confirms without a request body for a direct user decision', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/actors')) return jsonResponse({ data: [] })
      return jsonResponse({
        data: { ...rawAnnotation, confirmed_at: '2026-08-28T09:00:00Z' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    await confirmAnnotation('doc-1', 'annotation/1')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc-1/annotations/annotation%2F1/confirm',
      expect.objectContaining({ method: 'POST', body: undefined }),
    )
  })

  it('can attach a revision pointer when confirming', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/actors')) return jsonResponse({ data: [] })
      return jsonResponse({
        data: {
          ...rawAnnotation,
          confirmed_at: '2026-08-28T09:00:00Z',
          confirmed_by_revision_id: 'revision-1',
        },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    await confirmAnnotation('doc-1', 'annotation-1', {
      confirmed_by_revision_id: 'revision-1',
    })

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc-1/annotations/annotation-1/confirm',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ confirmed_by_revision_id: 'revision-1' }),
      }),
    )
  })

  it('undoes confirmation through DELETE on the same path', async () => {
    const fetchMock = vi.fn(async () => emptyResponse())
    vi.stubGlobal('fetch', fetchMock)

    await unconfirmAnnotation('doc-1', 'annotation-1')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc-1/annotations/annotation-1/confirm',
      expect.objectContaining({ method: 'DELETE' }),
    )
  })

  it('queues an AI reply without sending a body', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: job }, 202))
    vi.stubGlobal('fetch', fetchMock)

    await expect(requestAnnotationReply('doc-1', 'annotation-1')).resolves.toEqual({
      data: job,
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc-1/annotations/annotation-1/reply',
      expect.objectContaining({ method: 'POST', body: undefined }),
    )
  })

  it('preserves the configuration error code when no reply actor is set', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        {
          error: 'no_annotation_actor',
          message:
            'No actor holds the annotation role. Set one with `PUT /settings/annotation_actor`.',
        },
        422,
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      requestAnnotationReply('doc-1', 'annotation-1'),
    ).rejects.toMatchObject({
      status: 422,
      code: 'no_annotation_actor',
    })
  })

  it('creates a human reply using only actor and content', async () => {
    const reply = {
      id: 'reply-1',
      annotation_id: 'annotation-1',
      actor_id: 'human-1',
      content: 'One more detail.',
      position: 1,
      inserted_at: '2026-08-28T08:10:00Z',
      updated_at: '2026-08-28T08:10:00Z',
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/actors')) return jsonResponse({ data: [] })
      return jsonResponse({ data: reply }, 201)
    })
    vi.stubGlobal('fetch', fetchMock)

    await replyAnnotation('doc-1', 'annotation-1', {
      actor_id: 'human-1',
      body: 'One more detail.',
    })

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc-1/annotations/annotation-1/replies',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          actor_id: 'human-1',
          content: 'One more detail.',
        }),
      }),
    )
  })
})
