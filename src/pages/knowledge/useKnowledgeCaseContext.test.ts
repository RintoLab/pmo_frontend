import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CaseSummary, CursorPage } from '@/api/cases'
import { ApiError } from '@/api/errors'
import {
  invalidateCaseMutation,
  resetCaseInvalidationForTests,
} from '@/hooks/useCaseInvalidation'
import { KnowledgeCaseContextController } from './knowledgeCaseContextController'

const factA = '01a28e00-0000-7000-8000-0000000000f1'
const habitB = '01a28e00-0000-7000-8000-0000000000b2'
const case1 = '01a28e00-0000-7000-8000-0000000000c1'
const case2 = '01a28e00-0000-7000-8000-0000000000c2'
const case3 = '01a28e00-0000-7000-8000-0000000000c3'

function makeSummary(id: string, title: string, pending = false): CaseSummary {
  return {
    id,
    title,
    pending_delete: pending,
    conditions: 'Cond',
    decision: 'Dec',
    rationale: 'Rat',
    truncated_fields: [],
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('KnowledgeCaseContextController', () => {
  beforeEach(() => resetCaseInvalidationForTests())

  it('drops late Fact A response after rapid switch to Habit B', async () => {
    const reqA = deferred<CursorPage<CaseSummary>>()
    const reqB = deferred<CursorPage<CaseSummary>>()
    let calls = 0
    const list = vi.fn().mockImplementation((_kind, _id, _params, signal?: AbortSignal) => {
      calls += 1
      if (calls === 1) {
        signal?.addEventListener('abort', () => reqA.reject(new ApiError({ status: 0, code: 'network_error', message: 'aborted' })))
        return reqA.promise
      }
      return reqB.promise
    })

    const ctrl = new KnowledgeCaseContextController('fact', factA, {
      api: { list, link: vi.fn(), unlink: vi.fn() },
    })
    ctrl.start()
    expect(ctrl.getState().targetKey).toBe(`fact:${factA}`)

    // Rapid switch Fact A -> Habit B before Fact A settles
    ctrl.setTarget('habit', habitB)
    expect(ctrl.getState().targetKey).toBe(`habit:${habitB}`)
    expect(ctrl.getState().items).toEqual([])
    expect(ctrl.getState().status).toBe('loading')

    // Habit B resolves first, then Fact A attempts to settle late
    reqB.resolve({ items: [makeSummary(case2, 'Habit B case')], next_cursor: null })
    await Promise.resolve()
    await Promise.resolve()

    reqA.resolve({ items: [makeSummary(case1, 'Fact A stale case')], next_cursor: null })
    await Promise.resolve()
    await Promise.resolve()

    expect(ctrl.getState().targetKey).toBe(`habit:${habitB}`)
    expect(ctrl.getState().status).toBe('ready')
    expect(ctrl.getState().items.map((c) => c.id)).toEqual([case2])
    ctrl.dispose()
  })

  it('isolates context timeout/500 with independent retry and clears old summaries on 401/403', async () => {
    const list = vi.fn()
      .mockResolvedValueOnce({ items: [makeSummary(case1, 'Initial')], next_cursor: 'cur-2' })
      .mockRejectedValueOnce(new ApiError({ status: 500, code: 'http_500', message: 'boom' }))
      .mockResolvedValueOnce({ items: [makeSummary(case2, 'Recovered')], next_cursor: null })
      .mockRejectedValueOnce(new ApiError({ status: 403, code: 'forbidden', message: 'denied' }))

    const ctrl = new KnowledgeCaseContextController('fact', factA, {
      api: { list, link: vi.fn(), unlink: vi.fn() },
    })
    ctrl.start()
    await vi.waitFor(() => expect(ctrl.getState().status).toBe('ready'))

    // Paginate fails -> preserves loaded items and exposes loadMoreError
    await ctrl.loadMore()
    expect(ctrl.getState().items.map((c) => c.id)).toEqual([case1])
    expect(ctrl.getState().loadMoreError?.status).toBe(500)

    // Retry reloads cleanly
    await ctrl.reload()
    expect(ctrl.getState().status).toBe('ready')
    expect(ctrl.getState().items.map((c) => c.id)).toEqual([case2])

    // 403 immediately clears old summaries so nothing leaks
    await ctrl.reload()
    expect(ctrl.getState().unauthorized).toBe(true)
    expect(ctrl.getState().items).toEqual([])
    ctrl.dispose()
  })

  it('deduplicates paginated items, enforces archived canLink=false while allowing unlink, and reacts to invalidation', async () => {
    const list = vi.fn()
      .mockResolvedValueOnce({ items: [makeSummary(case1, 'C1'), makeSummary(case2, 'C2', true)], next_cursor: 'p2' })
      .mockResolvedValueOnce({ items: [makeSummary(case2, 'C2 dup', true), makeSummary(case3, 'C3')], next_cursor: null })
      .mockResolvedValueOnce({ items: [makeSummary(case1, 'C1 updated')], next_cursor: null })
    const link = vi.fn().mockResolvedValue({ id: 'edge', changed: true })
    const unlink = vi.fn().mockResolvedValue({ changed: true })

    const ctrl = new KnowledgeCaseContextController('habit', habitB, {
      archived: true,
      api: { list, link, unlink },
    })
    ctrl.start()
    await vi.waitFor(() => expect(ctrl.getState().status).toBe('ready'))

    // Pagination deduplicates case2
    await ctrl.loadMore()
    expect(ctrl.getState().items.map((c) => c.id)).toEqual([case1, case2, case3])
    expect(ctrl.getState().nextCursor).toBeNull()

    // Archived knowledge blocks new link, allows unlink
    expect(ctrl.getState().canLink).toBe(false)
    expect(await ctrl.linkCase(case1)).toBe(false)
    expect(link).not.toHaveBeenCalled()

    expect(await ctrl.unlinkCase(case2)).toBe(true)
    expect(unlink).toHaveBeenCalledWith(case2, 'habit', habitB)

    // Cross-view invalidation reloads context
    invalidateCaseMutation(case1)
    await vi.waitFor(() => expect(ctrl.getState().items.map((c) => c.title)).toEqual(['C1 updated']))
    ctrl.dispose()
  })
})
