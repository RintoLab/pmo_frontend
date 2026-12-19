import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CaseDetail, CaseSummary, DeletionImpact } from '@/api/cases'
import { ApiError } from '@/api/errors'
import {
  getCaseInvalidationVersion,
  resetCaseInvalidationForTests,
} from '@/hooks/useCaseInvalidation'
import { CaseDeletionController } from './useCaseDeletion'
import { CaseDetailController } from './useCaseDetail'
import { CaseFormController } from './useCaseForm'
import { CaseListController, readCaseListFilters, writeCaseListFilters } from './useCaseList'

const case1 = '01a28e00-0000-7000-8000-1111abcd2222'
const case2 = '01a28e00-0000-7000-8000-3333ef445566'
const fact1 = '01a28e00-0000-7000-8000-0000000000f1'
const actor1 = '01a28e00-0000-7000-8000-0000000000a1'
const edge1 = '01a28e00-0000-7000-8000-0000000000e1'

const detail1: CaseDetail = {
  id: case1,
  title: 'Original decision',
  conditions: 'Legacy v1 clients active',
  options: ['Drop v1', 'Keep v1'],
  decision: 'Keep v1',
  rationale: 'Avoids breakage',
  decided_by: {
    mode: 'human',
    people: [{ kind: 'human', label: 'Kenton', actor_id: actor1 }],
    basis: { source_index: 1, note: 'Confirmed in chat' },
  },
  sources: [{ kind: 'chat', locator: 'chat:1', version: 'msg-1' }],
  seq: 7,
  created_at: '2026-12-19T12:00:00Z',
  created_by: actor1,
  channel: 'web',
  pending_delete: { actor_id: actor1, channel: 'mcp', at: '2026-12-19T13:00:00Z' },
  last_edit: null,
  label_ids: [],
  has_more_labels: false,
}

const summary1: CaseSummary = {
  id: case1,
  title: detail1.title,
  pending_delete: true,
  conditions: detail1.conditions,
  decision: detail1.decision,
  rationale: detail1.rationale,
  truncated_fields: [],
}

