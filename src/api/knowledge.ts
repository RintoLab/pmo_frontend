import { api, apiRequest } from '@/api/client'
import { ApiError } from '@/api/errors'
import { config } from '@/config'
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

export type ConfirmationSession = { csrf_token: string; expiresAt: number }

type HabitFilters = { confirmed?: boolean; archived?: boolean }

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

export function listSkills(signal?: AbortSignal) {
  return readList<Skill>('/skills', signal)
}

export async function getSkill(id: string, signal?: AbortSignal) {
  const data = await api.get<SkillDetail>(`/skills/${encodeURIComponent(id)}`, signal)
  if (data?.id !== id || !Array.isArray(data.habits)) invalidResponse()
  return data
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

export async function getConfirmationConfigured(signal?: AbortSignal) {
  const data = await apiRequest<{ configured?: unknown } | null>('/confirmation-session', {
    signal,
    credentials: 'omit',
  })
  if (typeof data?.configured !== 'boolean') invalidResponse()
  return data.configured
}

export function canUseConfirmationSession() {
  const { location } = globalThis
  if (location?.protocol !== 'https:') return false
  try {
    const apiUrl = new URL(config.apiBaseUrl, location.href)
    return apiUrl.origin === location.origin && !apiUrl.username && !apiUrl.password
  } catch {
    return false
  }
}

function confirmationRequest<T>(path: string, body: unknown, csrfToken?: string, signal?: AbortSignal) {
  if (!canUseConfirmationSession()) {
    throw new ApiError({
      status: 0,
      code: 'confirmation_https_required',
      message: translate(getActiveLocale(), 'knowledge.session.https'),
    })
  }
  return apiRequest<T>(path, {
    method: 'POST',
    body,
    signal,
    redirect: 'error',
    credentials: 'same-origin',
    headers: csrfToken ? { 'X-CSRF-Token': csrfToken } : undefined,
  })
}

export async function startConfirmationSession(credential: string, signal?: AbortSignal) {
  const startedAt = Date.now()
  const data = await confirmationRequest<{ csrf_token: string; expires_in: number }>(
    '/confirmation-session', { confirmation_token: credential }, undefined, signal,
  )
  if (typeof data?.csrf_token !== 'string' || !data.csrf_token ||
    !Number.isSafeInteger(data.expires_in) || data.expires_in <= 0) invalidResponse()
  return { csrf_token: data.csrf_token, expiresAt: startedAt + data.expires_in * 1000 }
}

export function confirmHabit(id: string, csrfToken: string) {
  return confirmationRequest(`/habits/${encodeURIComponent(id)}/confirm`, {}, csrfToken)
}

export function confirmFact(
  projectId: string,
  id: string,
  revisionId: string,
  expectedCurrentRevisionId: string | null,
  csrfToken: string,
) {
  return confirmationRequest(
    `${factPath(projectId, id)}/revisions/${encodeURIComponent(revisionId)}/confirm`,
    { expected_current_revision_id: expectedCurrentRevisionId },
    csrfToken,
  )
}

export function archiveFact(projectId: string, id: string, csrfToken: string) {
  return confirmationRequest(`${factsPath(projectId)}/archive`, { ids: [id] }, csrfToken)
}
