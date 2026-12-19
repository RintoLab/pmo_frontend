import { useCallback, useRef, useSyncExternalStore } from 'react'
import {
  getCase,
  linkCase,
  linkKnowledge,
  listCaseEdits,
  registerCase,
  updateCase,
  type CaseDetail,
  type CaseEditablePayload,
  type CaseEditSummary,
} from '@/api/cases'
import { ApiError } from '@/api/errors'
import {
  invalidateCaseDeleted,
  invalidateCaseLink,
  invalidateCaseList,
  invalidateCaseMutation,
  invalidateKnowledgeCaseLink,
} from '@/hooks/useCaseInvalidation'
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
  type FailedCaseLink,
  type PendingCaseLink,
  type RegisterRequestState,
} from '@/lib/cases/registerRequest'
import {
  CASE_PAYLOAD_MAX_BYTES,
  createEmptyDecidedBy,
  measureEditablePayloadBytes,
  validateCaseCorrection,
  validateCasePayload,
} from '@/lib/cases/validation'

export type CaseFormMode = 'register' | 'edit'

export interface CaseFormState {
  mode: CaseFormMode
  draft: CaseEditablePayload
  correctionNote: string
  pendingLinks: PendingCaseLink[]
  payloadBytes: number
  payloadMaxBytes: number
  dirty: boolean
  submitting: boolean
  fieldErrors: Record<string, string[]>
  serverError: ApiError | null
  /** Only populated in register mode. */
  registerState: RegisterRequestState
  /** Only populated in edit mode. */
  editStatus: 'idle' | 'saved' | 'unchanged' | 'conflict_409' | 'not_found' | 'unknown'
  /** Latest server detail loaded on 409 conflict or unknown check for side-by-side comparison. */
  latestForComparison: CaseDetail | null
  latestEditsForCheck: CaseEditSummary[] | null
}

export function createEmptyCaseDraft(): CaseEditablePayload {
  return {
    title: '',
    conditions: '',
    options: [''],
    decision: '',
    rationale: '',
    decided_by: createEmptyDecidedBy(),
    sources: [{ kind: 'chat', locator: '', version: '' }],
  }
}

export function extractEditablePayload(detail: CaseDetail): CaseEditablePayload {
  return {
    title: detail.title,
    conditions: detail.conditions,
    options: [...detail.options],
    decision: detail.decision,
    rationale: detail.rationale,
    decided_by: {
      mode: detail.decided_by.mode,
      people: detail.decided_by.people.map((p) => ({ ...p })),
      basis: { ...detail.decided_by.basis },
    },
    sources: detail.sources.map((s) => ({ ...s })),
  }
}

function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err
  return new ApiError({
    status: 0,
    code: 'unknown',
    message: err instanceof Error ? err.message : 'Unknown error',
  })
}

function isUnknownOutcome(err: ApiError): boolean {
  return (
    err.status === 0 ||
    err.status === 408 ||
    err.status >= 500 ||
    err.code === 'invalid_response' ||
    err.code === 'invalid_json'
  )
}

export interface CaseFormApi {
  registerCase: typeof registerCase
  updateCase: typeof updateCase
  linkKnowledge: typeof linkKnowledge
  linkCase: typeof linkCase
  getCase: typeof getCase
  listCaseEdits: typeof listCaseEdits
}

const defaultApi: CaseFormApi = {
  registerCase,
  updateCase,
  linkKnowledge,
  linkCase,
  getCase,
  listCaseEdits,
}

export class CaseFormController {
  private state: CaseFormState
  private readonly initialDetail: CaseDetail | null
  private readonly initialEditable: CaseEditablePayload | null
  private listeners = new Set<() => void>()
  private submitLock = false
  private readonly api: CaseFormApi
  private readonly generateId?: () => string

