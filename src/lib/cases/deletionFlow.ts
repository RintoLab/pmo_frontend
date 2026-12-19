import type {
  CasePeerItem,
  DeletionImpact,
  DeletionImpactGroup,
  DeletionImpactPage,
  KnowledgePeerItem,
  PeerItem,
} from '@/api/cases'
import type { ApiError } from '@/api/errors'

export type DeletionPhase =
  | 'idle'
  | 'loading_impact'
  | 'preview_ready'
  | 'confirming'
  | 'submitting'
  | 'conflict'
  | 'unknown'
  | 'deleted'

export interface PeerGroupPagination<T extends PeerItem = PeerItem> {
  items: T[]
  nextCursor: string | null
  loading: boolean
  error: ApiError | null
}

export interface DeletionPeerPages {
  facts: PeerGroupPagination<KnowledgePeerItem>
  habits: PeerGroupPagination<KnowledgePeerItem>
  outbound_cases: PeerGroupPagination<CasePeerItem>
  inbound_cases: PeerGroupPagination<CasePeerItem>
}

export interface DeletionFlowState {
  phase: DeletionPhase
  sessionId: number
  targetId: string | null
  expectedSeq: number | null
  impact: DeletionImpact | null
  peerPages: DeletionPeerPages | null
  suffixInput: string
  error: ApiError | null
  /** Distinguishes version/group drift vs missing target vs auth denial for messaging. */
  resetReason:
    | null
    | 'cancelled'
    | 'target_changed'
    | 'version_changed'
    | 'group_mismatch'
    | 'not_found'
    | 'unauthorized'
    | 'contended'
}

export function createDeletionFlowState(sessionId = 0): DeletionFlowState {
  return {
    phase: 'idle',
    sessionId,
    targetId: null,
    expectedSeq: null,
    impact: null,
    peerPages: null,
    suffixInput: '',
    error: null,
    resetReason: null,
  }
}

/** Exact local 8-character tail match (case-insensitive, never length-only). */
export function expectedDeletionSuffix(targetId: string): string {
  return targetId.slice(-8).toLowerCase()
}

export function matchesDeletionSuffix(input: string, targetId: string | null): boolean {
  if (!targetId || targetId.length < 8) return false
  const normalized = input.trim().toLowerCase()
  return normalized.length === 8 && normalized === expectedDeletionSuffix(targetId)
}

function initPeerPages(impact: DeletionImpact): DeletionPeerPages {
  return {
    facts: {
      items: impact.peers.facts.items,
      nextCursor: impact.peers.facts.next_cursor,
      loading: false,
      error: null,
    },
    habits: {
      items: impact.peers.habits.items,
      nextCursor: impact.peers.habits.next_cursor,
      loading: false,
      error: null,
    },
    outbound_cases: {
      items: impact.peers.outbound_cases.items,
      nextCursor: impact.peers.outbound_cases.next_cursor,
      loading: false,
      error: null,
    },
    inbound_cases: {
      items: impact.peers.inbound_cases.items,
      nextCursor: impact.peers.inbound_cases.next_cursor,
      loading: false,
      error: null,
    },
  }
}

export function openDeletionSession(
  prev: DeletionFlowState,
  targetId: string,
): DeletionFlowState {
  return {
    phase: 'loading_impact',
    sessionId: prev.sessionId + 1,
    targetId,
    expectedSeq: null,
    impact: null,
    peerPages: null,
    suffixInput: '',
    error: null,
    resetReason: null,
  }
}

export function receiveDeletionImpact(
  state: DeletionFlowState,
  sessionId: number,
  impact: DeletionImpact,
): DeletionFlowState {
  if (
    state.phase !== 'loading_impact' ||
    state.sessionId !== sessionId ||
    state.targetId !== impact.case.id
  ) {
    return state
  }
  return {
    ...state,
    phase: 'preview_ready',
    expectedSeq: impact.case.seq,
    impact,
    peerPages: initPeerPages(impact),
    suffixInput: '',
    error: null,
    resetReason: null,
  }
}

