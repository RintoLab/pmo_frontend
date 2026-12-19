import { apiResponse, type RequestOptions } from '@/api/client'
import { ApiError, parseApiError } from '@/api/errors'
import { isId } from '@/api/labels'
import { getActiveLocale, translate } from '@/i18n'

export type CaseChannel = 'web' | 'mcp'
export type CaseDecisionMode = 'human' | 'agent' | 'joint'
export type CaseDeciderKind = 'human' | 'agent'
export type CaseSourceKind =
  | 'document'
  | 'fact'
  | 'habit'
  | 'draft'
  | 'issue'
  | 'comment'
  | 'code'
  | 'chat'
  | 'external'

export type CaseTruncatedField = 'conditions' | 'decision' | 'rationale'
export type CaseRelationKind = 'supplements' | 'replaces'
export type CaseDirection = 'outbound' | 'inbound'
export type CaseLinkTargetKind = 'fact' | 'habit' | 'case'
export type KnowledgeCaseKind = 'fact' | 'habit'
export type CaseLabelMatch = 'all' | 'any'
export type DeletionImpactGroup = 'facts' | 'habits' | 'outbound_cases' | 'inbound_cases'

export interface CaseDecider {
  kind: CaseDeciderKind
  label: string
  actor_id: string | null
}

export interface CaseDecisionBasis {
  source_index: number
  note: string
}

export interface CaseDecidedBy {
  mode: CaseDecisionMode
  people: CaseDecider[]
  basis: CaseDecisionBasis
}

export interface CaseSource {
  kind: CaseSourceKind
  locator: string
  version: string
}

export interface CasePendingDelete {
  actor_id: string
  channel: CaseChannel
  at: string
}

export interface CaseEditSummary {
  seq: number
  actor_id: string
  channel: CaseChannel
  at: string
  changed_fields: string[]
  note: string
}

export interface CaseSummary {
  id: string
  title: string
  pending_delete: boolean
  conditions: string
  decision: string
  rationale: string
  truncated_fields: CaseTruncatedField[]
}

export interface CaseEditablePayload {
  title: string
  conditions: string
  options: string[]
  decision: string
  rationale: string
  decided_by: CaseDecidedBy
  sources: CaseSource[]
}

export interface CaseDetail extends CaseEditablePayload {
  id: string
  seq: number
  created_at: string
  created_by: string
  channel: CaseChannel
  pending_delete: CasePendingDelete | null
  last_edit: CaseEditSummary | null
  label_ids: string[]
  has_more_labels: boolean
}

export interface KnowledgePeerItem {
  edge_id: string
  target_id: string
  target_kind: KnowledgeCaseKind
  display_title: string | null
  excerpt: string | null
  archived: boolean
  created_at: string
}

export interface CasePeerItem {
  edge_id: string
  target_id: string
  target_kind: 'case'
  direction: CaseDirection
  kind: CaseRelationKind
  display_title: string
  pending_delete: boolean
  created_at: string
}

export type PeerItem = KnowledgePeerItem | CasePeerItem

export interface CursorPage<T> {
  items: T[]
  next_cursor: string | null
}

export interface DeletionImpactCase {
  id: string
  title: string
  decision: string
  pending_delete: CasePendingDelete | null
  seq: number
}

export interface DeletionImpactCounts {
  facts: number
  habits: number
  outbound_cases: number
  inbound_cases: number
  labels: number
}

export interface DeletionImpactPeers {
  facts: CursorPage<KnowledgePeerItem>
  habits: CursorPage<KnowledgePeerItem>
  outbound_cases: CursorPage<CasePeerItem>
  inbound_cases: CursorPage<CasePeerItem>
}

export interface DeletionImpact {
  case: DeletionImpactCase
  counts: DeletionImpactCounts
  peers: DeletionImpactPeers
}

export interface DeletionImpactPage {
  seq: number
  group: DeletionImpactGroup
  items: PeerItem[]
  next_cursor: string | null
}

export interface CaseListParams {
  pending_delete?: boolean
  label_ids?: readonly string[]
  label_match?: CaseLabelMatch
  cursor?: string | null
  limit?: number
  q?: never
}