  constructor(
    options: {
      initialDetail?: CaseDetail | null
      api?: CaseFormApi
      generateId?: () => string
    } = {},
  ) {
    this.api = options.api ?? defaultApi
    this.generateId = options.generateId
    this.initialDetail = options.initialDetail ?? null
    this.initialEditable = this.initialDetail ? extractEditablePayload(this.initialDetail) : null
    const draft = this.initialEditable ? structuredClone(this.initialEditable) : createEmptyCaseDraft()
    this.state = {
      mode: this.initialDetail ? 'edit' : 'register',
      draft,
      correctionNote: '',
      pendingLinks: [],
      payloadBytes: measureEditablePayloadBytes(draft),
      payloadMaxBytes: CASE_PAYLOAD_MAX_BYTES,
      dirty: false,
      submitting: false,
      fieldErrors: {},
      serverError: null,
      registerState: createRegisterRequestState(),
      editStatus: 'idle',
      latestForComparison: null,
      latestEditsForCheck: null,
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getState = (): CaseFormState => this.state

  private setState(next: CaseFormState) {
    this.state = next
    this.listeners.forEach((listener) => listener())
  }

  setDraft(updater: CaseEditablePayload | ((prev: CaseEditablePayload) => CaseEditablePayload)): void {
    if (this.submitLock) return
    const nextDraft = typeof updater === 'function' ? updater(this.state.draft) : updater
    this.setState({
      ...this.state,
      draft: nextDraft,
      payloadBytes: measureEditablePayloadBytes(nextDraft),
      dirty: true,
      fieldErrors: {},
      serverError: null,
      registerState: markRegisterFormEdited(this.state.registerState),
    })
  }

  setCorrectionNote(note: string): void {
    if (this.submitLock) return
    this.setState({
      ...this.state,
      correctionNote: note,
      dirty: true,
      fieldErrors: {},
      serverError: null,
    })
  }

  setPendingLinks(links: PendingCaseLink[]): void {
    if (this.submitLock || this.state.registerState.createdCaseId !== null) return
    this.setState({ ...this.state, pendingLinks: [...links] })
  }

  async submit(): Promise<{ ok: boolean; caseId?: string; changed?: boolean }> {
    if (this.submitLock) return { ok: false }
    if (this.state.mode === 'register') {
      return this.submitRegister()
    }
    return this.submitCorrection()
  }

  private async submitRegister(): Promise<{ ok: boolean; caseId?: string }> {
    if (this.state.registerState.createdCaseId !== null) {
      return this.retryFailedLinks()
    }
    const check = validateCasePayload(this.state.draft)
    if (!check.ok) {
      this.setState({ ...this.state, fieldErrors: check.errors, serverError: null })
      return { ok: false }
    }

    this.submitLock = true
    const prepared = prepareRegisterSubmission(
      this.state.registerState,
      check.canonical,
      this.state.pendingLinks,
      this.generateId,
    )
    this.setState({
      ...this.state,
      submitting: true,
      fieldErrors: {},
      serverError: null,
      registerState: prepared.state,
    })

    try {
      const receipt = await this.api.registerCase({
        ...check.canonical,
        request_id: prepared.requestId,
      })
      invalidateCaseList()
      const createdState = onRegisterCreated(this.state.registerState, receipt)
      this.setState({
        ...this.state,
        submitting: createdState.phase === 'linking',
        dirty: false,
        registerState: createdState,
      })
      if (createdState.phase === 'linking') {
        const linked = await this.runLinks(receipt.id, createdState.pendingLinks)
        return { ok: linked, caseId: receipt.id }
      }
      return { ok: true, caseId: receipt.id }
    } catch (err) {
      const apiErr = toApiError(err)
      if (apiErr.status === 422) {
        this.setState({
          ...this.state,
          submitting: false,
          fieldErrors: apiErr.fieldErrors,
          serverError: apiErr,
          registerState: onRegisterValidationError(this.state.registerState, apiErr),
        })
      } else if (apiErr.status === 409) {
        this.setState({
          ...this.state,
          submitting: false,
          serverError: apiErr,
          registerState: onRegisterConflict(this.state.registerState, apiErr),
        })
      } else if (isUnknownOutcome(apiErr)) {
        this.setState({
          ...this.state,
          submitting: false,
          serverError: apiErr,
          registerState: onRegisterUnknownOutcome(this.state.registerState, apiErr),
        })
      } else {
        this.setState({
          ...this.state,
          submitting: false,
          serverError: apiErr,
        })
      }
      return { ok: false }
    } finally {
      this.submitLock = false
    }
  }

  async retryFailedLinks(): Promise<{ ok: boolean; caseId?: string }> {
    const createdId = this.state.registerState.createdCaseId
    if (this.submitLock || !createdId || this.state.registerState.phase !== 'partial_link_failed') {
      return { ok: false, caseId: createdId ?? undefined }
    }
    this.submitLock = true
    const nextReg = prepareRetryFailedLinks(this.state.registerState)
    this.setState({
      ...this.state,
      submitting: true,
      serverError: null,
      registerState: nextReg,
    })
    try {
      const ok = await this.runLinks(createdId, nextReg.pendingLinks)
      return { ok, caseId: createdId }
    } finally {
      this.submitLock = false
    }
  }

  private async runLinks(caseId: string, links: readonly PendingCaseLink[]): Promise<boolean> {
    const failed: FailedCaseLink[] = []
    for (const link of links) {
      try {
        if (link.targetKind === 'case') {
          const receipt = await this.api.linkCase(caseId, link.targetId, link.kind)
          if (receipt.changed) invalidateCaseLink(caseId, link.targetId)
        } else {
          const receipt = await this.api.linkKnowledge(caseId, link.targetKind, link.targetId)
          if (receipt.changed) invalidateKnowledgeCaseLink(caseId, link.targetKind, link.targetId)
        }
      } catch (err) {
        failed.push({ link, error: toApiError(err) })
      }
    }
    const settled = onRegisterLinksSettled(this.state.registerState, failed)
    this.setState({
      ...this.state,
      submitting: false,
      serverError: failed[0]?.error ?? null,
      registerState: settled,
    })
    return failed.length === 0
  }

  private async submitCorrection(): Promise<{ ok: boolean; caseId?: string; changed?: boolean }> {
    if (!this.initialDetail || !this.initialEditable) return { ok: false }
    const check = validateCaseCorrection(
      this.initialEditable,
      this.state.draft,
      this.state.correctionNote,
    )
    if (!check.ok) {
      this.setState({ ...this.state, fieldErrors: check.errors, serverError: null })
      return { ok: false }
    }

    this.submitLock = true
    const id = this.initialDetail.id
    this.setState({
      ...this.state,
      submitting: true,
      fieldErrors: {},
      serverError: null,
      editStatus: 'idle',
    })

    try {
      const receipt = await this.api.updateCase(id, {
        expected_seq: this.initialDetail.seq,
        patch: check.patch,
        correction_note: this.state.correctionNote.trim(),
      })
      if (receipt.changed) {
        invalidateCaseMutation(id)
      }
      this.setState({
        ...this.state,
        submitting: false,
        dirty: false,
        editStatus: receipt.changed ? 'saved' : 'unchanged',
      })
      return { ok: true, caseId: id, changed: receipt.changed }
    } catch (err) {
      const apiErr = toApiError(err)
      if (apiErr.status === 422) {
        // Keep user input intact and surface field-level errors
        this.setState({
          ...this.state,
          submitting: false,
          fieldErrors: apiErr.fieldErrors,
          serverError: apiErr,
        })
      } else if (apiErr.status === 409) {
        // Preserve user draft; never overwrite or auto-merge
        this.setState({
          ...this.state,
          submitting: false,
          serverError: apiErr,
          editStatus: 'conflict_409',
        })
      } else if (apiErr.status === 404) {
        invalidateCaseDeleted(id)
        this.setState({
          ...this.state,
          submitting: false,
          serverError: apiErr,
          editStatus: 'not_found',
        })
      } else if (isUnknownOutcome(apiErr)) {
        // Outcome unknown: read-only check of detail & edits, never auto-repost PATCH
        this.setState({
          ...this.state,
          submitting: false,
          serverError: apiErr,
          editStatus: 'unknown',
        })
        await this.readLatestForVerification()
      } else {
        this.setState({
          ...this.state,
          submitting: false,
          serverError: apiErr,
        })
      }
      return { ok: false, caseId: id }
    } finally {
      this.submitLock = false
    }
  }

  /** Read latest server version for side-by-side comparison without overwriting user's draft. */
  async readLatestForVerification(): Promise<void> {
    if (!this.initialDetail) return
    const id = this.initialDetail.id
    try {
      const [latest, edits] = await Promise.all([
        this.api.getCase(id),
        this.api.listCaseEdits(id, { limit: 5 }).catch(() => null),
      ])
      this.setState({
        ...this.state,
        latestForComparison: latest,
        latestEditsForCheck: edits?.items ?? null,
      })
    } catch (err) {
      const apiErr = toApiError(err)
      if (apiErr.status === 404) {
        invalidateCaseDeleted(id)
        this.setState({ ...this.state, editStatus: 'not_found', serverError: apiErr })
      }
    }
  }
}

export interface UseCaseFormResult extends CaseFormState {
  setDraft: (updater: CaseEditablePayload | ((prev: CaseEditablePayload) => CaseEditablePayload)) => void
  setCorrectionNote: (note: string) => void
  setPendingLinks: (links: PendingCaseLink[]) => void
  submit: () => Promise<{ ok: boolean; caseId?: string; changed?: boolean }>
  retryFailedLinks: () => Promise<{ ok: boolean; caseId?: string }>
  readLatestForVerification: () => Promise<void>
}

export function useCaseForm(initialDetail: CaseDetail | null = null): UseCaseFormResult {
  const key = initialDetail ? `${initialDetail.id}:${initialDetail.seq}` : 'register'
  const keyRef = useRef(key)
  const controllerRef = useRef<CaseFormController | null>(null)
  if (!controllerRef.current || keyRef.current !== key) {
    keyRef.current = key
    controllerRef.current = new CaseFormController({ initialDetail })
  }
  const controller = controllerRef.current
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)

  return {
    ...state,
    setDraft: useCallback((u) => controller.setDraft(u), [controller]),
    setCorrectionNote: useCallback((n) => controller.setCorrectionNote(n), [controller]),
    setPendingLinks: useCallback((l) => controller.setPendingLinks(l), [controller]),
    submit: useCallback(() => controller.submit(), [controller]),
    retryFailedLinks: useCallback(() => controller.retryFailedLinks(), [controller]),
    readLatestForVerification: useCallback(() => controller.readLatestForVerification(), [controller]),
  }
}