function makeImpact(hasLinks: boolean, pendingDelete: boolean): DeletionImpact {
  return {
    case: {
      id: case1,
      title: detail1.title,
      decision: detail1.decision,
      pending_delete: pendingDelete ? detail1.pending_delete : null,
      seq: 7,
    },
    counts: {
      facts: hasLinks ? 2 : 0,
      habits: 0,
      outbound_cases: 0,
      inbound_cases: 0,
      labels: hasLinks ? 1 : 0,
    },
    peers: {
      facts: {
        items: hasLinks ? [{
          edge_id: edge1,
          target_id: fact1,
          target_kind: 'fact',
          display_title: 'Fact 1',
          excerpt: 'Fact excerpt',
          archived: false,
          created_at: '2026-12-19T12:00:00Z',
        }] : [],
        next_cursor: hasLinks ? 'cur-2' : null,
      },
      habits: { items: [], next_cursor: null },
      outbound_cases: { items: [], next_cursor: null },
      inbound_cases: { items: [], next_cursor: null },
    },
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

beforeEach(() => resetCaseInvalidationForTests())

describe('CaseListController', () => {
  it('syncs URL filters cleanly, routes empty q to listCases, non-empty q to searchCases, and clears on 403', async () => {
    const encoded = writeCaseListFilters({ q: '  api ', pendingDelete: true, labelIds: [], labelMatch: 'any' })
    expect(encoded.get('q')).toBe('api')
    expect(encoded.get('label_match')).toBeNull()
    expect(readCaseListFilters(encoded)).toEqual({
      q: 'api',
      pendingDelete: true,
      labelIds: [],
      labelMatch: 'all',
    })

    const listCases = vi.fn().mockResolvedValueOnce({ items: [summary1], next_cursor: null })
    const searchCases = vi.fn().mockRejectedValueOnce(new ApiError({ status: 403, code: 'forbidden', message: 'no' }))

    const ctrl = new CaseListController(
      { q: '', pendingDelete: undefined, labelIds: [], labelMatch: 'all' },
      { listCases, searchCases },
    )
    ctrl.start()
    await vi.waitFor(() => expect(ctrl.getState().status).toBe('ready'))
    expect(listCases).toHaveBeenCalledTimes(1)
    expect(searchCases).not.toHaveBeenCalled()

    ctrl.setFilters({ q: 'legacy', pendingDelete: undefined, labelIds: [], labelMatch: 'all' })
    await vi.waitFor(() => expect(ctrl.getState().unauthorized).toBe(true))
    expect(ctrl.getState().items).toEqual([])
    ctrl.dispose()
  })
})

describe('CaseDetailController', () => {
  it('handles unvoid 409 without auto-retrying with new seq, handles 404 as not_found, and invalidates both ends on Case link', async () => {
    const getCase = vi.fn()
      .mockResolvedValueOnce(detail1)
      .mockResolvedValue({ ...detail1, seq: 9 })
    const listCaseLinks = vi.fn().mockResolvedValue({ items: [], next_cursor: null })
    const unvoidCase = vi.fn()
      .mockRejectedValueOnce(new ApiError({ status: 409, code: 'case_seq_conflict', message: 'stale' }))
      .mockRejectedValueOnce(new ApiError({ status: 404, code: 'not_found', message: 'deleted' }))
    const linkCase = vi.fn().mockResolvedValue({ id: edge1, changed: true })

    const ctrl = new CaseDetailController(case1, {
      getCase,
      listCaseEdits: vi.fn().mockResolvedValue({ items: [], next_cursor: null }),
      listCaseLinks,
      voidCase: vi.fn().mockResolvedValue({ id: case1, changed: false }),
      unvoidCase,
      linkKnowledge: vi.fn(),
      unlinkKnowledge: vi.fn(),
      linkCase,
      unlinkCase: vi.fn(),
    })

    ctrl.start()
    await vi.waitFor(() => expect(ctrl.getState().status).toBe('ready'))

    // 409 on unvoid -> records conflict, reloads fresh seq 9, NEVER auto-retries unvoidCase
    await ctrl.clearPendingDelete()
    expect(unvoidCase).toHaveBeenCalledTimes(1)
    expect(unvoidCase).toHaveBeenCalledWith(case1, 7)
    expect(ctrl.getState().feedback?.kind).toBe('conflict')
    expect(ctrl.getState().detail?.seq).toBe(9)

    // Case <-> Case link bumps invalidation on BOTH case1 and case2
    const before2 = getCaseInvalidationVersion(case2)
    expect(await ctrl.addCaseLink(case2, 'replaces')).toBe(true)
    expect(getCaseInvalidationVersion(case2)).toBe(before2 + 1)

    // 404 on unvoid -> marks not_found, NEVER claims unvoided
    await ctrl.clearPendingDelete()
    expect(ctrl.getState().status).toBe('not_found')
    expect(ctrl.getState().detail).toBeNull()
    ctrl.dispose()
  })
})

describe('CaseFormController', () => {
  it('reuses request_id on timeout, regenerates after 422, and retries only failed links without re-posting POST /cases', async () => {
    let idSeq = 0
    const gen = () => `01a28e00-0000-7000-8000-00000000009${++idSeq}`
    const registerCase = vi.fn()
      .mockRejectedValueOnce(new ApiError({ status: 0, code: 'network_error', message: 'timeout' }))
      .mockRejectedValueOnce(new ApiError({ status: 422, code: 'validation_error', message: 'bad', fieldErrors: { 'sources.0.version': ['invalid'] } }))
      .mockResolvedValueOnce({ id: case1, seq: 1 })
    const linkKnowledge = vi.fn()
      .mockRejectedValueOnce(new ApiError({ status: 500, code: 'http_500', message: 'link err' }))
      .mockResolvedValueOnce({ id: edge1, changed: true })

    const form = new CaseFormController({
      generateId: gen,
      api: {
        registerCase,
        updateCase: vi.fn(),
        linkKnowledge,
        linkCase: vi.fn(),
        getCase: vi.fn(),
        listCaseEdits: vi.fn(),
      },
    })
    form.setDraft({
      title: detail1.title,
      conditions: detail1.conditions,
      options: detail1.options,
      decision: detail1.decision,
      rationale: detail1.rationale,
      decided_by: detail1.decided_by,
      sources: detail1.sources,
    })
    form.setPendingLinks([{ targetKind: 'fact', targetId: fact1 }])

    // 1st attempt: network timeout -> unknown_case
    await form.submit()
    expect(form.getState().registerState.phase).toBe('unknown_case')
    const firstReqId = registerCase.mock.calls[0][0].request_id

    // 2nd attempt (same payload): reuses exact request_id -> 422 clears it
    await form.submit()
    expect(registerCase.mock.calls[1][0].request_id).toBe(firstReqId)
    expect(form.getState().fieldErrors['sources.0.version']).toEqual(['invalid'])
    expect(form.getState().registerState.requestId).toBeNull()

    // 3rd attempt after 422: fresh request_id -> 201 created, link fails -> partial_link_failed
    const res = await form.submit()
    expect(res.caseId).toBe(case1)
    expect(registerCase.mock.calls[2][0].request_id).not.toBe(firstReqId)
    expect(form.getState().registerState.phase).toBe('partial_link_failed')

    // Retry failed link -> ONLY calls linkKnowledge, NEVER calls registerCase again
    const retryRes = await form.retryFailedLinks()
    expect(retryRes.ok).toBe(true)
    expect(registerCase).toHaveBeenCalledTimes(3)
    expect(linkKnowledge).toHaveBeenCalledTimes(2)
  })

  it('preserves user draft on correction 409 conflict and loads latest separately for comparison', async () => {
    const updateCase = vi.fn().mockRejectedValueOnce(
      new ApiError({ status: 409, code: 'case_seq_conflict', message: 'conflict' }),
    )
    const getCase = vi.fn().mockResolvedValueOnce({ ...detail1, seq: 8, title: 'Server newer title' })
    const listCaseEdits = vi.fn().mockResolvedValueOnce({ items: [], next_cursor: null })

    const form = new CaseFormController({
      initialDetail: detail1,
      api: {
        registerCase: vi.fn(),
        updateCase,
        linkKnowledge: vi.fn(),
        linkCase: vi.fn(),
        getCase,
        listCaseEdits,
      },
    })
    form.setDraft((prev) => ({ ...prev, title: 'My carefully edited title' }))
    form.setCorrectionNote('Clarify title')

    const result = await form.submit()
    expect(result.ok).toBe(false)
    expect(form.getState().editStatus).toBe('conflict_409')
    // User draft MUST NOT be overwritten
    expect(form.getState().draft.title).toBe('My carefully edited title')

    await form.readLatestForVerification()
    expect(form.getState().latestForComparison?.title).toBe('Server newer title')
    expect(form.getState().draft.title).toBe('My carefully edited title')
  })
})

describe('CaseDeletionController', () => {
  it.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ] as const)('completes two-step deletion (hasLinks=%s, pendingDelete=%s) with zero step-1 writes and exactly one DELETE', async (hasLinks, pendingDelete) => {
    const deleteGate = deferred<void>()
    const deleteCase = vi.fn().mockReturnValue(deleteGate.promise)
    const ctrl = new CaseDeletionController({
      getDeletionImpact: vi.fn().mockResolvedValue(makeImpact(hasLinks, pendingDelete)),
      listDeletionImpactPeers: vi.fn(),
      deleteCase,
      getCase: vi.fn(),
    })

    await ctrl.open(case1)
    expect(ctrl.getState().phase).toBe('preview_ready')
    expect(deleteCase).not.toHaveBeenCalled()

    // Step 1 confirmation: zero writes
    ctrl.confirmImpact()
    expect(ctrl.getState().phase).toBe('confirming')
    expect(deleteCase).not.toHaveBeenCalled()

    // Wrong suffix cannot submit
    ctrl.setSuffixInput('00000000')
    expect(ctrl.getState().canSubmit).toBe(false)
    expect(await ctrl.submitDelete()).toBe(false)
    expect(deleteCase).not.toHaveBeenCalled()

    // Exact 8-char tail + concurrent double submit -> sends exactly ONE DELETE with expected_seq only
    ctrl.setSuffixInput('abcd2222')
    expect(ctrl.getState().canSubmit).toBe(true)
    const p1 = ctrl.submitDelete()
    const p2 = ctrl.submitDelete()
    deleteGate.resolve(undefined)
    const [r1, r2] = await Promise.all([p1, p2])
    expect([r1, r2]).toEqual([true, false])
    expect(deleteCase).toHaveBeenCalledExactlyOnceWith(case1, 7)
    expect(ctrl.getState().phase).toBe('deleted')
    ctrl.dispose()
  })

  it('blocks stale response on same-ID cancel/reopen, wrong-group peer page, and handles timeout read-back without auto-resending DELETE', async () => {
    const firstImpact = deferred<DeletionImpact>()
    const secondImpact = deferred<DeletionImpact>()
    let openCount = 0
    const getDeletionImpact = vi.fn().mockImplementation(() => {
      openCount += 1
      return openCount === 1 ? firstImpact.promise : secondImpact.promise
    })
    const listDeletionImpactPeers = vi.fn().mockResolvedValueOnce({
      seq: 7,
      group: 'habits', // Wrong group for requested 'facts' at same seq!
      items: [],
      next_cursor: null,
    })
    const deleteCase = vi.fn().mockRejectedValueOnce(
      new ApiError({ status: 0, code: 'network_error', message: 'lost connection' }),
    )
    const getCase = vi.fn().mockRejectedValueOnce(
      new ApiError({ status: 404, code: 'not_found', message: 'gone' }),
    )

    const ctrl = new CaseDeletionController({
      getDeletionImpact,
      listDeletionImpactPeers,
      deleteCase,
      getCase,
    })

    // Open #1 -> cancel -> reopen #2 for SAME ID
    const pOpen1 = ctrl.open(case1)
    ctrl.cancel()
    const pOpen2 = ctrl.open(case1)

    // Late impact from #1 arrives first -> MUST NOT advance #2
    firstImpact.resolve(makeImpact(true, false))
    await pOpen1
    expect(ctrl.getState().phase).toBe('loading_impact')

    // #2 arrives -> preview ready
    secondImpact.resolve(makeImpact(true, false))
    await pOpen2
    expect(ctrl.getState().phase).toBe('preview_ready')

    // Peer page returns same seq (7) but wrong group ('habits' != 'facts') -> conflict!
    await ctrl.loadMorePeers('facts')
    expect(ctrl.getState().phase).toBe('conflict')
    expect(ctrl.getState().resetReason).toBe('group_mismatch')
    expect(ctrl.getState().canProceed).toBe(false)

    // Reopen cleanly, confirm, submit -> network disconnect -> unknown, NEVER auto-resends DELETE
    getDeletionImpact.mockResolvedValueOnce(makeImpact(false, false))
    await ctrl.open(case1)
    ctrl.confirmImpact()
    ctrl.setSuffixInput('abcd2222')
    expect(await ctrl.submitDelete()).toBe(false)
    expect(ctrl.getState().phase).toBe('unknown')
    expect(deleteCase).toHaveBeenCalledTimes(1)

    // Read-only verification finds 404 -> unavailable_404 (not 'deleted' claim)
    await ctrl.verifyUnknownOutcome()
    expect(ctrl.getState().phase).toBe('unknown')
    expect(ctrl.getState().unknownCheck).toEqual({ status: 'unavailable_404' })
    expect(deleteCase).toHaveBeenCalledTimes(1)
    ctrl.dispose()
  })
})
