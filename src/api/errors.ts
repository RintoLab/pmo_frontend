import { getActiveLocale, translate, type MessageKey } from '@/i18n'
import type { ApiErrorBody } from '@/types/api'

const ERROR_CODE_MESSAGE_KEYS: Record<string, MessageKey> = {
  validation_error: 'error.code.validation_error',
  not_found: 'error.code.not_found',
  stale_document: 'error.code.stale_document',
  stale_review_document: 'error.code.stale_review_document',
  review_archived: 'error.code.review_archived',
  no_change_proposed: 'error.code.no_change_proposed',
  invalid_input_kind: 'error.code.invalid_input_kind',
  base_revision_required: 'error.code.base_revision_required',
  unknown_revision: 'error.code.unknown_revision',
  proposal_not_found: 'error.code.proposal_not_found',
  proposal_not_live: 'error.code.proposal_not_live',
  already_adopted: 'error.code.already_adopted',
  needs_reconfirmation: 'error.code.needs_reconfirmation',
  proposal_not_applicable: 'error.code.proposal_not_applicable',
  duplicate_proposal: 'error.code.duplicate_proposal',
  conflicting_selection: 'error.code.conflicting_selection',
  unresolved_dependency: 'error.code.unresolved_dependency',
  move_cycle: 'error.code.move_cycle',
  unresolved_contention: 'error.code.unresolved_contention',
  nothing_to_commit: 'error.code.nothing_to_commit',
  unknown_block: 'error.code.unknown_block',
  annotation_not_found: 'error.code.annotation_not_found',
  task_state_conflict: 'error.code.task_state_conflict',
  task_already_claimed: 'error.code.task_already_claimed',
  dependency_cycle: 'error.code.dependency_cycle',
  dependency_out_of_order: 'error.code.dependency_out_of_order',
  task_not_dependable: 'error.code.task_not_dependable',
  task_blocked: 'error.code.task_blocked',
  review_round_open: 'error.code.review_round_open',
  invalid_block_op: 'error.code.invalid_block_op',
  invalid_estimate: 'error.code.invalid_estimate',
  invalid_difficulty: 'error.code.invalid_difficulty',
  invalid_actual: 'error.code.invalid_actual',
  nothing_to_estimate: 'error.code.nothing_to_estimate',
  no_estimation_ai: 'error.code.no_estimation_ai',
  no_prioritization_ai: 'error.code.no_prioritization_ai',
  no_annotation_actor: 'error.code.no_annotation_actor',
  default_assistant_missing: 'error.code.default_assistant_missing',
  no_documents: 'error.code.no_documents',
  too_many_documents: 'error.code.too_many_documents',
  duplicate_document: 'error.code.duplicate_document',
  task_not_splittable: 'error.code.task_not_splittable',
  unauthorized: 'error.code.unauthorized',
  forbidden: 'error.code.forbidden',
  document_not_formal: 'error.code.document_not_formal',
  decomposition_exists: 'error.code.decomposition_exists',
  no_decomposition_actor: 'error.code.no_decomposition_actor',
  decomposition_in_flight: 'error.code.decomposition_in_flight',
  no_chunks: 'error.code.no_chunks',
  task_before_chunk: 'error.code.task_before_chunk',
  workspace_not_configured: 'error.code.workspace_not_configured',
}

function t(key: MessageKey, params?: Record<string, string | number>): string {
  return translate(getActiveLocale(), key, params)
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly fieldErrors: Record<string, string[]>
  readonly details: unknown
  readonly body: ApiErrorBody | null

  constructor(params: {
    status: number
    code: string
    message: string
    fieldErrors?: Record<string, string[]>
    details?: unknown
    body?: ApiErrorBody | null
  }) {
    super(params.message)
    this.name = 'ApiError'
    this.status = params.status
    this.code = params.code
    this.fieldErrors = params.fieldErrors ?? {}
    this.details = params.details
    this.body = params.body ?? null
  }

  get isValidation(): boolean {
    return this.status === 422 || this.code === 'validation_error'
  }

  get isNotFound(): boolean {
    return this.status === 404 || this.code === 'not_found'
  }

  /** Human-readable summary for toast / banner. */
  get summary(): string {
    if (Object.keys(this.fieldErrors).length > 0) {
      const lines = Object.entries(this.fieldErrors).flatMap(([field, msgs]) =>
        msgs.map((m) => t('error.fieldSummary', { field: fieldLabel(field), message: m })),
      )
      const separator = getActiveLocale().startsWith('zh') ? '；' : '; '
      return lines.join(separator)
    }
    return this.message
  }
}