export function failDeletionImpact(
  state: DeletionFlowState,
  sessionId: number,
  error: ApiError,
): DeletionFlowState {
  if (state.sessionId !== sessionId) return state
  if (error.status === 401 || error.status === 403) {
    return invalidateDeletionSession(state, 'unauthorized', error)
  }
  if (error.status === 404) {
    return invalidateDeletionSession(state, 'not_found', error)
  }
  return {
    ...state,
    phase: 'loading_impact',
    expectedSeq: null,
    impact: null,
    peerPages: null,
    suffixInput: '',
    error,
  }
}

export function startLoadingImpactPeers(
  state: DeletionFlowState,
  sessionId: number,
  group: DeletionImpactGroup,
): DeletionFlowState {
  if (
    state.phase !== 'preview_ready' ||
    state.sessionId !== sessionId ||
    !state.peerPages
  ) {
    return state
  }
  const current = state.peerPages[group]
  return {
    ...state,
    peerPages: {
      ...state.peerPages,
      [group]: { ...current, loading: true, error: null },
    } as DeletionPeerPages,
  }
}

export function receiveImpactPeersPage(
  state: DeletionFlowState,
  sessionId: number,
  requestedGroup: DeletionImpactGroup,
  page: DeletionImpactPage,
): DeletionFlowState {
  if (
    state.phase !== 'preview_ready' ||
    state.sessionId !== sessionId ||
    !state.peerPages ||
    state.expectedSeq === null
  ) {
    return state
  }
  // Same-generation + same-group guard: mismatch blocks proceeding and clears confirmation.
  if (page.group !== requestedGroup) {
    return enterDeletionConflict(state, 'group_mismatch', null)
  }
  if (page.seq !== state.expectedSeq) {
    return enterDeletionConflict(state, 'version_changed', null)
  }
  const current = state.peerPages[requestedGroup]
  const seen = new Set(current.items.map((item) => item.edge_id))
  const merged = [...current.items]
  for (const item of page.items) {
    if (!seen.has(item.edge_id)) {
      seen.add(item.edge_id)
      merged.push(item as never)
    }
  }
  return {
    ...state,
    peerPages: {
      ...state.peerPages,
      [requestedGroup]: {
        items: merged,
        nextCursor: page.next_cursor,
        loading: false,
        error: null,
      },
    } as DeletionPeerPages,
  }
}

export function failImpactPeersPage(
  state: DeletionFlowState,
  sessionId: number,
  group: DeletionImpactGroup,
  error: ApiError,
): DeletionFlowState {
  if (state.sessionId !== sessionId || !state.peerPages) return state
  if (error.status === 401 || error.status === 403) {
    return invalidateDeletionSession(state, 'unauthorized', error)
  }
  if (error.status === 404) {
    return invalidateDeletionSession(state, 'not_found', error)
  }
  if (error.status === 409) {
    return enterDeletionConflict(state, 'version_changed', error)
  }
  const current = state.peerPages[group]
  return {
    ...state,
    peerPages: {
      ...state.peerPages,
      [group]: { ...current, loading: false, error },
    } as DeletionPeerPages,
  }
}

export function canProceedToConfirm(state: DeletionFlowState): boolean {
  if (
    state.phase !== 'preview_ready' ||
    !state.targetId ||
    state.expectedSeq === null ||
    !state.impact ||
    !state.peerPages ||
    state.impact.case.id !== state.targetId ||
    state.impact.case.seq !== state.expectedSeq
  ) {
    return false
  }
  const groups = Object.values(state.peerPages) as PeerGroupPagination[]
  return groups.every((group) => !group.loading && group.error === null)
}

/** Step 1 -> Step 2 transition: purely local, zero network writes. */
export function proceedToConfirm(
  state: DeletionFlowState,
  sessionId: number,
): DeletionFlowState {
  if (state.sessionId !== sessionId || !canProceedToConfirm(state)) {
    return state
  }
  return {
    ...state,
    phase: 'confirming',
    suffixInput: '',
    error: null,
  }
}

