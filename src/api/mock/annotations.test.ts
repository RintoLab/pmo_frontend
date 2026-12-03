import { beforeEach, describe, expect, it } from 'vitest'
import {
  __resetMockAnnotations,
  mockConfirmAnnotation,
  mockCreateAnnotation,
  mockDeleteAnnotation,
  mockDeleteAnnotationReply,
  mockListAnnotations,
  mockReplyAnnotation,
  mockRequestAnnotationReply,
  mockUnconfirmAnnotation,
} from './annotations'

const DOC_ID = '01JYB0DOC0000000000000D1'
const BLOCK_ID = '01JYB0A0000000000000000P1P'

beforeEach(() => {
  __resetMockAnnotations()
})

describe('mock annotation data layer', () => {
  it('lists all rows and filters by confirmation or document scope', async () => {
    const all = await mockListAnnotations(DOC_ID)
    const unconfirmed = await mockListAnnotations(DOC_ID, { confirmed: false })
    const confirmed = await mockListAnnotations(DOC_ID, { confirmed: true })
    const documentLevel = await mockListAnnotations(DOC_ID, { block_id: 'none' })

    expect(all.length).toBeGreaterThan(unconfirmed.length)
    expect(all.length).toBe(unconfirmed.length + confirmed.length)
    expect(unconfirmed.every((item) => item.confirmed_at === null)).toBe(true)
    expect(confirmed.every((item) => item.confirmed_at !== null)).toBe(true)
    expect(documentLevel.every((item) => item.block_id === null)).toBe(true)
  })

  it('creates anchored and document-level annotations', async () => {
    const anchored = await mockCreateAnnotation(DOC_ID, {
      body: '测试批注',
      anchors: [{ block_id: BLOCK_ID, selected_text: '通过批注迭代' }],
    })
    const documentLevel = await mockCreateAnnotation(DOC_ID, {
      body: '整篇意见',
      anchors: [],
    })

    expect(anchored.confirmed_at).toBeNull()
    expect(anchored.block_id).toBe(BLOCK_ID)
    expect(anchored.content).toBe('测试批注')
    expect(documentLevel.block_id).toBeNull()
  })

  it('creates a selected-text annotation without a comment for AI chat', async () => {
    const created = await mockCreateAnnotation(DOC_ID, {
      kind: 'comment',
      body: '',
      anchors: [{ block_id: BLOCK_ID, selected_text: '通过批注迭代' }],
    })

    expect(created.body).toBe('')
    expect(created.content).toBe('')
    expect(created.selected_text).toBe('通过批注迭代')
    expect(created.replies).toEqual([])
    expect((await mockListAnnotations(DOC_ID)).find((ann) => ann.id === created.id)).toEqual(created)
  })

  it('adds and deletes a human reply without renumbering others', async () => {
    const annotation = (await mockListAnnotations(DOC_ID, { confirmed: false }))[0]!
    const beforePositions = annotation.replies.map((reply) => reply.position)
    const reply = await mockReplyAnnotation(annotation.id, { body: '再看一眼' })

    expect(reply.actor_kind).toBe('human')
    expect(reply.position).toBeGreaterThan(Math.max(0, ...beforePositions))

    await mockDeleteAnnotationReply(annotation.id, reply.id)
    const after = (await mockListAnnotations(DOC_ID)).find(
      (item) => item.id === annotation.id,
    )!
    expect(after.replies.some((item) => item.id === reply.id)).toBe(false)
    expect(after.replies.map((item) => item.position)).toEqual(beforePositions)
  })

  it('keeps the first confirmation time and can add a revision pointer later', async () => {
    const annotation = (await mockListAnnotations(DOC_ID, { confirmed: false }))[0]!
    const first = await mockConfirmAnnotation(annotation.id)
    const second = await mockConfirmAnnotation(annotation.id, 'revision-2')

    expect(first.confirmed_at).not.toBeNull()
    expect(second.confirmed_at).toBe(first.confirmed_at)
    expect(second.confirmed_by_revision_id).toBe('revision-2')
  })

  it('undoes confirmation and clears the revision pointer', async () => {
    const annotation = (await mockListAnnotations(DOC_ID, { confirmed: false }))[0]!
    await mockConfirmAnnotation(annotation.id, 'revision-1')
    await mockUnconfirmAnnotation(annotation.id)

    const current = (await mockListAnnotations(DOC_ID)).find(
      (item) => item.id === annotation.id,
    )!
    expect(current.confirmed_at).toBeNull()
    expect(current.confirmed_by_revision_id).toBeNull()
  })

  it('lets AI reply to a confirmed annotation and returns a terminal demo job', async () => {
    const annotation = (await mockListAnnotations(DOC_ID, { confirmed: true }))[0]!
    const before = annotation.replies.length
    const job = await mockRequestAnnotationReply(annotation.id)
    const after = (await mockListAnnotations(DOC_ID)).find(
      (item) => item.id === annotation.id,
    )!

    expect(job.worker).toBe('RintoPMO.Annotations.ReplyWorker')
    expect(job.status).toBe('succeeded')
    expect(after.replies).toHaveLength(before + 1)
    expect(after.replies.at(-1)?.actor_kind).toBe('agent')
    expect(after.confirmed_at).not.toBeNull()
  })

  it('deletes the annotation together with its reply thread', async () => {
    const annotation = (await mockListAnnotations(DOC_ID))[0]!
    await mockReplyAnnotation(annotation.id, { body: 'temporary' })
    await mockDeleteAnnotation(annotation.id)

    expect(
      (await mockListAnnotations(DOC_ID)).some((item) => item.id === annotation.id),
    ).toBe(false)
  })
})
