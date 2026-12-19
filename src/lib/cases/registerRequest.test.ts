import { describe, expect, it } from 'vitest'
import type { CaseEditablePayload } from '@/api/cases'
import { ApiError } from '@/api/errors'
import {
  createRegisterRequestState,
  markRegisterFormEdited,
  onRegisterConflict,
  onRegisterCreated,
  onRegisterLinksSettled,
  onRegisterUnknownOutcome,
  onRegisterValidationError,
  prepareRegisterSubmission,
  prepareRetryFailedLinks,
} from './registerRequest'

const payloadA: CaseEditablePayload = {
  title: 'Use flat dot-path validation keys',
  conditions: 'Nested form arrays need field mapping',
  options: ['Nested map', 'Flat dot-path'],
  decision: 'Flat dot-path',
  rationale: 'Compatible with existing ApiError parser',
  decided_by: {
    mode: 'human',
    people: [{ kind: 'human', label: 'Kenton', actor_id: null }],
    basis: { source_index: 1, note: 'Confirmed' },
  },
  sources: [{ kind: 'chat', locator: 'chat:1', version: 'msg-1' }],
}

const payloadB: CaseEditablePayload = { ...payloadA, title: 'Updated title after edit' }
const link1 = { targetKind: 'fact' as const, targetId: '01a28e00-0000-7000-8000-000000000001' }
const link2 = { targetKind: 'case' as const, targetId: '01a28e00-0000-7000-8000-000000000002', kind: 'replaces' as const }

describe('registerRequest idempotency state machine', () => {
  it('reuses request_id on unknown outcome for identical payload, and allocates a fresh one after edit or 422', () => {
    let seq = 0
    const nextId = () => `01a28e00-0000-7000-8000-00000000000${++seq}`

    let state = createRegisterRequestState()
    const first = prepareRegisterSubmission(state, payloadA, [link1], nextId)
    expect(first.reused).toBe(false)
    expect(first.requestId).toBe('01a28e00-0000-7000-8000-000000000001')

    // Network timeout -> unknown outcome preserves request_id
    state = onRegisterUnknownOutcome(first.state, new ApiError({ status: 0, code: 'network_error', message: 'timeout' }))
    const retrySame = prepareRegisterSubmission(state, payloadA, [link1], nextId)
    expect(retrySame.reused).toBe(true)
    expect(retrySame.requestId).toBe(first.requestId)

    // Payload modified -> must generate a new request_id
    state = onRegisterUnknownOutcome(retrySame.state, new ApiError({ status: 503, code: 'http_503', message: 'down' }))
    const retryEdited = prepareRegisterSubmission(state, payloadB, [link1], nextId)
    expect(retryEdited.reused).toBe(false)
    expect(retryEdited.requestId).toBe('01a28e00-0000-7000-8000-000000000002')

    // 422 clears request_id so next submit always gets a new one
    state = onRegisterValidationError(retryEdited.state, new ApiError({ status: 422, code: 'validation_error', message: 'bad' }))
    expect(state.requestId).toBeNull()
    const after422 = prepareRegisterSubmission(state, payloadB, [], nextId)
    expect(after422.reused).toBe(false)
    expect(after422.requestId).toBe('01a28e00-0000-7000-8000-000000000003')

    // Explicit edit clears unknown state; 409 holds conflict without silent swap
    state = onRegisterConflict(after422.state, new ApiError({ status: 409, code: 'request_id_conflict', message: 'conflict' }))
    expect(state.phase).toBe('conflict_409')
    state = markRegisterFormEdited(state)
    expect(state.phase).toBe('editing')
    expect(state.requestId).toBeNull()
  })

  it('never allows re-posting POST /cases after 201 and retries only failed links', () => {
    const start = prepareRegisterSubmission(
      createRegisterRequestState(),
      payloadA,
      [link1, link2],
      () => '01a28e00-0000-7000-8000-000000000099',
    )
    let state = onRegisterCreated(start.state, {
      id: '01a28e00-0000-7000-8000-0000000000aa',
      seq: 1,
    })
    expect(state.phase).toBe('linking')
    expect(() => prepareRegisterSubmission(state, payloadA, [link1])).toThrow()

    const linkErr = new ApiError({ status: 500, code: 'http_500', message: 'boom' })
    state = onRegisterLinksSettled(state, [{ link: link2, error: linkErr }])
    expect(state.phase).toBe('partial_link_failed')
    expect(state.pendingLinks).toEqual([link2])

    state = prepareRetryFailedLinks(state)
    expect(state.phase).toBe('linking')
    expect(state.pendingLinks).toEqual([link2])

    state = onRegisterLinksSettled(state, [])
    expect(state.phase).toBe('done')
  })
})
