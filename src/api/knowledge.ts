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
}

export type HabitDetail = Habit & { skills: Skill[] }
export type SkillDetail = Skill & { habits: Habit[] }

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
  project_id: string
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

type HabitFilters = { confirmed?: boolean; archived?: boolean; labelId?: string }
export type HabitLabel = { id: string; name: string; value: string }
export type LabelSelector = { label_id: string; name?: never; value?: never } | { name: string; value: string; label_id?: never }

function factsPath(projectId: string) {
  return `/projects/${encodeURIComponent(projectId)}/facts`
}

function factPath(projectId: string, id: string) {
  return `${factsPath(projectId)}/${encodeURIComponent(id)}`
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

export function listHabits(filters: HabitFilters, signal?: AbortSignal) {
  const query = new URLSearchParams()
  if (filters.confirmed !== undefined) query.set('confirmed', String(filters.confirmed))
  if (filters.archived !== undefined) query.set('archived', String(filters.archived))
  if (filters.labelId) query.set('label_id', filters.labelId)
  return readList<Habit>(query.size ? `/habits?${query}` : '/habits', signal)
}

export async function getHabit(id: string, signal?: AbortSignal) {
  const data = await api.get<HabitDetail>(`/habits/${encodeURIComponent(id)}`, signal)
  if (
    data?.id !== id || typeof data.body !== 'string' ||
    !isTimestampOrNull(data.confirmed_at) || !isTimestampOrNull(data.archived_at) ||
    !Array.isArray(data.skills)
  ) invalidResponse()
  return data
}

function labelsPath(habitId: string) {
  return `/habits/${encodeURIComponent(habitId)}/labels`
}

function isLabel(label: unknown): label is HabitLabel {
  return typeof label === 'object' && label !== null && 'id' in label && typeof label.id === 'string' &&
    'name' in label && typeof label.name === 'string' && 'value' in label && typeof label.value === 'string'
}

async function readLabels(path: string, signal?: AbortSignal) {
  const data = await readList<unknown>(path, signal)
  if (!data.every(isLabel)) invalidResponse()
  return data
}

export const listLabels = (signal?: AbortSignal) => readLabels('/labels', signal)
export const listHabitLabels = (id: string, signal?: AbortSignal) => readLabels(labelsPath(id), signal)

export async function bindHabitLabel(id: string, selector: LabelSelector, signal?: AbortSignal) {
  const label = await api.post<unknown>(labelsPath(id), selector, signal)
  if (!isLabel(label)) invalidResponse()
  return label
}

export async function unbindHabitLabel(id: string, labelId: string, signal?: AbortSignal) {
  const result = await api.deleteJson<{ unbound: boolean }>(`${labelsPath(id)}/${encodeURIComponent(labelId)}`, signal)
  if (typeof result?.unbound !== 'boolean') invalidResponse()
  return result
}

export function listSkills(signal?: AbortSignal) {
  return readList<Skill>('/skills', signal)
}

export async function getSkill(id: string, signal?: AbortSignal) {
  const data = await api.get<SkillDetail>(`/skills/${encodeURIComponent(id)}`, signal)
  if (data?.id !== id || !Array.isArray(data.habits)) invalidResponse()
  return data
}

export function listLibraryFacts(labelId: string, signal?: AbortSignal) {
  const query = labelId ? `?${new URLSearchParams({ label_id: labelId })}` : ''
  return readList<Fact>(`/facts${query}`, signal)
}

export function listFacts(projectId: string, pending: boolean, signal?: AbortSignal) {
  const query = pending ? '?state=pending&archived=false' : ''
  return readList<Fact>(`${factsPath(projectId)}${query}`, signal)
}

export async function getFact(projectId: string, id: string, signal?: AbortSignal) {
  const data = await api.get<FactDetail>(factPath(projectId, id), signal)
  if (
    data?.id !== id || data.project_id !== projectId || !isTimestampOrNull(data.archived_at) ||
    (data.current_revision_id !== null && typeof data.current_revision_id !== 'string') ||
    (data.current_revision_id === null ? data.current !== null : data.current?.id !== data.current_revision_id) ||
    !Array.isArray(data.pending) || !Array.isArray(data.history) ||
    data.pending.some((revision) =>
      typeof revision?.id !== 'string' || typeof revision.statement !== 'string' ||
      revision.state !== 'pending' || revision.confirmed_at !== null || revision.base_revision_id !== data.current_revision_id
    )
  ) invalidResponse()
  return data
}

export function searchFacts(projectId: string, q: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ q })
  return readList<FactMatch>(`${factsPath(projectId)}/search?${query}`, signal)
}

export function confirmHabit(id: string) {
  return api.post(`/habits/${encodeURIComponent(id)}/confirm`, {})
}

export function confirmFact(
  projectId: string,
  id: string,
  revisionId: string,
  expectedCurrentRevisionId: string | null,
) {
  return api.post(
    `${factPath(projectId, id)}/revisions/${encodeURIComponent(revisionId)}/confirm`,
    { expected_current_revision_id: expectedCurrentRevisionId },
  )
}

export function archiveFact(projectId: string, id: string) {
  return api.post(`${factsPath(projectId)}/archive`, { ids: [id] })
}
