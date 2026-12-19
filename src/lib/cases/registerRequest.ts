import type {
  CaseEditablePayload,
  CaseRelationKind,
  KnowledgeCaseKind,
  RegisterCaseReceipt,
} from '@/api/cases'
import type { ApiError } from '@/api/errors'
import { newCommandId } from '@/lib/commandId'
import { canonicalEditablePayload } from './validation'

export type PendingCaseLink =
  | { targetKind: KnowledgeCaseKind; targetId: string }
  | { targetKind: 'case'; targetId: string; kind: CaseRelationKind }

export interface FailedCaseLink {
  link: PendingCaseLink
  error: ApiError
}

export type RegisterPhase =
  | 'editing'
  | 'submitting_case'
  | 'conflict_409'
  | 'unknown_case'
  | 'linking'
  | 'partial_link_failed'
  | 'done'

export interface RegisterRequestState {
  phase: RegisterPhase
  requestId: string | null
  payloadFingerprint: string | null
  createdCaseId: string | null
  createdSeq: number | null
  pendingLinks: PendingCaseLink[]
  failedLinks: FailedCaseLink[]
  error: ApiError | null
}

export function createRegisterRequestState(): RegisterRequestState {
  return {
    phase: 'editing',
    requestId: null,
    payloadFingerprint: null,
    createdCaseId: null,
    createdSeq: null,
    pendingLinks: [],
    failedLinks: [],
    error: null,
  }
}

export function payloadFingerprintOf(payload: CaseEditablePayload): string {
  return JSON.stringify(canonicalEditablePayload(payload))
}

/**
 * Prepare a POST /cases submission:
 * - If retrying an unknown outcome with the exact same canonical payload, reuse request_id.
 * - Otherwise (first submit, changed payload, or after 422), allocate a fresh request_id.
 * - Refuses to re-submit POST /cases once `createdCaseId` has already been assigned (201).
 */
export function prepareRegisterSubmission(
  state: RegisterRequestState,
  payload: CaseEditablePayload,
  pendingLinks: readonly PendingCaseLink[],
  generateId: () => string = newCommandId,
): { state: RegisterRequestState; requestId: string; reused: boolean } {
  if (state.createdCaseId !== null) {
    throw new Error('Case already registered; retry failed links instead of re-posting POST /cases')
  }
  const fingerprint = payloadFingerprintOf(payload)
  const canReuse =
    state.phase === 'unknown_case' &&
    state.requestId !== null &&
    state.payloadFingerprint === fingerprint

  const requestId = canReuse ? state.requestId! : generateId()
  return {
    reused: canReuse,
    requestId,
    state: {
      ...state,
      phase: 'submitting_case',
      requestId,
      payloadFingerprint: fingerprint,
      pendingLinks: [...pendingLinks],
      failedLinks: [],
      error: null,
    },
  }
}

/** Clear bound request_id whenever the user edits form values before retrying. */
export function markRegisterFormEdited(state: RegisterRequestState): RegisterRequestState {
  if (state.createdCaseId !== null || state.phase === 'submitting_case') {
    return state
  }
  return {
    ...state,
    phase: 'editing',
    requestId: null,
    payloadFingerprint: null,
    error: null,
  }
}

/** 422 validation failure: discard request_id so modified resubmission gets a fresh ID. */
export function onRegisterValidationError(
  state: RegisterRequestState,
  error: ApiError,
): RegisterRequestState {
  return {
    ...state,
    phase: 'editing',
    requestId: null,
    payloadFingerprint: null,
    error,
  }
}

/** 409 request_id_conflict: hold state and surface conflict without silent regeneration. */
export function onRegisterConflict(
  state: RegisterRequestState,
  error: ApiError,
): RegisterRequestState {
  return {
    ...state,
    phase: 'conflict_409',
    error,
  }
}

/** Network/timeout/5xx/invalid_response: preserve request_id + fingerprint for safe same-payload retry. */
export function onRegisterUnknownOutcome(
  state: RegisterRequestState,
  error: ApiError,
): RegisterRequestState {
  return {
    ...state,
    phase: 'unknown_case',
    error,
  }
}

/** 201 Created: lock createdCaseId permanently and transition to link step if needed. */
export function onRegisterCreated(
  state: RegisterRequestState,
  receipt: RegisterCaseReceipt,
): RegisterRequestState {
  return {
    ...state,
    phase: state.pendingLinks.length > 0 ? 'linking' : 'done',
    createdCaseId: receipt.id,
    createdSeq: receipt.seq,
    failedLinks: [],
    error: null,
  }
}

/** Finish linking pass: done when zero failures, else partial_link_failed (only failed links retry). */
export function onRegisterLinksSettled(
  state: RegisterRequestState,
  failedLinks: readonly FailedCaseLink[],
): RegisterRequestState {
  if (failedLinks.length === 0) {
    return {
      ...state,
      phase: 'done',
      pendingLinks: [],
      failedLinks: [],
      error: null,
    }
  }
  return {
    ...state,
    phase: 'partial_link_failed',
    pendingLinks: failedLinks.map((item) => item.link),
    failedLinks: [...failedLinks],
    error: failedLinks[0]?.error ?? null,
  }
}

export function prepareRetryFailedLinks(state: RegisterRequestState): RegisterRequestState {
  if (state.createdCaseId === null || state.phase !== 'partial_link_failed') {
    return state
  }
  return {
    ...state,
    phase: 'linking',
    pendingLinks: state.failedLinks.map((item) => item.link),
    failedLinks: [],
    error: null,
  }
}