const FIELD_LABEL_KEYS: Record<string, MessageKey> = {
  name: 'error.field.name',
  slug: 'error.field.slug',
  description: 'error.field.description',
  kind: 'error.field.kind',
  provider: 'error.field.provider',
  model: 'error.field.model',
  thinking_level: 'error.field.thinking_level',
  system_prompt: 'error.field.system_prompt',
  enabled: 'error.field.enabled',
  git_url: 'error.field.git_url',
  branch: 'error.field.branch',
  credential_id: 'error.field.credential_id',
  username: 'error.field.username',
  token: 'error.field.token',
  title: 'error.field.title',
  project_id: 'error.field.project_id',
  actor_id: 'error.field.actor_id',
  estimate: 'error.field.estimate',
  optimistic: 'error.field.optimistic',
  likely: 'error.field.likely',
  pessimistic: 'error.field.pessimistic',
  difficulty: 'error.field.difficulty',
  actual_minutes: 'error.field.actual_minutes',
  planned_start_on: 'error.field.planned_start_on',
  priority: 'error.field.priority',
  base: 'error.field.base',
  resource_type: 'error.field.resource_type',
  label: 'error.field.label',
  icon: 'error.field.icon',
  prompt: 'error.field.prompt',
}

function fieldLabel(field: string): string {
  const key = FIELD_LABEL_KEYS[field]
  return key ? t(key) : field
}

export function mapErrorCode(code: string | undefined, fallback: string): string {
  if (!code) return fallback
  const key = ERROR_CODE_MESSAGE_KEYS[code]
  return key ? t(key) : fallback
}

/**
 * 后端校验错误有两种形态：
 * - `{ errors: { field: [msg] } }`（部分端点）
 * - `{ details: { field: [msg] } }`（文档等端点）
 * details 里还可能是 `revisions: [{ title: [...] }]` 这种嵌套。
 */
function extractFieldErrors(body: ApiErrorBody | null): Record<string, string[]> {
  if (!body || typeof body !== 'object') return {}

  if ('errors' in body && body.errors && typeof body.errors === 'object' && !Array.isArray(body.errors)) {
    return normalizeStringArrayMap(body.errors as Record<string, unknown>)
  }

  if (!('details' in body) || !body.details || typeof body.details !== 'object' || Array.isArray(body.details)) {
    return {}
  }

  const details = body.details as Record<string, unknown>
  const out: Record<string, string[]> = {}

  for (const [key, value] of Object.entries(details)) {
    if (Array.isArray(value) && value.every((v) => typeof v === 'string')) {
      out[key] = value as string[]
      continue
    }
    // revisions: [{ title: ["can't be blank"] }]
    if (key === 'revisions' && Array.isArray(value)) {
      for (const item of value) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue
        for (const [fk, msgs] of Object.entries(item as Record<string, unknown>)) {
          if (Array.isArray(msgs) && msgs.every((m) => typeof m === 'string')) {
            out[fk] = msgs as string[]
          }
        }
      }
    }
  }

  return out
}

function normalizeStringArrayMap(input: Record<string, unknown>): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const [key, value] of Object.entries(input)) {
    if (Array.isArray(value) && value.every((v) => typeof v === 'string')) {
      out[key] = value as string[]
    }
  }
  return out
}

export async function parseApiError(response: Response): Promise<ApiError> {
  let body: ApiErrorBody | null = null
  const contentType = response.headers.get('content-type') ?? ''

  if (contentType.includes('application/json')) {
    try {
      body = (await response.json()) as ApiErrorBody
    } catch {
      body = null
    }
  }

  const status = response.status
  const code =
    (body && 'code' in body && body.code) ||
    (body && 'error' in body && typeof body.error === 'string' && body.error) ||
    statusToCode(status)

  const fieldErrors = extractFieldErrors(body)

  const messageFromBody =
    (body && 'message' in body && typeof body.message === 'string' && body.message) ||
    null

  const message = mapErrorCode(
    code,
    messageFromBody || defaultStatusMessage(status),
  )

  return new ApiError({
    status,
    code,
    message,
    fieldErrors,
    details: body && 'details' in body ? body.details : undefined,
    body,
  })
}

function statusToCode(status: number): string {
  switch (status) {
    case 401:
      return 'unauthorized'
    case 403:
      return 'forbidden'
    case 404:
      return 'not_found'
    case 409:
      return 'conflict'
    case 422:
      return 'validation_error'
    default:
      return `http_${status}`
  }
}

function defaultStatusMessage(status: number): string {
  switch (status) {
    case 401:
      return t('error.http.401')
    case 403:
      return t('error.http.403')
    case 404:
      return t('error.http.404')
    case 409:
      return t('error.http.409')
    case 422:
      return t('error.http.422')
    case 500:
      return t('error.http.500')
    default:
      return t('error.http.fallback', { status })
  }
}
