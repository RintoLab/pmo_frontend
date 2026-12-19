import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import {
  deleteCase,
  getCase,
  getDeletionImpact,
  listDeletionImpactPeers,
  type CaseDetail,
  type DeletionImpactGroup,
} from '@/api/cases'
import { ApiError } from '@/api/errors'
import { invalidateCaseDeleted } from '@/hooks/useCaseInvalidation'
import {
  beginDeletionSubmit,
  canProceedToConfirm,
  canSubmitDeletion,
  createDeletionFlowState,
  expectedDeletionSuffix,
  failDeletionImpact,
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
  type DeletionFlowState,
} from '@/lib/cases/deletionFlow'

export type UnknownOutcomeCheck =
  | null
  | { status: 'checking' }
  | { status: 'still_exists'; detail: CaseDetail }
  | { status: 'unavailable_404' }
  | { status: 'read_failed'; error: ApiError }

export interface CaseDeletionState extends DeletionFlowState {
  canProceed: boolean
  canSubmit: boolean
  expectedSuffix: string | null
  suffixMatched: boolean
  unknownCheck: UnknownOutcomeCheck
}

function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err
  return new ApiError({
    status: 0,
    code: 'unknown',
    message: err instanceof Error ? err.message : 'Unknown error',
  })
}

export interface CaseDeletionApi {
  getDeletionImpact: typeof getDeletionImpact
  listDeletionImpactPeers: typeof listDeletionImpactPeers
  deleteCase: typeof deleteCase
  getCase: typeof getCase
}

const defaultApi: CaseDeletionApi = {
  getDeletionImpact,
  listDeletionImpactPeers,
  deleteCase,
  getCase,
}

function deriveState(flow: DeletionFlowState, unknownCheck: UnknownOutcomeCheck): CaseDeletionState {
  return {
    ...flow,
    canProceed: canProceedToConfirm(flow),
    canSubmit: canSubmitDeletion(flow),
    expectedSuffix: flow.targetId ? expectedDeletionSuffix(flow.targetId) : null,
    suffixMatched: matchesDeletionSuffix(flow.suffixInput, flow.targetId),
    unknownCheck,
  }
}

export class CaseDeletionController {
  private flow: DeletionFlowState = createDeletionFlowState()
  private unknownCheck: UnknownOutcomeCheck = null
  private snapshot: CaseDeletionState = deriveState(this.flow, null)
  private listeners = new Set<() => void>()
  private previewAbort: AbortController | null = null
  private peerAborts = new Map<DeletionImpactGroup, AbortController>()
  private submittingLock = false
  private disposed = false
  private readonly api: CaseDeletionApi

