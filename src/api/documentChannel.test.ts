import { describe, expect, it } from 'vitest'
import {
  annotationReplyFromPayload,
  decompositionFromPayload,
  decompositionOutputFromPayload,
  documentReviewFromPayload,
  parseDecomposition,
} from '@/api/documentChannel'
import type { Decomposition } from '@/types/docs'

const attempt: Decomposition = {
  id: '019f0000-0000-7000-8000-000000000001',
  source_document_id: '019f0000-0000-7000-8000-0000000000aa',
  result_document_id: null,
  status: 'running',
  error: null,
  inserted_at: '2026-08-20T13:05:04.123456Z',
  updated_at: '2026-08-20T13:05:10.123456Z',
}

describe('parseDecomposition', () => {
  it('accepts a valid attempt row', () => {
    expect(parseDecomposition(attempt)).toEqual(attempt)
  })

  it('rejects malformed rows', () => {
    expect(parseDecomposition(null)).toBeNull()
    expect(parseDecomposition({ id: 'x' })).toBeNull()
    expect(parseDecomposition({ ...attempt, status: 'nope' })).toBeNull()
  })
})

describe('decompositionFromPayload', () => {
  it('reads the channel envelope, including null', () => {
    expect(decompositionFromPayload({ decomposition: attempt })).toEqual(attempt)
    expect(decompositionFromPayload({ decomposition: null })).toBeNull()
  })

  it('also accepts a bare attempt', () => {
    expect(decompositionFromPayload(attempt)).toEqual(attempt)
  })

  it('returns undefined for garbage so callers can ignore it', () => {
    expect(decompositionFromPayload(undefined)).toBeUndefined()
    expect(decompositionFromPayload({ decomposition: { title: 'no' } })).toBeUndefined()
  })
})

describe('annotationReplyFromPayload', () => {
  it('reads terminal AI reply events', () => {
    expect(
      annotationReplyFromPayload({
        job_id: 4242,
        annotation_id: 'annotation-1',
        status: 'succeeded',
        error: null,
      }),
    ).toEqual({
      job_id: 4242,
      annotation_id: 'annotation-1',
      status: 'succeeded',
      error: null,
    })
    expect(
      annotationReplyFromPayload({
        job_id: 4243,
        annotation_id: 'annotation-2',
        status: 'failed',
        error: 'quota exhausted',
      }),
    ).toEqual({
      job_id: 4243,
      annotation_id: 'annotation-2',
      status: 'failed',
      error: 'quota exhausted',
    })
  })

  it('ignores malformed events', () => {
    expect(annotationReplyFromPayload({ job_id: '4242' })).toBeNull()
    expect(
      annotationReplyFromPayload({
        job_id: 4242,
        annotation_id: 'annotation-1',
        status: 'running',
      }),
    ).toBeNull()
  })
})

describe('documentReviewFromPayload', () => {
  it('reads terminal review events with a count', () => {
    expect(
      documentReviewFromPayload({
        job_id: 7,
        document_id: 'doc-1',
        status: 'succeeded',
        error: null,
        count: 5,
      }),
    ).toEqual({
      job_id: 7,
      document_id: 'doc-1',
      status: 'succeeded',
      error: null,
      count: 5,
    })
    expect(
      documentReviewFromPayload({
        job_id: 8,
        document_id: 'doc-2',
        status: 'failed',
        error: 'model exploded',
        count: 0,
      }),
    ).toEqual({
      job_id: 8,
      document_id: 'doc-2',
      status: 'failed',
      error: 'model exploded',
      count: 0,
    })
  })

  it('falls back for a missing count / error but keeps the event', () => {
    expect(
      documentReviewFromPayload({
        job_id: 9,
        document_id: 'doc-3',
        status: 'succeeded',
      }),
    ).toEqual({
      job_id: 9,
      document_id: 'doc-3',
      status: 'succeeded',
      error: null,
      count: 0,
    })
  })

  it('ignores malformed events', () => {
    expect(documentReviewFromPayload({ document_id: 'doc-1' })).toBeNull()
    expect(
      documentReviewFromPayload({
        job_id: 7,
        document_id: 'doc-1',
        status: 'running',
      }),
    ).toBeNull()
    expect(documentReviewFromPayload(null)).toBeNull()
  })
})

describe('decompositionOutputFromPayload', () => {
  it('reads chunk frames', () => {
    expect(
      decompositionOutputFromPayload({
        decomposition_id: attempt.id,
        chunk: '## 任务',
      }),
    ).toEqual({ decomposition_id: attempt.id, chunk: '## 任务' })
  })

  it('ignores incomplete frames', () => {
    expect(decompositionOutputFromPayload({ chunk: 'x' })).toBeNull()
    expect(decompositionOutputFromPayload({ decomposition_id: attempt.id })).toBeNull()
  })
})
