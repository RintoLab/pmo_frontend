import { api } from '@/api/client'
import { ApiError } from '@/api/errors'
import { getActiveLocale, translate } from '@/i18n'

export type SourceAudit = {
  channel: string
  topic_id?: string | null
  source?: string | null
}

type ConfirmationAudit = {
  confirmed_at: string | null
  confirmed_by: string | null
}

type ArchiveAudit = {
  archived_at: string | null
  archived_by: string | null
}

export type Habit = ConfirmationAudit & ArchiveAudit & {
  id: string
  content_seq: number
  body: string
  reference: string | null
  registered_at: string
  registered_via: SourceAudit
}

export type Skill = {
  id: string
  name: string
  artifact_ref: string
  recorded_at: string
  content_seq: number
  approved: boolean
  approved_at: string | null
}

export type HabitDetail = Habit & { skills: Skill[] }
export type SkillDetail = Skill & {
  body: string | null
  approved_by: string | null
  recorded_via: SourceAudit
  sources: {
    habit_id: string
    content_seq: number | null
    fully_covered: boolean
    latest_content_seq: number
    review_needed: boolean
  }[]
}

export type FactRevision = ConfirmationAudit & {
  id: string
  base_revision_id: string | null
  statement: string
  evidence: string | null
  proposed_at: string
  proposed_via: SourceAudit
  state: 'current' | 'pending' | 'historical' | 'stale'
}

export type Fact = ArchiveAudit & {
  id: string
  subject: string
  applies_to: string | null
  current_revision_id: string | null
  registered_via: SourceAudit
}

export type FactDetail = Fact & {
  current: FactRevision | null
  pending: FactRevision[]
  history: FactRevision[]
}

export type FactMatch = {
  fact_id: string
  revision_id: string
  subject: string
  statement: string
  applies_to: string | null
  evidence: { fact_id: string; revision_id: string }
}

function factsPath(projectId: string) {
  return `/projects/${encodeURIComponent(projectId)}/facts`
}

function invalidResponse(): never {
  throw new ApiError({
    status: 200,
    code: 'invalid_response',
    message: translate(getActiveLocale(), 'knowledge.invalidResponse'),
  })
}

async function readList<T>(path: string, signal?: AbortSignal) {
  const data = await api.get<T[]>(path, signal)
  if (!Array.isArray(data)) invalidResponse()
  return data
}

function isTimestampOrNull(value: unknown) {
  return value === null || typeof value === 'string'
}

type LibraryRecord = { habit: Habit; fact: FactDetail; skill: Skill }
type LibraryDetail = { habit: HabitDetail; fact: FactDetail; skill: SkillDetail }
type LibraryTab = keyof LibraryRecord
export type LibraryFilters = { confirmed?: boolean; archived?: boolean; labelId?: string }
export type LibraryLabel = { id: string; name: string; value: string }
export type KnowledgeChange = {
  action: string
  version: { content_seq?: number; revision_id?: string }
  performed_at: string
  operator_id: string | null
  channel: string
  channel_subject: string | null
}

function isLabels(labels: unknown): labels is LibraryLabel[] {
  return Array.isArray(labels) && labels.every(label =>
    typeof label?.id === 'string' && typeof label.name === 'string' && typeof label.value === 'string')
}

export async function listKnowledge<T extends LibraryTab>(tab: T, filters: LibraryFilters, signal?: AbortSignal) {
  const query = new URLSearchParams({ tab })
  if (filters.labelId) query.set('label_id', filters.labelId)
  if (filters.confirmed !== undefined) query.set('confirmed', String(filters.confirmed))
  if (filters.archived !== undefined) query.set('archived', String(filters.archived))

  const data = await api.get<{ tab: T; records: LibraryRecord[T][]; labels: LibraryLabel[] }>(
    `/knowledge-library?${query}`, signal,
  )
  if (data?.tab !== tab || !Array.isArray(data.records) || !isLabels(data.labels)) invalidResponse()
  return data
}

export async function getKnowledge<T extends LibraryTab>(tab: T, id: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ tab, id })
  const data = await api.get<{ tab: T; detail: LibraryDetail[T]; labels: LibraryLabel[]; changes: KnowledgeChange[] }>(
    `/knowledge-library?${query}`, signal,
  )
  if (data?.tab !== tab || data.detail?.id !== id || !isLabels(data.labels) ||
    !Array.isArray(data.changes) || !canDisplayDetail(tab, data.detail)) invalidResponse()
  return data
}

function canDisplayDetail(tab: LibraryTab, detail: LibraryDetail[LibraryTab]) {
  if (tab === 'habit' && 'skills' in detail) {
    return typeof detail.body === 'string' && isVersion(detail.content_seq) &&
      isTimestampOrNull(detail.confirmed_at) && isTimestampOrNull(detail.archived_at) && Array.isArray(detail.skills)
  }
  if (tab === 'skill' && 'sources' in detail) {
    return isVersion(detail.content_seq) && typeof detail.approved === 'boolean' &&
      (detail.body === null || typeof detail.body === 'string') && Array.isArray(detail.sources)
  }
  if (tab !== 'fact' || !('pending' in detail)) return false
  const fact = detail
  return isTimestampOrNull(fact.archived_at) &&
    (fact.current_revision_id === null ? fact.current === null :
      typeof fact.current_revision_id === 'string' && fact.current?.id === fact.current_revision_id) &&
    Array.isArray(fact.pending) && Array.isArray(fact.history) &&
    fact.pending.every(revision => typeof revision?.id === 'string' && typeof revision.statement === 'string' &&
      revision.state === 'pending' && revision.confirmed_at === null && revision.base_revision_id === fact.current_revision_id)
}

function isVersion(seq: number) {
  return Number.isSafeInteger(seq) && seq > 0
}

// Compatibility for bookmarked project-scoped lists and searches only. Detail reads use the library projection.
export function listFacts(projectId: string, pending: boolean, signal?: AbortSignal) {
  const query = pending ? '?state=pending&archived=false' : ''
  return readList<Fact>(`${factsPath(projectId)}${query}`, signal)
}

export function searchFacts(projectId: string, q: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ q })
  return readList<FactMatch>(`${factsPath(projectId)}/search?${query}`, signal)
}

export type ConfirmationStatus = 'confirmed' | 'already_confirmed'

async function confirm(tab: LibraryTab, id: string, body: object, version: number | string): Promise<ConfirmationStatus> {
  const data = await api.post<Record<string, unknown>>(
    `/${tab}s/${encodeURIComponent(id)}/confirm`, body,
  )
  const idField = tab === 'habit' ? 'id' : `${tab}_id`
  const versionField = tab === 'fact' ? 'current_revision_id' : 'content_seq'
  if (data?.[idField] !== id || data[versionField] !== version ||
    (data.status !== 'confirmed' && data.status !== 'already_confirmed')) invalidResponse()
  return data.status
}

export function confirmHabit(id: string, expectedContentSeq: number) {
  return confirm('habit', id, { expected_content_seq: expectedContentSeq }, expectedContentSeq)
}

export function confirmSkill(id: string, expectedContentSeq: number) {
  return confirm('skill', id, { expected_content_seq: expectedContentSeq }, expectedContentSeq)
}

export function confirmFact(id: string, revisionId: string, expectedCurrentRevisionId: string | null) {
  return confirm('fact', id, { revision_id: revisionId, expected_current_revision_id: expectedCurrentRevisionId }, revisionId)
}
