import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/errors'
import { exactSourceSelection, textareaSelection } from './documentReview'
import {
  readChainProblem, readCurrentRevisionSource, revisionRequestOwner, revisionScopeKey,
  submitConfirmedSegments, writeProblem, type RevisionContentPage, type RevisionIdentity,
} from './businessRevision'

const a = { source: 'draft_book_item', bookId: 'book', itemId: 'item', revisionId: 'v5', version: 5 } as const
const b = { ...a, revisionId: 'v6', version: 6 }
const failure = (status: number, code: string) => new ApiError({ status, code, message: 'fixture' })
const page = (revision: RevisionIdentity, fragment: string, start: number, end: number, nextCursor: string | null): RevisionContentPage =>
  ({ revision, fragment, start, end, nextCursor })

it('isolates subject, authorization, both comparison sides, and discussion root', () => {
  const scope = { principal: 'actor', authorizationGeneration: 1, revision: a, view: 'comparison', otherRevision: b, rootId: 'root' } as const
  for (const alternative of [
    { ...scope, principal: 'other' }, { ...scope, authorizationGeneration: 2 }, { ...scope, otherRevision: a },
    { ...scope, rootId: 'other-root' }, { ...scope, revision: { ...a, bookId: 'other-book' } },
  ]) expect(revisionScopeKey(scope)).not.toBe(revisionScopeKey(alternative))
})

it('does not revive either old request on A → B → A, even if transport ignores cancellation', () => {
  const owner = revisionRequestOwner()
  const firstA = owner.begin()
  const firstB = owner.begin()
  const secondA = owner.begin()
  expect(firstA.signal.aborted).toBe(true)
  expect(firstA.isCurrent()).toBe(false)
  expect(firstB.isCurrent()).toBe(false)
  expect(secondA.isCurrent()).toBe(true)
  owner.clear()
  expect(secondA.isCurrent()).toBe(false)
})

it('validates exact UTF-8 offsets without first-match or CRLF normalization', () => {
  expect(exactSourceSelection('甲🙂甲🙂', 3, 6)).toEqual({ start: 7, end: 14, quote: '甲🙂' })
  expect(exactSourceSelection('甲🙂甲🙂', 2, 3)).toBeUndefined()
  expect(textareaSelection('甲\r\n🙂', 1, 4)).toEqual({ start: 3, end: 9, quote: '\r\n🙂' })
})

describe('current content chain', () => {
  it('exposes only the complete continuous snapshot and reopens the same entry from page one after head change', async () => {
    const read = vi.fn<(cursor: string | null, signal: AbortSignal) => Promise<RevisionContentPage>>()
      .mockResolvedValueOnce(page(a, '旧', 0, 3, 'old'))
      .mockRejectedValueOnce(failure(409, 'content_read_changed'))
      .mockResolvedValueOnce(page(b, '甲🙂\r\n', 0, 9, 'new'))
      .mockResolvedValueOnce(page(b, '乙', 9, 12, null))
    const signal = new AbortController().signal
    expect(await readCurrentRevisionSource(a, read, signal)).toEqual({ kind: 'ready', revision: b, source: '甲🙂\r\n乙' })
    expect(read.mock.calls).toEqual([[null, signal], ['old', signal], [null, signal], ['new', signal]])
  })

  it('rejects the wrong revision, offset, and repeated cursor without offering partial data', async () => {
    const signal = new AbortController().signal
    for (const next of [page(b, '乙', 3, 6, null), page(a, '乙', 4, 7, null), page(a, '乙', 3, 6, 'cursor')]) {
      const read = vi.fn().mockResolvedValueOnce(page(a, '甲', 0, 3, 'cursor')).mockResolvedValueOnce(next)
      expect(await readCurrentRevisionSource(a, read, signal)).toEqual({ kind: 'invalid-chain' })
    }
  })

  it('stops on denial without opening a replacement page or returning the old fragments', async () => {
    const denied = failure(403, 'forbidden')
    const read = vi.fn().mockResolvedValueOnce(page(a, '甲', 0, 3, 'cursor')).mockRejectedValueOnce(denied)
    expect(await readCurrentRevisionSource(a, read, new AbortController().signal)).toEqual({ kind: 'access-lost', error: denied })
    expect(read).toHaveBeenCalledTimes(2)
  })
})

it('keeps all three 409 codes, 422, denial and uncertain writes distinct', () => {
  expect(writeProblem(failure(409, 'stale_review_document'))).toBe('conflict')
  expect(readChainProblem(failure(409, 'content_read_changed'))).toBe('head-changed')
  expect(readChainProblem(failure(409, 'search_changed'))).toBe('search-changed')
  expect(readChainProblem(failure(403, 'search_changed'))).toBe('access-lost')
  expect(writeProblem(failure(422, 'invalid_selection'))).toBe('invalid')
  expect(writeProblem(failure(0, 'network_error'))).toBe('unknown')
  expect(writeProblem(failure(201, 'invalid_json'))).toBe('unknown')
})

it('posts across blocks in order, keeps success, and does not retry an uncertain segment', async () => {
  const segments = ['first', 'second', 'third', 'fourth'].map(block_id => ({ block_id, selection: exactSourceSelection('甲🙂甲🙂', 3, 6) }))
  const invalid = failure(422, 'invalid_selection')
  const unknown = failure(0, 'network_error')
  const submit = vi.fn().mockResolvedValueOnce({ kind: 'created', annotationId: 'new-post' })
    .mockRejectedValueOnce(invalid).mockRejectedValueOnce(unknown)
  await expect(submitConfirmedSegments(a, segments, submit, () => true)).resolves.toEqual([
    { blockId: 'first', kind: 'created', annotationId: 'new-post' },
    { blockId: 'second', kind: 'invalid', error: invalid },
    { blockId: 'third', kind: 'unknown', error: unknown },
    { blockId: 'fourth', kind: 'not-submitted' },
  ])
  expect(submit.mock.calls.map(([revision, anchor]) => [revision, anchor.blockId, anchor.selection.start])).toEqual([
    [a, 'first', 7], [a, 'second', 7], [a, 'third', 7],
  ])
  expect(await submitConfirmedSegments(a, [segments[0], { block_id: 'bad', selection: undefined }], submit, () => true)).toBeNull()
  expect(submit).toHaveBeenCalledTimes(3)
})

it('treats a redacted success as committed, as opposed to a failed actionable segment', async () => {
  const segments = ['first', 'second'].map(block_id => ({ block_id, selection: exactSourceSelection('甲', 0, 1) }))
  const submit = vi.fn().mockResolvedValue({ kind: 'committed' })
  expect(await submitConfirmedSegments(a, segments, submit, () => true)).toEqual([
    { blockId: 'first', kind: 'committed' }, { blockId: 'second', kind: 'not-submitted' },
  ])
  expect(submit).toHaveBeenCalledTimes(1)
})