export interface CaseSearchParams {
  q: string
  pending_delete?: boolean
  label_ids?: readonly string[]
  label_match?: CaseLabelMatch
  cursor?: string | null
  limit?: number
}

export interface RegisterCaseInput extends CaseEditablePayload {
  request_id: string
}

export interface RegisterCaseReceipt {
  id: string
  seq: number
}

export type CasePatch = Partial<CaseEditablePayload>

export interface UpdateCaseInput {
  expected_seq: number
  patch: CasePatch
  correction_note: string
}

export interface UpdateCaseReceipt {
  id: string
  seq: number
  changed: boolean
}

export interface CaseToggleReceipt {
  id: string
  changed: boolean
}

export interface CaseLinkReceipt {
  id: string
  changed: boolean
}

export interface CaseUnlinkReceipt {
  changed: boolean
}

const channels = new Set<string>(['web', 'mcp'])
const modes = new Set<string>(['human', 'agent', 'joint'])
const deciderKinds = new Set<string>(['human', 'agent'])
const sourceKinds = new Set<string>([
  'document', 'fact', 'habit', 'draft', 'issue', 'comment', 'code', 'chat', 'external',
])
const truncatedFields = new Set<string>(['conditions', 'decision', 'rationale'])
const relationKinds = new Set<string>(['supplements', 'replaces'])
const directions = new Set<string>(['outbound', 'inbound'])
const impactGroups = new Set<string>(['facts', 'habits', 'outbound_cases', 'inbound_cases'])

const encoder = new TextEncoder()

