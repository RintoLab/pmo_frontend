import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildMarksByBlockId,
  createRevisionDiscussionController,
  exactSourceExcerpt,
} from '@/lib/revisionDiscussionController'
import type { RevisionRef } from '@/api/revisionDiscussion'
import type { DocBlock } from '@/types/docs'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ref1: RevisionRef = { documentId: uuid(1), revisionId: uuid(2) }
const ref2: RevisionRef = { documentId: uuid(1), revisionId: uuid(3) }
const ann1 = uuid(10)
const reply1 = uuid(11)
const actor1 = uuid(20)
const block1 = uuid(30)
const stamp = '2026-12-24T15:00:00Z'

const blocks: DocBlock[] = [
  { id: uuid(29), role: 'title', content: 'Doc title', position: 0 },
  { id: block1, role: 'body', content: '甲🙂正文内容', position: 1 },
]

const messages = {
  loadFailed: 'Load failed',
  saveFailed: 'Save failed',
  unknownWrite: 'Unknown result',
  unlocatableSelection: 'Unlocatable',
  attachmentFailed: 'Attachment failed',
}

const rawAnnotation = (overrides: Record<string, unknown> = {}) => ({
  id: ann1,
  document_id: ref1.documentId,
  revision_id: ref1.revisionId,
  actor_id: actor1,
  block_id: block1,
  block_text: '甲🙂正文内容',
  selected_text: '甲🙂',
  selection: { start: 0, end: 7 },
  content: 'Initial note',
  confirmed_at: null,
  confirmed_by_revision_id: null,
  inserted_at: stamp,
  updated_at: stamp,
  replies: [] as Array<{
    id: string
    annotation_id: string
    actor_id: string
    content: string
    position: number
    inserted_at: string
    updated_at: string
  }>,
  ...overrides,
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('revisionDiscussionController', () => {
  it('aborts stale list requests on RevisionRef switch and prevents cross-revision bleed', async () => {
    let resolveOld!: (res: Response) => void
    const oldListPromise = new Promise<Response>((resolve) => {
      resolveOld = resolve
    })
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/actors')) return Promise.resolve(json({ data: [] }))
      if (url.includes(ref1.revisionId)) return oldListPromise
      return Promise.resolve(
        json({ data: [rawAnnotation({ id: uuid(99), revision_id: ref2.revisionId, content: 'New rev note' })] }),
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    const ctrl = createRevisionDiscussionController({
      ref: ref1,
      orderedBlockIds: blocks.map((b) => b.id),
      readOnly: false,
      messages,
      onAccessLost: vi.fn(),
    })

    const oldReload = ctrl.reload()
    ctrl.switchRevision(ref2)
    await vi.waitFor(() => expect(ctrl.snapshot().loading).toBe(false))
    expect(ctrl.snapshot().annotations.map((a) => a.content)).toEqual(['New rev note'])

    resolveOld(json({ data: [rawAnnotation({ content: 'Stale rev note' })] }))
    await oldReload
    expect(ctrl.snapshot().annotations.map((a) => a.content)).toEqual(['New rev note'])
    ctrl.dispose()
  })

  it('clears state and reports committed when write returns 201 committed', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/actors')) return Promise.resolve(json({ data: [] }))
      if (init?.method === 'POST') return Promise.resolve(json({ data: { result: 'committed' } }, 201))
      return Promise.resolve(json({ data: [rawAnnotation()] }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const onAccessLost = vi.fn()
    const ctrl = createRevisionDiscussionController({
      ref: ref1,
      orderedBlockIds: blocks.map((b) => b.id),
      readOnly: false,
      messages,
      onAccessLost,
    })

    await ctrl.reload()
    expect(ctrl.snapshot().annotations).toHaveLength(1)
    ctrl.setDraftDirty(true)
    expect(ctrl.snapshot().dirty).toBe(true)

    const outcome = await ctrl.createAnnotation({ kind: 'revision' }, 'Hidden after commit')
    expect(outcome).toEqual({ kind: 'committed' })
    expect(ctrl.snapshot().accessState).toBe('committed')
    expect(ctrl.snapshot().annotations).toEqual([])
    expect(ctrl.snapshot().dirty).toBe(false)
    expect(onAccessLost).toHaveBeenCalledWith('committed', undefined)
    ctrl.dispose()
  })

  it('allows replying on confirmed threads, inline editing annotations/replies, and deleting via 204', async () => {
    let current = [
      rawAnnotation({
        confirmed_at: stamp,
        replies: [
          {
            id: reply1,
            annotation_id: ann1,
            actor_id: actor1,
            content: 'Old reply',
            position: 1,
            inserted_at: stamp,
            updated_at: stamp,
          },
        ],
      }),
    ]
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/actors')) return Promise.resolve(json({ data: [] }))
      if (init?.method === 'POST' && url.endsWith('/replies')) {
        const body = JSON.parse(String(init.body)) as { content: string }
        const added = {
          id: uuid(12),
          annotation_id: ann1,
          actor_id: actor1,
          content: body.content,
          position: 2,
          inserted_at: stamp,
          updated_at: stamp,
        }
        current = [{ ...current[0], replies: [...current[0].replies, added] }]
        return Promise.resolve(json({ data: added }, 201))
      }
      if (init?.method === 'PATCH' && url.includes('/replies/')) {
        const body = JSON.parse(String(init.body)) as { content: string }
        const updated = { ...current[0].replies[0], content: body.content }
        current = [{ ...current[0], replies: [updated, ...current[0].replies.slice(1)] }]
        return Promise.resolve(json({ data: updated }, 200))
      }
      if (init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { content: string }
        current = [{ ...current[0], content: body.content }]
        return Promise.resolve(json({ data: current[0] }, 200))
      }
      if (init?.method === 'DELETE' && url.includes('/replies/')) {
        current = [{ ...current[0], replies: current[0].replies.slice(1) }]
        return Promise.resolve(new Response(null, { status: 204 }))
      }
      return Promise.resolve(json({ data: current }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const loadingStates: boolean[] = []
    const ctrl = createRevisionDiscussionController({
      ref: ref1,
      orderedBlockIds: blocks.map((b) => b.id),
      readOnly: false,
      messages,
      onAccessLost: vi.fn(),
      onChange: (snap) => loadingStates.push(snap.loading),
    })

    await ctrl.reload()
    expect(ctrl.snapshot().confirmed).toHaveLength(1)
    expect(ctrl.snapshot().loading).toBe(false)
    loadingStates.length = 0

    // Post-mutation background reloads must keep loading=false so sidebar cards stay mounted
    expect((await ctrl.replyAnnotation(ann1, 'Reply on confirmed')).kind).toBe('ok')
    expect(ctrl.snapshot().confirmed[0].replies).toHaveLength(2)
    expect(loadingStates.every((v) => v === false)).toBe(true)

    expect((await ctrl.editAnnotation(ann1, 'Edited note')).kind).toBe('ok')
    expect(ctrl.snapshot().confirmed[0].content).toBe('Edited note')

    expect((await ctrl.editReply(ann1, reply1, 'Edited reply')).kind).toBe('ok')
    expect(ctrl.snapshot().confirmed[0].replies[0].content).toBe('Edited reply')

    expect((await ctrl.deleteReply(ann1, reply1)).kind).toBe('ok')
    expect(ctrl.snapshot().confirmed[0].replies).toHaveLength(1)
    ctrl.dispose()
  })

  it('switches to read-only on 409 document_read_only, keeps access_lost on 403 reload after DELETE 204, and never retries on 500', async () => {
    let postCalls = 0
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/actors')) return Promise.resolve(json({ data: [] }))
      if (init?.method === 'POST') {
        postCalls += 1
        if (postCalls === 1) return Promise.resolve(json({ error: 'internal_error' }, 500))
        return Promise.resolve(json({ error: 'document_read_only', message: 'Archived' }, 409))
      }
      return Promise.resolve(json({ data: [] }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const ctrl = createRevisionDiscussionController({
      ref: ref1,
      orderedBlockIds: blocks.map((b) => b.id),
      readOnly: false,
      messages,
      onAccessLost: vi.fn(),
    })
    await ctrl.reload()

    expect((await ctrl.createAnnotation({ kind: 'revision' }, 'First try')).kind).toBe('unknown')
    expect(postCalls).toBe(1)
    expect(ctrl.snapshot().accessState).toBe('active')

    expect((await ctrl.createAnnotation({ kind: 'revision' }, 'Second try')).kind).toBe('read_only')
    expect(ctrl.snapshot().readOnly).toBe(true)
    ctrl.dispose()
  })

  it('triggers access_lost when reload after DELETE 204 returns 403', async () => {
    let listCalls = 0
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/actors')) return Promise.resolve(json({ data: [] }))
      if (init?.method === 'DELETE') return Promise.resolve(new Response(null, { status: 204 }))
      listCalls += 1
      if (listCalls === 1) return Promise.resolve(json({ data: [rawAnnotation()] }))
      return Promise.resolve(json({ error: 'forbidden' }, 403))
    })
    vi.stubGlobal('fetch', fetchMock)

    const onAccessLost = vi.fn()
    const ctrl = createRevisionDiscussionController({
      ref: ref1,
      orderedBlockIds: blocks.map((b) => b.id),
      readOnly: false,
      messages,
      onAccessLost,
    })
    await ctrl.reload()
    await ctrl.deleteAnnotation(ann1)
    expect(ctrl.snapshot().accessState).toBe('access_lost')
    expect(onAccessLost).toHaveBeenCalledWith('lost', expect.objectContaining({ status: 403 }))
    ctrl.dispose()
  })

  it('computes UTF-8 exact source excerpts and rendered TextHighlight marks', async () => {
    expect(exactSourceExcerpt('甲🙂正文内容', { start: 0, end: 7 }, '甲🙂')).toEqual([
      '',
      '甲🙂',
      '正文内容',
    ])
    expect(exactSourceExcerpt('甲🙂正文内容', { start: 0, end: 2 })).toBeNull()

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      if (String(input).endsWith('/actors')) return Promise.resolve(json({ data: [] }))
      return Promise.resolve(json({ data: [rawAnnotation()] }))
    })
    vi.stubGlobal('fetch', fetchMock)
    const ctrl = createRevisionDiscussionController({
      ref: ref1,
      orderedBlockIds: blocks.map((b) => b.id),
      readOnly: false,
      messages,
      onAccessLost: vi.fn(),
    })
    await ctrl.reload()
    const marks = buildMarksByBlockId(blocks, ctrl.snapshot().annotations, ann1, null)
    expect(marks.get(block1)).toHaveLength(1)
    expect(marks.get(block1)?.[0]).toMatchObject({
      needle: '甲🙂',
      annotationId: ann1,
      sourceRange: { source: '甲🙂正文内容', start: 0, end: 7 },
    })
    ctrl.dispose()
  })
})