export function updateDeletionSuffixInput(
  state: DeletionFlowState,
  value: string,
): DeletionFlowState {
  if (state.phase !== 'confirming') return state
  return { ...state, suffixInput: value }
}

export function canSubmitDeletion(state: DeletionFlowState): boolean {
  return (
    state.phase === 'confirming' &&
    state.targetId !== null &&
    state.expectedSeq !== null &&
    state.impact !== null &&
    state.impact.case.id === state.targetId &&
    state.impact.case.seq === state.expectedSeq &&
    matchesDeletionSuffix(state.suffixInput, state.targetId)
  )
}

export function beginDeletionSubmit(
  state: DeletionFlowState,
  sessionId: number,
): DeletionFlowState {
  if (state.sessionId !== sessionId || !canSubmitDeletion(state)) {
    return state
  }
  return {
    ...state,
    phase: 'submitting',
    error: null,
  }
}

export function onDeletionSucceeded(
  state: DeletionFlowState,
  sessionId: number,
): DeletionFlowState {
  if (state.sessionId !== sessionId || state.phase !== 'submitting') return state
  return {
    phase: 'deleted',
    sessionId: state.sessionId + 1,
    targetId: state.targetId,
    expectedSeq: null,
    impact: null,
    peerPages: null,
    suffixInput: '',
    error: null,
    resetReason: null,
  }
}

export function onDeletionFailed(
  state: DeletionFlowState,
  sessionId: number,
  error: ApiError,
): DeletionFlowState {
  if (state.sessionId !== sessionId || state.phase !== 'submitting') return state
  if (error.status === 401 || error.status === 403) {
    return invalidateDeletionSession(state, 'unauthorized', error)
  }
  if (error.status === 404) {
    return invalidateDeletionSession(state, 'not_found', error)
  }
  if (error.status === 409) {
    const reason = error.code === 'case_delete_contended' ? 'contended' : 'version_changed'
    return enterDeletionConflict(state, reason, error)
  }
  if (error.status === 422) {
    return enterDeletionConflict(state, 'version_changed', error)
  }
  // Network/timeout/5xx/invalid_response: outcome unknown, never auto-retry DELETE.
  return {
    ...state,
    phase: 'unknown',
    sessionId: state.sessionId + 1,
    expectedSeq: null,
    impact: null,
    peerPages: null,
    suffixInput: '',
    error,
    resetReason: null,
  }
}

export function enterDeletionConflict(
  state: DeletionFlowState,
  reason: 'version_changed' | 'group_mismatch' | 'contended',
  error: ApiError | null,
): DeletionFlowState {
  return {
    phase: 'conflict',
    sessionId: state.sessionId + 1,
    targetId: state.targetId,
    expectedSeq: null,
    impact: null,
    peerPages: null,
    suffixInput: '',
    error,
    resetReason: reason,
  }
}

/**
 * Destroy all confirmation progress, impact snapshot, and typed suffix immediately.
 * Increments `sessionId` so any late response from the old session is discarded.
 */
export function invalidateDeletionSession(
  state: DeletionFlowState,
  reason: NonNullable<DeletionFlowState['resetReason']>,
  error: ApiError | null = null,
): DeletionFlowState {
  return {
    phase: 'idle',
    sessionId: state.sessionId + 1,
    targetId: null,
    expectedSeq: null,
    impact: null,
    peerPages: null,
    suffixInput: '',
    error,
    resetReason: reason,
  }
}

/**
 * Observe a newer live detail `seq` while the dialog is open:
 * immediately clear confirmation state and require re-preview.
 */
export function syncDeletionWithLiveCase(
  state: DeletionFlowState,
  liveId: string | null,
  liveSeq: number | null,
): DeletionFlowState {
  if (state.phase === 'idle' || state.phase === 'deleted' || state.phase === 'submitting') {
    return state
  }
  if (!liveId || (state.targetId && state.targetId !== liveId)) {
    return invalidateDeletionSession(state, 'target_changed')
  }
  if (state.expectedSeq !== null && liveSeq !== null && liveSeq !== state.expectedSeq) {
    return enterDeletionConflict(state, 'version_changed', null)
  }
  return state
}