  constructor(api: CaseDeletionApi = defaultApi) {
    this.api = api
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getState = (): CaseDeletionState => this.snapshot

  private commit(flow: DeletionFlowState, unknownCheck: UnknownOutcomeCheck = this.unknownCheck) {
    this.flow = flow
    this.unknownCheck = unknownCheck
    this.snapshot = deriveState(flow, unknownCheck)
    this.listeners.forEach((listener) => listener())
  }

  private abortAllReads() {
    this.previewAbort?.abort()
    this.previewAbort = null
    this.peerAborts.forEach((ctrl) => ctrl.abort())
    this.peerAborts.clear()
  }

  dispose(): void {
    this.disposed = true
    this.abortAllReads()
    this.listeners.clear()
  }

  /** Clicking "Delete" opens step 1 preview (GET only, zero writes). */
  async open(targetId: string): Promise<void> {
    if (this.disposed || this.submittingLock) return
    this.abortAllReads()
    const next = openDeletionSession(this.flow, targetId)
    const sessionId = next.sessionId
    this.commit(next, null)

    const controller = new AbortController()
    this.previewAbort = controller
    try {
      const impact = await this.api.getDeletionImpact(targetId, controller.signal)
      if (this.disposed || controller.signal.aborted || this.flow.sessionId !== sessionId) return
      this.commit(receiveDeletionImpact(this.flow, sessionId, impact))
    } catch (err) {
      if (this.disposed || controller.signal.aborted || this.flow.sessionId !== sessionId) return
      const apiErr = toApiError(err)
      if (apiErr.status === 404) {
        invalidateCaseDeleted(targetId)
      }
      this.commit(failDeletionImpact(this.flow, sessionId, apiErr))
    }
  }

  async loadMorePeers(group: DeletionImpactGroup): Promise<void> {
    if (this.disposed || this.submittingLock) return
    const { phase, sessionId, targetId, expectedSeq, peerPages } = this.flow
    if (phase !== 'preview_ready' || !targetId || expectedSeq === null || !peerPages) return
    const slice = peerPages[group]
    if (slice.loading || !slice.nextCursor) return

    this.peerAborts.get(group)?.abort()
    const controller = new AbortController()
    this.peerAborts.set(group, controller)

    this.commit(startLoadingImpactPeers(this.flow, sessionId, group))
    try {
      const page = await this.api.listDeletionImpactPeers(
        targetId,
        { group, expectedSeq, cursor: slice.nextCursor, limit: 20 },
        controller.signal,
      )
      if (this.disposed || controller.signal.aborted || this.flow.sessionId !== sessionId) return
      this.commit(receiveImpactPeersPage(this.flow, sessionId, group, page))
    } catch (err) {
      if (this.disposed || controller.signal.aborted || this.flow.sessionId !== sessionId) return
      const apiErr = toApiError(err)
      if (apiErr.status === 404) {
        invalidateCaseDeleted(targetId)
      }
      this.commit(failImpactPeersPage(this.flow, sessionId, group, apiErr))
    }
  }

  /** Step 1 explicit confirmation: purely local, zero network writes. */
  confirmImpact(): void {
    if (this.disposed || this.submittingLock) return
    this.commit(proceedToConfirm(this.flow, this.flow.sessionId))
  }

  /** Step 2 local tail input (memory-only, never persisted or transmitted). */
  setSuffixInput(value: string): void {
    if (this.disposed || this.submittingLock) return
    this.commit(updateDeletionSuffixInput(this.flow, value))
  }

  /** Cancel / close / Esc: immediately wipes snapshot, confirmation, suffix, and aborts reads. */
  cancel(): void {
    if (this.disposed || this.submittingLock) return
    this.abortAllReads()
    this.commit(invalidateDeletionSession(this.flow, 'cancelled'), null)
  }

  /** Observe live Case ID/seq changes from the parent detail view. */
  syncLiveCase(liveId: string | null, liveSeq: number | null): void {
    if (this.disposed) return
    const next = syncDeletionWithLiveCase(this.flow, liveId, liveSeq)
    if (next !== this.flow) {
      this.abortAllReads()
      this.commit(next, null)
    }
  }

  /**
   * Step 2 final delete: synchronous write lock + full 5-tuple invariant check.
   * Sends at most ONE `DELETE /cases/:id?expected_seq=N` (no suffix or confirmation token).
   */
  async submitDelete(): Promise<boolean> {
    if (this.disposed || this.submittingLock) return false
    const { sessionId, targetId, expectedSeq } = this.flow
    const next = beginDeletionSubmit(this.flow, sessionId)
    if (next === this.flow || !targetId || expectedSeq === null) return false

    this.submittingLock = true
    this.abortAllReads()
    this.commit(next, null)

    try {
      await this.api.deleteCase(targetId, expectedSeq)
      if (this.disposed) return true
      this.commit(onDeletionSucceeded(this.flow, sessionId), null)
      invalidateCaseDeleted(targetId)
      return true
    } catch (err) {
      if (this.disposed) return false
      const apiErr = toApiError(err)
      if (apiErr.status === 404) {
        invalidateCaseDeleted(targetId)
      }
      this.commit(onDeletionFailed(this.flow, sessionId, apiErr), null)
      return false
    } finally {
      this.submittingLock = false
    }
  }

  /**
   * Read-only outcome check after an unknown DELETE failure (timeout/disconnect/5xx).
   * Never auto-replays DELETE; never claims 404 proves this request succeeded.
   */
  async verifyUnknownOutcome(): Promise<void> {
    if (this.disposed || this.flow.phase !== 'unknown' || !this.flow.targetId) return
    const targetId = this.flow.targetId
    this.commit(this.flow, { status: 'checking' })
    try {
      const detail = await this.api.getCase(targetId)
      if (this.disposed) return
      this.commit(this.flow, { status: 'still_exists', detail })
    } catch (err) {
      if (this.disposed) return
      const apiErr = toApiError(err)
      if (apiErr.status === 404) {
        invalidateCaseDeleted(targetId)
        this.commit(this.flow, { status: 'unavailable_404' })
        return
      }
      this.commit(this.flow, { status: 'read_failed', error: apiErr })
    }
  }
}

export interface UseCaseDeletionResult extends CaseDeletionState {
  open: (targetId: string) => Promise<void>
  loadMorePeers: (group: DeletionImpactGroup) => Promise<void>
  confirmImpact: () => void
  setSuffixInput: (value: string) => void
  submitDelete: () => Promise<boolean>
  cancel: () => void
  verifyUnknownOutcome: () => Promise<void>
}

export function useCaseDeletion(
  liveId: string | null,
  liveSeq: number | null,
): UseCaseDeletionResult {
  const controllerRef = useRef<CaseDeletionController | null>(null)
  if (!controllerRef.current) {
    controllerRef.current = new CaseDeletionController()
  }
  const controller = controllerRef.current

  useEffect(() => {
    return () => {
      controller.dispose()
      controllerRef.current = null
    }
  }, [controller])

  useEffect(() => {
    controller.syncLiveCase(liveId, liveSeq)
  }, [controller, liveId, liveSeq])

  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)

  return {
    ...state,
    open: useCallback((targetId: string) => controller.open(targetId), [controller]),
    loadMorePeers: useCallback((g: DeletionImpactGroup) => controller.loadMorePeers(g), [controller]),
    confirmImpact: useCallback(() => controller.confirmImpact(), [controller]),
    setSuffixInput: useCallback((v: string) => controller.setSuffixInput(v), [controller]),
    submitDelete: useCallback(() => controller.submitDelete(), [controller]),
    cancel: useCallback(() => controller.cancel(), [controller]),
    verifyUnknownOutcome: useCallback(() => controller.verifyUnknownOutcome(), [controller]),
  }
}
