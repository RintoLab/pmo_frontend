import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  confirmRevisionAnnotation,
  createRevisionAnnotation,
  deleteRevisionAnnotation,
  deleteRevisionReply,
  extractAttachmentKeys,
  getRevisionAnnotation,
  isReadOnlyAnnotationError,
  listRevisionAnnotations,
  readRevision,
  readRevisionAttachment,
  replyRevisionAnnotation,
  stageRevisionAttachment,
  unconfirmRevisionAnnotation,
  updateRevisionAnnotation,
  updateRevisionReply,
  type RevisionRef,
} from '@/api/revisionDiscussion'
import { ApiError } from '@/api/errors'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ref: RevisionRef = { documentId: uuid(1), revisionId: uuid(2) }
const annId = uuid(10)
const replyId = uuid(11)
const actorId = uuid(20)
const blockId = uuid(30)
const stamp = '2026-12-24T15:00:00Z'
const resKey = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d.png'
const bareKey = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d'

const rawReply = {
  id: replyId,
  annotation_id: annId,
  actor_id: actorId,
  content: 'Follow-up note',
  position: 1,
  inserted_at: stamp,
  updated_at: stamp,
}

const rawAnnotation = {
  id: annId,
  document_id: ref.documentId,
  revision_id: ref.revisionId,
  actor_id: actorId,
  block_id: blockId,
  block_text: '甲🙂原文',
  selected_text: '甲🙂',
  selection: { start: 0, end: 7 },
  content: 'Please clarify',
  confirmed_at: null,
  confirmed_by_revision_id: null,
  inserted_at: stamp,
  updated_at: stamp,
  replies: [rawReply],
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('revisionDiscussion unified API client', () => {
  it('reads exact revision blocks with role preserved without requiring scope', async () => {
    const fetchMock = vi.fn(async () =>
      json({
        data: {
          id: ref.revisionId,
          document_id: ref.documentId,
          parent_id: null,
          title: 'Case title',
          creator_id: actorId,
          change_summary: null,
          inserted_at: stamp,
          blocks: [
            { block_id: uuid(31), actor_id: actorId, content: 'Body', position: 1, role: 'body' },
            { block_id: uuid(30), actor_id: actorId, content: 'Case title', position: 0, role: 'title' },
          ],
        },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const rev = await readRevision(ref)
    expect(rev.blocks.map((b) => [b.id, b.role])).toEqual([
      [uuid(30), 'title'],
      [uuid(31), 'body'],
    ])
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/documents/${ref.documentId}/revisions/${ref.revisionId}`,
      expect.objectContaining({ method: 'GET', cache: 'no-store' }),
    )
  })

  it('lists annotations with preloaded replies in a single list call (zero N+1) and rejects tampered IDs', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/actors')) return json({ data: [{ id: actorId, name: 'Kenton', kind: 'human' }] })
      return json({ data: [rawAnnotation] })
    })
    vi.stubGlobal('fetch', fetchMock)

    const list = await listRevisionAnnotations(ref, { confirmed: false })
    expect(list).toHaveLength(1)
    expect(list[0].replies).toHaveLength(1)
    expect(list[0].actor_name).toBe('Kenton')
    expect(list[0].replies[0].actor_name).toBe('Kenton')
    // Only 1 list call + 1 actors call (zero per-annotation GET detail)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[0][0]).toBe(
      `/api/v1/documents/${ref.documentId}/revisions/${ref.revisionId}/annotations?confirmed=false`,
    )

    const tampered = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/actors')) return json({ data: [] })
      return json({ data: [{ ...rawAnnotation, revision_id: uuid(99) }] })
    })
    vi.stubGlobal('fetch', tampered)
    await expect(listRevisionAnnotations(ref)).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('gets a single annotation and verifies id and revision ownership', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/actors')) return json({ data: [] })
      return json({ data: rawAnnotation })
    })
    vi.stubGlobal('fetch', fetchMock)
    const ann = await getRevisionAnnotation(ref, annId)
    expect(ann.id).toBe(annId)
    expect(ann.replies).toHaveLength(1)
  })

  it('creates, updates, replies, confirms, unconfirms and recognizes 201/200 committed receipts', async () => {
    const fetchMock = vi
      .fn()
      // create -> 201 committed
      .mockResolvedValueOnce(json({ data: { result: 'committed' } }, 201))
      .mockResolvedValueOnce(json({ data: [] }))
      // update -> 200 entity
      .mockResolvedValueOnce(json({ data: { ...rawAnnotation, content: 'Edited' } }, 200))
      .mockResolvedValueOnce(json({ data: [] }))
      // reply -> 201 entity
      .mockResolvedValueOnce(json({ data: rawReply }, 201))
      .mockResolvedValueOnce(json({ data: [] }))
      // update reply -> 200 committed
      .mockResolvedValueOnce(json({ data: { result: 'committed' } }, 200))
      .mockResolvedValueOnce(json({ data: [] }))
      // confirm -> 200 committed
      .mockResolvedValueOnce(json({ data: { result: 'committed' } }, 200))
      .mockResolvedValueOnce(json({ data: [] }))
      // unconfirm -> 200 entity
      .mockResolvedValueOnce(json({ data: rawAnnotation }, 200))
      .mockResolvedValueOnce(json({ data: [] }))

    vi.stubGlobal('fetch', fetchMock)

    const created = await createRevisionAnnotation(
      ref,
      { kind: 'selection', blockId, selection: { start: 0, end: 7, quote: '甲🙂' } },
      'Note',
    )
    expect(created).toEqual({ kind: 'committed' })
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      block_id: blockId,
      selection: { start: 0, end: 7, quote: '甲🙂' },
      content: 'Note',
    })

    const updated = await updateRevisionAnnotation(ref, annId, 'Edited')
    expect(updated.kind === 'ok' && updated.data.content).toBe('Edited')

    const replied = await replyRevisionAnnotation(ref, annId, 'Follow-up note')
    expect(replied.kind === 'ok' && replied.data.id).toBe(replyId)

    const replyEdited = await updateRevisionReply(ref, annId, replyId, 'Edited reply')
    expect(replyEdited).toEqual({ kind: 'committed' })

    const confirmed = await confirmRevisionAnnotation(ref, annId, { confirmedByRevisionId: ref.revisionId })
    expect(confirmed).toEqual({ kind: 'committed' })

    const unconfirmed = await unconfirmRevisionAnnotation(ref, annId)
    expect(unconfirmed.kind).toBe('ok')
  })

  it('consumes 204 No Content on DELETE without parsing JSON body', async () => {
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      async () => new Response(null, { status: 204 }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(deleteRevisionAnnotation(ref, annId)).resolves.toEqual({ kind: 'ok', data: undefined })
    await expect(deleteRevisionReply(ref, annId, replyId)).resolves.toEqual({ kind: 'ok', data: undefined })
    expect(fetchMock.mock.calls[0][0]).toBe(
      `/api/v1/documents/${ref.documentId}/revisions/${ref.revisionId}/annotations/${annId}`,
    )
    expect(fetchMock.mock.calls[1][0]).toBe(
      `/api/v1/documents/${ref.documentId}/revisions/${ref.revisionId}/annotations/${annId}/replies/${replyId}`,
    )
  })

  it('stages attachments with top-level flat JSON (optional annotation_id & reply_id, no nested target) and rejects credential headers', async () => {
    const url = 'https://storage.example.test/?signed=1'
    const grant = (headers: Record<string, string>) =>
      json(
        {
          data: {
            res_key: resKey,
            uri: `rinto://attachment/${resKey}`,
            upload: { method: 'PUT', url, headers },
            upload_expires_at: stamp,
            bind_expires_at: stamp,
          },
        },
        201,
      )
    const file = new File(['png-bytes'], 'shot.png', { type: 'image/png' })
    const signal = new AbortController().signal

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(grant({ 'content-type': 'image/png' }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)

    const uri = await stageRevisionAttachment(ref, { annotationId: annId, replyId }, file, signal)
    expect(uri).toBe(`rinto://attachment/${resKey}`)
    expect(fetchMock.mock.calls[0][0]).toBe(
      `/api/v1/documents/${ref.documentId}/revisions/${ref.revisionId}/attachments/uploads`,
    )
    const sent = JSON.parse(String(fetchMock.mock.calls[0][1]?.body))
    expect(sent).toEqual({
      content_type: 'image/png',
      filename: 'shot.png',
      annotation_id: annId,
      reply_id: replyId,
    })
    expect('target' in sent).toBe(false)
    expect(fetchMock.mock.calls[1][1]).toMatchObject({
      method: 'PUT',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    })

    // Reject replyId without annotationId locally
    await expect(
      stageRevisionAttachment(
        ref,
        { annotationId: undefined as unknown as string, replyId },
        file,
        signal,
      ),
    ).rejects.toMatchObject({ status: 422 })

    // Reject credential header in presigned grant
    const badFetch = vi.fn().mockResolvedValueOnce(grant({ Authorization: 'Bearer leak' }))
    vi.stubGlobal('fetch', badFetch)
    await expect(stageRevisionAttachment(ref, {}, file, signal)).rejects.toThrow()
    expect(badFetch).toHaveBeenCalledTimes(1)
  })

  it('downloads attachments with full res_key (including extension) across all 3 location routes and extracts full keys', async () => {
    const signal = new AbortController().signal
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      async () => new Response(new Blob(['ok']), { status: 200 }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await readRevisionAttachment(ref, resKey, signal)
    await readRevisionAttachment(ref, resKey, signal, { annotationId: annId })
    await readRevisionAttachment(ref, bareKey, signal, { annotationId: annId, replyId })

    expect(fetchMock.mock.calls.map(([u]) => u)).toEqual([
      `/api/v1/documents/${ref.documentId}/revisions/${ref.revisionId}/attachments/${resKey}/content`,
      `/api/v1/documents/${ref.documentId}/revisions/${ref.revisionId}/annotations/${annId}/attachments/${resKey}/content`,
      `/api/v1/documents/${ref.documentId}/revisions/${ref.revisionId}/annotations/${annId}/replies/${replyId}/attachments/${bareKey}/content`,
    ])
    expect(
      extractAttachmentKeys(`see [a](rinto://attachment/${resKey}) and rinto://attachment/${bareKey}`),
    ).toEqual([resKey, bareKey])
  })

  it('recognizes unified document_read_only and 4 legacy domain 409 codes', () => {
    for (const code of [
      'document_read_only',
      'review_archived',
      'fact_archived',
      'habit_archived',
      'requirement_read_only',
    ]) {
      expect(isReadOnlyAnnotationError(new ApiError({ status: 409, code, message: code }))).toBe(true)
    }
    expect(isReadOnlyAnnotationError(new ApiError({ status: 409, code: 'case_impact_changed', message: 'x' }))).toBe(false)
    expect(isReadOnlyAnnotationError(new ApiError({ status: 500, code: 'content_integrity_error', message: 'x' }))).toBe(false)
  })
})
