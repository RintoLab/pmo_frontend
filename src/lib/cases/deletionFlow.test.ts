import { describe, expect, it } from 'vitest'
import type { DeletionImpact } from '@/api/cases'
import { ApiError } from '@/api/errors'
import {
  beginDeletionSubmit,
  canProceedToConfirm,
  canSubmitDeletion,
  createDeletionFlowState,
  failImpactPeersPage,
  invalidateDeletionSession,
  matchesDeletionSuffix,
  onDeletionFailed,
  onDeletionSucceeded,
  openDeletionSession,
  proceedToConfirm,
  receiveDeletionImpact,
  receiveImpactPeersPage,
  startLoadingImpactPeers,
  syncDeletionWithLiveCase,
  updateDeletionSuffixInput,
} from './deletionFlow'

const id1 = '01a28e00-0000-7000-8000-1234abcd5678'
const id2 = '01a28e00-0000-7000-8000-9999ffff0000'
const edge1 = '01a28e00-0000-7000-8000-0000000000a1'

const impactFixture: DeletionImpact = {
  case: { id: id1, title: 'Case 1', decision: 'Decided', pending_delete: null, seq: 5 },
  counts: { facts: 1, habits: 0, outbound_cases: 0, inbound_cases: 0, labels: 1 },
  peers: {
    facts: {
      items: [{
        edge_id: edge1,
        target_id: id2,
        target_kind: 'fact',
        display_title: 'Fact 1',
        excerpt: 'Excerpt',
        archived: false,
        created_at: '2026-12-19T12:00:00Z',
      }],
      next_cursor: 'c2',
    },
    habits: { items: [], next_cursor: null },
    outbound_cases: { items: [], next_cursor: null },
    inbound_cases: { items: [], next_cursor: null },
  },
}

describe('deletionFlow two-step state machine', () => {
  it('requires exact local 8-character tail match (never length-only)', () => {
    expect(matchesDeletionSuffix('abcd5678', id1)).toBe(true)
    expect(matchesDeletionSuffix('  ABCD5678 ', id1)).toBe(true)
    expect(matchesDeletionSuffix('bcd5678', id1)).toBe(false)
    expect(matchesDeletionSuffix('abcd5679', id1)).toBe(false)
    expect(matchesDeletionSuffix('', id1)).toBe(false)
  })

  it('rejects stale response when cancelled and reopened for the same ID', () => {
    const s1 = openDeletionSession(createDeletionFlowState(), id1)
    const cancelled = invalidateDeletionSession(s1, 'cancelled')
    const s2 = openDeletionSession(cancelled, id1)
    expect(s2.sessionId).toBeGreaterThan(s1.sessionId)

    // Late impact response from s1 must not advance s2
    const afterLate = receiveDeletionImpact(s2, s1.sessionId, impactFixture)
    expect(afterLate.phase).toBe('loading_impact')
    expect(afterLate.impact).toBeNull()

    // Matching session response advances cleanly
    const ready = receiveDeletionImpact(s2, s2.sessionId, impactFixture)
    expect(ready.phase).toBe('preview_ready')
    expect(canProceedToConfirm(ready)).toBe(true)
  })

  it('blocks proceeding on same-seq wrong group, cross-seq peer page, or failed peer load', () => {
    const opened = openDeletionSession(createDeletionFlowState(), id1)
    const ready = receiveDeletionImpact(opened, opened.sessionId, impactFixture)

    // Loading blocks proceeding
    const loadingPeers = startLoadingImpactPeers(ready, opened.sessionId, 'facts')
    expect(canProceedToConfirm(loadingPeers)).toBe(false)

    // Same seq but wrong group returned -> conflict, cannot continue
    const wrongGroup = receiveImpactPeersPage(loadingPeers, opened.sessionId, 'facts', {
      seq: 5,
      group: 'habits',
      items: [],
      next_cursor: null,
    })
    expect(wrongGroup.phase).toBe('conflict')
    expect(wrongGroup.resetReason).toBe('group_mismatch')
    expect(canProceedToConfirm(wrongGroup)).toBe(false)

    // Cross-seq peer page -> conflict
    const crossSeq = receiveImpactPeersPage(loadingPeers, opened.sessionId, 'facts', {
      seq: 6,
      group: 'facts',
      items: [],
      next_cursor: null,
    })
    expect(crossSeq.phase).toBe('conflict')
    expect(crossSeq.resetReason).toBe('version_changed')

    // Peer load failure blocks proceeding until retried
    const failedPeers = failImpactPeersPage(
      loadingPeers,
      opened.sessionId,
      'facts',
      new ApiError({ status: 500, code: 'http_500', message: 'fail' }),
    )
    expect(canProceedToConfirm(failedPeers)).toBe(false)
  })

  it('clears confirmation and suffix on liveSeq change, target switch, 409 contended, or unknown timeout', () => {
    const opened = openDeletionSession(createDeletionFlowState(), id1)
    const ready = receiveDeletionImpact(opened, opened.sessionId, impactFixture)
    let confirming = proceedToConfirm(ready, opened.sessionId)
    confirming = updateDeletionSuffixInput(confirming, 'abcd5678')
    expect(canSubmitDeletion(confirming)).toBe(true)

    // Live seq change clears suffix and enters conflict
    const drifted = syncDeletionWithLiveCase(confirming, id1, 6)
    expect(drifted.phase).toBe('conflict')
    expect(drifted.suffixInput).toBe('')
    expect(canSubmitDeletion(drifted)).toBe(false)

    // Target switch destroys everything
    const switched = syncDeletionWithLiveCase(confirming, id2, 1)
    expect(switched.phase).toBe('idle')
    expect(switched.suffixInput).toBe('')
    expect(switched.impact).toBeNull()

    // Submit -> 409 case_delete_contended -> conflict with empty suffix
    const submitting = beginDeletionSubmit(confirming, confirming.sessionId)
    expect(submitting.phase).toBe('submitting')
    const contended = onDeletionFailed(
      submitting,
      submitting.sessionId,
      new ApiError({ status: 409, code: 'case_delete_contended', message: 'contended' }),
    )
    expect(contended.phase).toBe('conflict')
    expect(contended.resetReason).toBe('contended')
    expect(contended.suffixInput).toBe('')

    // Submit -> network timeout -> unknown (clears suffix, advances sessionId)
    const unknown = onDeletionFailed(
      submitting,
      submitting.sessionId,
      new ApiError({ status: 0, code: 'network_error', message: 'lost' }),
    )
    expect(unknown.phase).toBe('unknown')
    expect(unknown.suffixInput).toBe('')

    // Submit -> 204 -> deleted
    const deleted = onDeletionSucceeded(submitting, submitting.sessionId)
    expect(deleted.phase).toBe('deleted')
  })
})