function invalidResponse(status = 200): never {
  throw new ApiError({
    status,
    code: 'invalid_response',
    message: translate(getActiveLocale(), 'error.network.invalidJson'),
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPositiveSeq(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isIsoString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function assertPositiveSeq(seq: number): void {
  if (!isPositiveSeq(seq)) {
    throw new TypeError('expected_seq must be a positive safe integer')
  }
}

function assertUuid(id: string, label: string): void {
  if (!isId(id)) {
    throw new TypeError(`${label} must be a valid UUID`)
  }
}

function decodePendingDelete(value: unknown): CasePendingDelete | null {
  if (value === null) return null
  if (
    !isRecord(value) ||
    !isId(value.actor_id) ||
    typeof value.channel !== 'string' ||
    !channels.has(value.channel) ||
    !isIsoString(value.at)
  ) {
    invalidResponse()
  }
  return {
    actor_id: value.actor_id,
    channel: value.channel as CaseChannel,
    at: value.at,
  }
}

function decodeEditSummary(value: unknown): CaseEditSummary {
  if (
    !isRecord(value) ||
    !isPositiveSeq(value.seq) ||
    !isId(value.actor_id) ||
    typeof value.channel !== 'string' ||
    !channels.has(value.channel) ||
    !isIsoString(value.at) ||
    !isStringArray(value.changed_fields) ||
    typeof value.note !== 'string'
  ) {
    invalidResponse()
  }
  return {
    seq: value.seq,
    actor_id: value.actor_id,
    channel: value.channel as CaseChannel,
    at: value.at,
    changed_fields: value.changed_fields,
    note: value.note,
  }
}

function decodeDecidedBy(value: unknown): CaseDecidedBy {
  if (
    !isRecord(value) ||
    typeof value.mode !== 'string' ||
    !modes.has(value.mode) ||
    !Array.isArray(value.people) ||
    !isRecord(value.basis) ||
    !isPositiveSeq(value.basis.source_index) ||
    typeof value.basis.note !== 'string'
  ) {
    invalidResponse()
  }
  const people = value.people.map((person): CaseDecider => {
    if (
      !isRecord(person) ||
      typeof person.kind !== 'string' ||
      !deciderKinds.has(person.kind) ||
      typeof person.label !== 'string' ||
      !(person.actor_id === null || isId(person.actor_id))
    ) {
      invalidResponse()
    }
    return {
      kind: person.kind as CaseDeciderKind,
      label: person.label,
      actor_id: person.actor_id,
    }
  })
  return {
    mode: value.mode as CaseDecisionMode,
    people,
    basis: {
      source_index: value.basis.source_index,
      note: value.basis.note,
    },
  }
}

function decodeSource(value: unknown): CaseSource {
  if (
    !isRecord(value) ||
    typeof value.kind !== 'string' ||
    !sourceKinds.has(value.kind) ||
    typeof value.locator !== 'string' ||
    typeof value.version !== 'string'
  ) {
    invalidResponse()
  }
  return {
    kind: value.kind as CaseSourceKind,
    locator: value.locator,
    version: value.version,
  }
}

function decodeCaseSummary(value: unknown): CaseSummary {
  if (
    !isRecord(value) ||
    !isId(value.id) ||
    typeof value.title !== 'string' ||
    typeof value.pending_delete !== 'boolean' ||
    typeof value.conditions !== 'string' ||
    typeof value.decision !== 'string' ||
    typeof value.rationale !== 'string' ||
    !isStringArray(value.truncated_fields) ||
    !value.truncated_fields.every((field) => truncatedFields.has(field))
  ) {
    invalidResponse()
  }
  return {
    id: value.id,
    title: value.title,
    pending_delete: value.pending_delete,
    conditions: value.conditions,
    decision: value.decision,
    rationale: value.rationale,
    truncated_fields: value.truncated_fields as CaseTruncatedField[],
  }
}

function decodeCaseDetail(value: unknown, expectedId: string): CaseDetail {
  if (
    !isRecord(value) ||
    value.id !== expectedId ||
    typeof value.title !== 'string' ||
    typeof value.conditions !== 'string' ||
    !isStringArray(value.options) ||
    typeof value.decision !== 'string' ||
    typeof value.rationale !== 'string' ||
    !Array.isArray(value.sources) ||
    !isPositiveSeq(value.seq) ||
    !isIsoString(value.created_at) ||
    !isId(value.created_by) ||
    typeof value.channel !== 'string' ||
    !channels.has(value.channel) ||
    !isStringArray(value.label_ids) ||
    !value.label_ids.every(isId) ||
    typeof value.has_more_labels !== 'boolean'
  ) {
    invalidResponse()
  }
  return {
    id: value.id,
    title: value.title,
    conditions: value.conditions,
    options: value.options,
    decision: value.decision,
    rationale: value.rationale,
    decided_by: decodeDecidedBy(value.decided_by),
    sources: value.sources.map(decodeSource),
    seq: value.seq,
    created_at: value.created_at,
    created_by: value.created_by,
    channel: value.channel as CaseChannel,
    pending_delete: decodePendingDelete(value.pending_delete),
    last_edit: value.last_edit === null ? null : decodeEditSummary(value.last_edit),
    label_ids: value.label_ids,
    has_more_labels: value.has_more_labels,
  }
}

function decodeKnowledgePeer(value: unknown, expectedKind?: KnowledgeCaseKind): KnowledgePeerItem {
  if (
    !isRecord(value) ||
    !isId(value.edge_id) ||
    !isId(value.target_id) ||
    (value.target_kind !== 'fact' && value.target_kind !== 'habit') ||
    (expectedKind && value.target_kind !== expectedKind) ||
    !isNullableString(value.display_title) ||
    !isNullableString(value.excerpt) ||
    typeof value.archived !== 'boolean' ||
    !isIsoString(value.created_at)
  ) {
    invalidResponse()
  }
  return {
    edge_id: value.edge_id,
    target_id: value.target_id,
    target_kind: value.target_kind,
    display_title: value.display_title,
    excerpt: value.excerpt,
    archived: value.archived,
    created_at: value.created_at,
  }
}

function decodeCasePeer(value: unknown, expectedDirection?: CaseDirection): CasePeerItem {
  if (
    !isRecord(value) ||
    !isId(value.edge_id) ||
    !isId(value.target_id) ||
    value.target_kind !== 'case' ||
    typeof value.direction !== 'string' ||
    !directions.has(value.direction) ||
    (expectedDirection && value.direction !== expectedDirection) ||
    typeof value.kind !== 'string' ||
    !relationKinds.has(value.kind) ||
    typeof value.display_title !== 'string' ||
    typeof value.pending_delete !== 'boolean' ||
    !isIsoString(value.created_at)
  ) {
    invalidResponse()
  }
  return {
    edge_id: value.edge_id,
    target_id: value.target_id,
    target_kind: 'case',
    direction: value.direction as CaseDirection,
    kind: value.kind as CaseRelationKind,
    display_title: value.display_title,
    pending_delete: value.pending_delete,
    created_at: value.created_at,
  }
}

function decodePeerForGroup(group: DeletionImpactGroup, value: unknown): PeerItem {
  if (group === 'facts') return decodeKnowledgePeer(value, 'fact')
  if (group === 'habits') return decodeKnowledgePeer(value, 'habit')
  if (group === 'outbound_cases') return decodeCasePeer(value, 'outbound')
  return decodeCasePeer(value, 'inbound')
}

function decodeCursorPage<T>(value: unknown, decodeItem: (item: unknown) => T): CursorPage<T> {
  if (
    !isRecord(value) ||
    !Array.isArray(value.items) ||
    !(value.next_cursor === null || typeof value.next_cursor === 'string')
  ) {
    invalidResponse()
  }
  return {
    items: value.items.map(decodeItem),
    next_cursor: value.next_cursor,
  }
}

function decodeDeletionImpact(value: unknown, expectedId: string): DeletionImpact {
  if (!isRecord(value) || !isRecord(value.case) || !isRecord(value.counts) || !isRecord(value.peers)) {
    invalidResponse()
  }
  const c = value.case
  if (
    c.id !== expectedId ||
    typeof c.title !== 'string' ||
    typeof c.decision !== 'string' ||
    !isPositiveSeq(c.seq)
  ) {
    invalidResponse()
  }
  const counts = value.counts
  if (
    !isNonNegativeInt(counts.facts) ||
    !isNonNegativeInt(counts.habits) ||
    !isNonNegativeInt(counts.outbound_cases) ||
    !isNonNegativeInt(counts.inbound_cases) ||
    !isNonNegativeInt(counts.labels)
  ) {
    invalidResponse()
  }
  return {
    case: {
      id: c.id,
      title: c.title,
      decision: c.decision,
      pending_delete: decodePendingDelete(c.pending_delete),
      seq: c.seq,
    },
    counts: {
      facts: counts.facts,
      habits: counts.habits,
      outbound_cases: counts.outbound_cases,
      inbound_cases: counts.inbound_cases,
      labels: counts.labels,
    },
    peers: {
      facts: decodeCursorPage(value.peers.facts, (item) => decodeKnowledgePeer(item, 'fact')),
      habits: decodeCursorPage(value.peers.habits, (item) => decodeKnowledgePeer(item, 'habit')),
      outbound_cases: decodeCursorPage(value.peers.outbound_cases, (item) => decodeCasePeer(item, 'outbound')),
      inbound_cases: decodeCursorPage(value.peers.inbound_cases, (item) => decodeCasePeer(item, 'inbound')),
    },
  }
}

async function requestJson(path: string, expectedStatus: number, options: RequestOptions): Promise<unknown> {
  const response = await apiResponse(path, {
    ...options,
    cache: 'no-store',
    redirect: options.method && options.method !== 'GET' ? 'error' : options.redirect,
  })
  if (!response.ok) {
    throw await parseApiError(response)
  }
  if (response.status !== expectedStatus) {
    invalidResponse(response.status)
  }
  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('application/json')) {
    invalidResponse(response.status)
  }
  try {
    return await response.json()
  } catch {
    invalidResponse(response.status)
  }
}

async function requestNoContent(path: string, options: RequestOptions): Promise<void> {
  const response = await apiResponse(path, {
    ...options,
    cache: 'no-store',
    redirect: 'error',
  })
  if (!response.ok) {
    throw await parseApiError(response)
  }
  if (response.status !== 204) {
    invalidResponse(response.status)
  }
}

function buildFilterQuery(params: {
  q?: string
  pending_delete?: boolean
  label_ids?: readonly string[]
  label_match?: CaseLabelMatch
  cursor?: string | null
  limit?: number
}): URLSearchParams {
  const query = new URLSearchParams()
  if (params.q !== undefined) {
    query.set('q', params.q)
  }
  if (params.pending_delete !== undefined) {
    query.set('pending_delete', String(params.pending_delete))
  }
  if (params.label_ids && params.label_ids.length > 0) {
    const deduped = [...new Set(params.label_ids)]
    query.set('label_ids', deduped.join(','))
    query.set('label_match', params.label_match ?? 'all')
  }
  if (params.cursor) {
    query.set('cursor', params.cursor)
  }
  if (params.limit !== undefined) {
    query.set('limit', String(params.limit))
  }
  return query
}

export async function listCases(
  params: CaseListParams = {},
  signal?: AbortSignal,
): Promise<CursorPage<CaseSummary>> {
  if ('q' in params && (params as { q?: unknown }).q !== undefined) {
    throw new TypeError('listCases does not accept q; use searchCases instead')
  }
  const query = buildFilterQuery(params)
  const suffix = query.size > 0 ? `?${query}` : ''
  const data = await requestJson(`/cases${suffix}`, 200, { method: 'GET', signal })
  return decodeCursorPage(data, decodeCaseSummary)
}

export async function searchCases(
  params: CaseSearchParams,
  signal?: AbortSignal,
): Promise<CursorPage<CaseSummary>> {
  const trimmed = params.q.trim()
  const bytes = encoder.encode(trimmed).length
  if (bytes < 1 || bytes > 256) {
    throw new TypeError('searchCases requires q between 1 and 256 UTF-8 bytes after trim')
  }
  const query = buildFilterQuery({ ...params, q: trimmed })
  const data = await requestJson(`/cases/search?${query}`, 200, { method: 'GET', signal })
  return decodeCursorPage(data, decodeCaseSummary)
}

export async function getCase(id: string, signal?: AbortSignal): Promise<CaseDetail> {
  assertUuid(id, 'case id')
  const data = await requestJson(`/cases/${encodeURIComponent(id)}`, 200, { method: 'GET', signal })
  return decodeCaseDetail(data, id)
}

export async function listCaseEdits(
  id: string,
  params: { cursor?: string | null; limit?: number } = {},
  signal?: AbortSignal,
): Promise<CursorPage<CaseEditSummary>> {
  assertUuid(id, 'case id')
  const query = buildFilterQuery(params)
  const suffix = query.size > 0 ? `?${query}` : ''
  const data = await requestJson(`/cases/${encodeURIComponent(id)}/edits${suffix}`, 200, {
    method: 'GET',
    signal,
  })
  return decodeCursorPage(data, decodeEditSummary)
}

export async function listCaseLinks(
  id: string,
  params: { target_kind: 'fact'; cursor?: string | null; limit?: number },
  signal?: AbortSignal,
): Promise<CursorPage<KnowledgePeerItem>>
export async function listCaseLinks(
  id: string,
  params: { target_kind: 'habit'; cursor?: string | null; limit?: number },
  signal?: AbortSignal,
): Promise<CursorPage<KnowledgePeerItem>>
export async function listCaseLinks(
  id: string,
  params: { target_kind: 'case'; cursor?: string | null; limit?: number },
  signal?: AbortSignal,
): Promise<CursorPage<CasePeerItem>>
export async function listCaseLinks(
  id: string,
  params: { target_kind: CaseLinkTargetKind; cursor?: string | null; limit?: number },
  signal?: AbortSignal,
): Promise<CursorPage<PeerItem>>
export async function listCaseLinks(
  id: string,
  params: { target_kind: CaseLinkTargetKind; cursor?: string | null; limit?: number },
  signal?: AbortSignal,
): Promise<CursorPage<PeerItem>> {
  assertUuid(id, 'case id')
  const query = buildFilterQuery({ cursor: params.cursor, limit: params.limit })
  query.set('target_kind', params.target_kind)
  const data = await requestJson(`/cases/${encodeURIComponent(id)}/links?${query}`, 200, {
    method: 'GET',
    signal,
  })
  if (params.target_kind === 'case') {
    return decodeCursorPage(data, (item) => decodeCasePeer(item))
  }
  const kind = params.target_kind
  return decodeCursorPage(data, (item) => decodeKnowledgePeer(item, kind))
}

export async function listKnowledgeCaseContext(
  kind: KnowledgeCaseKind,
  id: string,
  params: { cursor?: string | null; limit?: number } = {},
  signal?: AbortSignal,
): Promise<CursorPage<CaseSummary>> {
  assertUuid(id, `${kind} id`)
  const query = buildFilterQuery({ cursor: params.cursor, limit: params.limit ?? 5 })
  const data = await requestJson(`/${kind}s/${encodeURIComponent(id)}/cases?${query}`, 200, {
    method: 'GET',
    signal,
  })
  return decodeCursorPage(data, decodeCaseSummary)
}

export async function registerCase(
  input: RegisterCaseInput,
  signal?: AbortSignal,
): Promise<RegisterCaseReceipt> {
  assertUuid(input.request_id, 'request_id')
  const data = await requestJson('/cases', 201, { method: 'POST', body: input, signal })
  if (!isRecord(data) || !isId(data.id) || !isPositiveSeq(data.seq)) {
    invalidResponse(201)
  }
  return { id: data.id, seq: data.seq }
}

export async function updateCase(
  id: string,
  input: UpdateCaseInput,
  signal?: AbortSignal,
): Promise<UpdateCaseReceipt> {
  assertUuid(id, 'case id')
  assertPositiveSeq(input.expected_seq)
  const data = await requestJson(`/cases/${encodeURIComponent(id)}`, 200, {
    method: 'PATCH',
    body: input,
    signal,
  })
  if (
    !isRecord(data) ||
    data.id !== id ||
    !isPositiveSeq(data.seq) ||
    data.seq < input.expected_seq ||
    typeof data.changed !== 'boolean'
  ) {
    invalidResponse(200)
  }
  return { id: data.id, seq: data.seq, changed: data.changed }
}

export async function voidCase(id: string, signal?: AbortSignal): Promise<CaseToggleReceipt> {
  assertUuid(id, 'case id')
  const data = await requestJson(`/cases/${encodeURIComponent(id)}/pending-delete`, 200, {
    method: 'PUT',
    signal,
  })
  if (!isRecord(data) || data.id !== id || typeof data.changed !== 'boolean') {
    invalidResponse(200)
  }
  return { id: data.id, changed: data.changed }
}

export async function unvoidCase(
  id: string,
  expectedSeq: number,
  signal?: AbortSignal,
): Promise<CaseToggleReceipt> {
  assertUuid(id, 'case id')
  assertPositiveSeq(expectedSeq)
  const query = new URLSearchParams({ expected_seq: String(expectedSeq) })
  const data = await requestJson(`/cases/${encodeURIComponent(id)}/pending-delete?${query}`, 200, {
    method: 'DELETE',
    signal,
  })
  if (!isRecord(data) || data.id !== id || typeof data.changed !== 'boolean') {
    invalidResponse(200)
  }
  return { id: data.id, changed: data.changed }
}

export async function linkKnowledge(
  caseId: string,
  targetKind: KnowledgeCaseKind,
  targetId: string,
  signal?: AbortSignal,
): Promise<CaseLinkReceipt> {
  assertUuid(caseId, 'case id')
  assertUuid(targetId, `${targetKind} id`)
  const data = await requestJson(
    `/cases/${encodeURIComponent(caseId)}/links/${targetKind}/${encodeURIComponent(targetId)}`,
    200,
    { method: 'PUT', signal },
  )
  if (!isRecord(data) || !isId(data.id) || typeof data.changed !== 'boolean') {
    invalidResponse(200)
  }
  return { id: data.id, changed: data.changed }
}

export async function unlinkKnowledge(
  caseId: string,
  targetKind: KnowledgeCaseKind,
  targetId: string,
  signal?: AbortSignal,
): Promise<CaseUnlinkReceipt> {
  assertUuid(caseId, 'case id')
  assertUuid(targetId, `${targetKind} id`)
  const data = await requestJson(
    `/cases/${encodeURIComponent(caseId)}/links/${targetKind}/${encodeURIComponent(targetId)}`,
    200,
    { method: 'DELETE', signal },
  )
  if (!isRecord(data) || typeof data.changed !== 'boolean') {
    invalidResponse(200)
  }
  return { changed: data.changed }
}

export async function linkCase(
  fromCaseId: string,
  toCaseId: string,
  kind: CaseRelationKind,
  signal?: AbortSignal,
): Promise<CaseLinkReceipt> {
  assertUuid(fromCaseId, 'from case id')
  assertUuid(toCaseId, 'to case id')
  if (fromCaseId.toLowerCase() === toCaseId.toLowerCase()) {
    throw new ApiError({
      status: 422,
      code: 'case_self_link',
      message: translate(getActiveLocale(), 'error.code.case_self_link'),
    })
  }
  const data = await requestJson(
    `/cases/${encodeURIComponent(fromCaseId)}/links/case/${encodeURIComponent(toCaseId)}/${kind}`,
    200,
    { method: 'PUT', signal },
  )
  if (!isRecord(data) || !isId(data.id) || typeof data.changed !== 'boolean') {
    invalidResponse(200)
  }
  return { id: data.id, changed: data.changed }
}

export async function unlinkCase(
  fromCaseId: string,
  toCaseId: string,
  kind: CaseRelationKind,
  signal?: AbortSignal,
): Promise<CaseUnlinkReceipt> {
  assertUuid(fromCaseId, 'from case id')
  assertUuid(toCaseId, 'to case id')
  const data = await requestJson(
    `/cases/${encodeURIComponent(fromCaseId)}/links/case/${encodeURIComponent(toCaseId)}/${kind}`,
    200,
    { method: 'DELETE', signal },
  )
  if (!isRecord(data) || typeof data.changed !== 'boolean') {
    invalidResponse(200)
  }
  return { changed: data.changed }
}

export async function getDeletionImpact(id: string, signal?: AbortSignal): Promise<DeletionImpact> {
  assertUuid(id, 'case id')
  const data = await requestJson(`/cases/${encodeURIComponent(id)}/deletion-impact`, 200, {
    method: 'GET',
    signal,
  })
  return decodeDeletionImpact(data, id)
}

export async function listDeletionImpactPeers(
  id: string,
  params: {
    group: DeletionImpactGroup
    expectedSeq: number
    cursor?: string | null
    limit?: number
  },
  signal?: AbortSignal,
): Promise<DeletionImpactPage> {
  assertUuid(id, 'case id')
  assertPositiveSeq(params.expectedSeq)
  const query = new URLSearchParams({
    group: params.group,
    expected_seq: String(params.expectedSeq),
  })
  if (params.cursor) query.set('cursor', params.cursor)
  if (params.limit !== undefined) query.set('limit', String(params.limit))
  const data = await requestJson(
    `/cases/${encodeURIComponent(id)}/deletion-impact?${query}`,
    200,
    { method: 'GET', signal },
  )
  if (
    !isRecord(data) ||
    !isPositiveSeq(data.seq) ||
    typeof data.group !== 'string' ||
    !impactGroups.has(data.group) ||
    !Array.isArray(data.items) ||
    !(data.next_cursor === null || typeof data.next_cursor === 'string')
  ) {
    invalidResponse(200)
  }
  const returnedGroup = data.group as DeletionImpactGroup
  return {
    seq: data.seq,
    group: returnedGroup,
    items: data.items.map((item) => decodePeerForGroup(returnedGroup, item)),
    next_cursor: data.next_cursor,
  }
}

export async function deleteCase(
  id: string,
  expectedSeq: number,
  signal?: AbortSignal,
): Promise<void> {
  assertUuid(id, 'case id')
  assertPositiveSeq(expectedSeq)
  const query = new URLSearchParams({ expected_seq: String(expectedSeq) })
  await requestNoContent(`/cases/${encodeURIComponent(id)}?${query}`, {
    method: 'DELETE',
    signal,
  })
}
