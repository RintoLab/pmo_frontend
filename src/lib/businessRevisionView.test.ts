import { expect, it, vi } from 'vitest'
import { ApiError } from '@/api/errors'
import { readBusinessComparison } from './businessRevisionView'

const before = { source: 'draft_book_item', bookId: 'book', itemId: 'item', revisionId: 'r2', version: 2 } as const
const after = { ...before, revisionId: 'r3', version: 3 }
const left = { revision: before, title: 'Old title', source: '[Label](target-old)' }
const right = { revision: after, title: 'New title', source: '[Label](target-new)' }

it('reads both exact sides and preserves title and raw Markdown for the diff', async () => {
  const read = vi.fn().mockResolvedValueOnce(left).mockResolvedValueOnce(right)
  await expect(readBusinessComparison(before, after, read, new AbortController().signal))
    .resolves.toEqual({ kind: 'ready', before: left, after: right })
  expect(read.mock.calls.map(([revision]) => revision)).toEqual([before, after])
})

it('never renders a partial diff or silently substitutes a different revision', async () => {
  const denied = vi.fn().mockResolvedValueOnce(left).mockRejectedValueOnce(new ApiError({ status: 404, code: 'not_found', message: 'Unavailable' }))
  await expect(readBusinessComparison(before, after, denied, new AbortController().signal)).resolves.toEqual({ kind: 'unavailable' })
  const wrong = vi.fn().mockResolvedValueOnce(left).mockResolvedValueOnce({ ...right, revision: before })
  await expect(readBusinessComparison(before, after, wrong, new AbortController().signal)).resolves.toEqual({ kind: 'failed' })
})
