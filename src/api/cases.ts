import { libraryPage, setLibraryPage, updatedTime } from './libraryPage'
import { apiResponse, type RequestOptions } from './client'
import { ApiError, parseApiError } from './errors'
import { isId, isLabels, type Label } from './labels'
import type { RevisionRef } from './revisionDiscussion'
import type { ScopedBlockOperation } from '@/types/documentPolicy'
import type { WorkingBlock } from '@/types/docs'

export type Page<T> = { items: T[]; next_cursor: string | null }
export type CaseSummary = { id: string; revision_id: string; title: string; pending_delete: boolean }
export type CaseText = CaseSummary & { markdown: string }
export type KnowledgeTarget = 'facts' | 'habits'
type KnowledgePeerBase = {
  id: string; type: 'fact' | 'habit'; revision_id: string; status: 'confirmed' | 'pending'; content_seq?: number
}
export type DedicatedKnowledgePeer = KnowledgePeerBase & {
  content_source: 'dedicated'; title: string; markdown: string
}
export type KnowledgePeer = DedicatedKnowledgePeer
export type CaseDetail = CaseText & {
  contentRef: RevisionRef
  creator_id: string | null; inserted_at: string; labels: Label[];
  facts?: KnowledgePeer[]; habits?: KnowledgePeer[]
}
export type CaseEdit = CaseSummary & { contentRef: RevisionRef; blocks: WorkingBlock[] }
export type CaseRevision = {
  revision_id: string
  contentRef: RevisionRef
  parent_revision_id: string | null
  creator_id: string | null
  inserted_at: string
}
export type CaseRevisionContent = { id: string; revision_id: string; contentRef: RevisionRef; title: string; blocks: WorkingBlock[] }
export type ImpactGroup = KnowledgeTarget | 'labels'
export const impactGroups: readonly ImpactGroup[] = ['facts', 'habits', 'labels']
export type ImpactPeer = { id: string; title?: string | null; subject?: string | null; status?: string }
export type DeletionImpactCounts = Record<ImpactGroup, number> & {
  annotations: number
  annotation_replies: number
  attachment_references: number
}
export type DeletionImpact = CaseSummary & {
  revision_count: number; impact_version: string;
  counts: DeletionImpactCounts; groups: Record<ImpactGroup, Page<ImpactPeer>>
}

type CaseQuery = { q?: string; ids?: readonly string[]; match?: 'all' | 'any'; pending?: boolean; cursor?: string }
const cases = '/cases'
const path = (id: string) => `${cases}/${encodeURIComponent(id)}`
const routes = new Set<string>(impactGroups)

export const object = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const str = (x: unknown): x is string => typeof x === 'string'
const nullableText = (x: unknown): x is string | null => x === null || str(x)
const nullableId = (x: unknown): x is string | null => x === null || isId(x)
const count = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0
export function invalidCaseResponse(): never {
  throw new ApiError({ status: 200, code: 'invalid_response', message: 'Invalid or incomplete response. Reload to check the current record.' })
}

function array<T>(x: unknown, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(x)) invalidCaseResponse()
  return x.map(parse)
}

async function request<T>(url: string, status: number, parse: (x: unknown) => T, options: RequestOptions = {}): Promise<T> {
  const r = await apiResponse(url, { ...options, cache: 'no-store', redirect: 'error' })
  if (!r.ok) throw await parseApiError(r)
  if (r.status !== status) invalidCaseResponse()
  if (status === 204) return parse(undefined)
  if (r.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') invalidCaseResponse()
  return parse(await r.json().catch(invalidCaseResponse))
}

function page<T>(x: unknown, parse: (item: unknown) => T): Page<T> {
  if (!object(x) || !(x.next_cursor === null || str(x.next_cursor) && x.next_cursor.length)) invalidCaseResponse()
  return { items: array(x.items, parse), next_cursor: x.next_cursor }
}

const physicalFields = ['document_id', 'content_document_id', 'document_revision_id'] as const
const legacyOnlyFields = ['subject', 'applies_to', 'statement', 'evidence'] as const
const hasAny = (x: Record<string, unknown>, keys: readonly string[]) => keys.some(key => key in x)

function summaryFields(x: Record<string, unknown>): CaseSummary {
  if ('document_id' in x || !isId(x.id) || !isId(x.revision_id) || !str(x.title) || typeof x.pending_delete !== 'boolean') invalidCaseResponse()
  return { id: x.id, revision_id: x.revision_id, title: x.title, pending_delete: x.pending_delete }
}

function contentRef(x: Record<string, unknown>, expectedRevisionId: string): RevisionRef {
  if ('document_id' in x || !isId(x.content_document_id) || !isId(x.document_revision_id) || x.document_revision_id !== expectedRevisionId) {
    invalidCaseResponse()
  }
  return { documentId: x.content_document_id, revisionId: x.document_revision_id }
}

function summary(x: unknown): CaseSummary {
  if (!object(x) || hasAny(x, physicalFields)) invalidCaseResponse()
  return summaryFields(x)
}

export function caseText(x: unknown): CaseText {
  if (!object(x) || !str(x.markdown)) invalidCaseResponse()
  return { ...summary(x), markdown: x.markdown }
}

function reversePeer(x: unknown, habit: boolean): KnowledgePeer {
  const expectedType = habit ? 'habit' : 'fact'
  if (!object(x) || hasAny(x, physicalFields) || 'cases' in x || !isId(x.id) || !isId(x.revision_id) ||
      (x.status !== 'confirmed' && x.status !== 'pending') || x.type !== expectedType) invalidCaseResponse()
  let seq: number | undefined
  if (habit) {
    if (!count(x.content_seq) || !x.content_seq) invalidCaseResponse()
    seq = x.content_seq
  }
  const base: KnowledgePeerBase = { id: x.id, type: expectedType, revision_id: x.revision_id, status: x.status, ...(seq === undefined ? {} : { content_seq: seq }) }
  if (x.content_source === 'dedicated') {
    if (hasAny(x, legacyOnlyFields) || !str(x.title) || !str(x.markdown)) invalidCaseResponse()
    return { ...base, content_source: 'dedicated', title: x.title, markdown: x.markdown }
  }
  invalidCaseResponse()
}

function distinctPeers(value: unknown, habit: boolean): KnowledgePeer[] {
  const rows = array(value, peer => reversePeer(peer, habit))
  if (new Set(rows.map(row => row.id)).size !== rows.length) invalidCaseResponse()
  return rows
}

function blocks(value: unknown) {
  const rows = array(value, (block): WorkingBlock => {
    if (!object(block) || !isId(block.block_id) || !str(block.content)) invalidCaseResponse()
    return { block_id: block.block_id, content: block.content }
  })
  if (new Set(rows.map(b => b.block_id)).size !== rows.length) invalidCaseResponse()
  return rows
}

function writeReceipt(x: unknown, id?: string) {
  if (!object(x) || !isId(x.id) || id && x.id !== id || typeof x.changed !== 'boolean') invalidCaseResponse()
  return { id: x.id, changed: x.changed }
}

function caseParams({ q, ids, match, pending, cursor }: CaseQuery) {
  const p = new URLSearchParams()
  if (q?.trim()) p.set('q', q.trim())
  if (ids?.length) {
    p.set('label_ids', [...new Set(ids)].join(','))
    p.set('label_match', match ?? 'all')
  }
  if (pending !== undefined) p.set('pending_delete', String(pending))
  if (cursor) p.set('cursor', cursor)
  return p
}

function caseListUrl(p: URLSearchParams) {
  return `${cases}${p.has('q') ? '/search' : ''}${p.size ? `?${p}` : ''}`
}

export function listCases(query: CaseQuery, signal?: AbortSignal) {
  return request(caseListUrl(caseParams(query)), 200, x => page(x, summary), { signal })
}

export function listCasePage(query: Omit<CaseQuery, 'cursor'>, pagination: URLSearchParams, signal: AbortSignal) {
  const params = caseParams(query)
  const requestedPage = setLibraryPage(params, pagination)
  return request(caseListUrl(params), 200, wire => {
    if (!object(wire)) invalidCaseResponse()
    const records = array(wire.items, row => {
      if (!object(row)) invalidCaseResponse()
      return { ...summary(row), updated: updatedTime(row.updated_at) }
    })
    return { ...libraryPage(wire, requestedPage), records }
  }, { signal })
}

export function getCase(id: string, signal?: AbortSignal) {
  return request(path(id), 200, (x): CaseDetail => {
    if (!object(x) || x.id !== id || !str(x.markdown) || !nullableId(x.creator_id) || !str(x.inserted_at) || !isLabels(x.labels)) invalidCaseResponse()
    const base = summaryFields(x)
    return { ...base, markdown: x.markdown, contentRef: contentRef(x, base.revision_id),
      creator_id: x.creator_id, inserted_at: x.inserted_at, labels: x.labels,
      ...('facts' in x ? { facts: distinctPeers(x.facts, false) } : {}),
      ...('habits' in x ? { habits: distinctPeers(x.habits, true) } : {}) }
  }, { signal })
}

export function getCaseEdit(id: string, signal?: AbortSignal) {
  return request(`${path(id)}?scope=content`, 200, (x): CaseEdit => {
    if (!object(x) || x.id !== id) invalidCaseResponse()
    const base = summaryFields(x)
    return { ...base, contentRef: contentRef(x, base.revision_id), blocks: blocks(x.blocks) }
  }, { signal })
}

export function listCaseRevisions(id: string, cursor?: string, signal?: AbortSignal) {
  return request(`${path(id)}/revisions${cursor ? `?${new URLSearchParams({ cursor })}` : ''}`, 200, x => page(x, (r): CaseRevision => {
    if (!object(r) || !isId(r.revision_id) || !nullableId(r.parent_id) || !nullableId(r.creator_id) || !str(r.inserted_at)) invalidCaseResponse()
    return { revision_id: r.revision_id, contentRef: contentRef(r, r.revision_id), parent_revision_id: r.parent_id, creator_id: r.creator_id, inserted_at: r.inserted_at }
  }), { signal })
}

export function getCaseRevision(id: string, rev: string, signal?: AbortSignal) {
  return request(`${path(id)}/revisions/${encodeURIComponent(rev)}`, 200, (x): CaseRevisionContent => {
    if (!object(x) || x.id !== id || x.revision_id !== rev || !str(x.title)) invalidCaseResponse()
    return { id, revision_id: rev, contentRef: contentRef(x, rev), title: x.title, blocks: blocks(x.blocks) }
  }, { signal })
}

export function registerCase(body: { request_id: string; title: string; markdown: string }) {
  return request(cases, 201, x => {
    if (!object(x) || !isId(x.id) || !isId(x.revision_id) || typeof x.replayed !== 'boolean') invalidCaseResponse()
    return { id: x.id, revision_id: x.revision_id, replayed: x.replayed }
  }, { method: 'POST', body })
}

export function updateCase(id: string, body: { base_revision_id: string; title?: string; block_ops?: ScopedBlockOperation[] }) {
  return request(path(id), 200, x => {
    if (!object(x) || !isId(x.revision_id)) invalidCaseResponse()
    return { ...writeReceipt(x, id), revision_id: x.revision_id }
  }, { method: 'PATCH', body })
}

export function getCaseLabels(id: string, signal?: AbortSignal) {
  return request(`${path(id)}/labels`, 200, x => {
    if (!object(x) || !isLabels(x.data)) invalidCaseResponse()
    return x.data
  }, { signal })
}

export function setCaseLink(id: string, group: ImpactGroup, peer: string, linked: boolean) {
  return request(`${path(id)}/${group}/${encodeURIComponent(peer)}`, 200, x => writeReceipt(x, id), { method: linked ? 'PUT' : 'DELETE' })
}

export function markCase(id: string, pending: boolean, requestId: string) {
  return request(`${path(id)}/pending-delete`, 200, x => {
    if (!object(x) || typeof x.replayed !== 'boolean') invalidCaseResponse()
    return { ...writeReceipt(x, id), replayed: x.replayed }
  }, { method: pending ? 'PUT' : 'DELETE', headers: { 'Idempotency-Key': requestId } })
}

function impactPeer(group: ImpactGroup, x: unknown): ImpactPeer {
  if (group === 'labels') {
    const options = [x]
    if (!isLabels(options)) invalidCaseResponse()
    const label = options[0]
    return { id: label.id, title: `${label.name}: ${label.value}` }
  }
  if (!object(x) || hasAny(x, physicalFields) || !isId(x.id) || !('title' in x || 'subject' in x) ||
      'title' in x && !nullableText(x.title) || 'subject' in x && !nullableText(x.subject) ||
      !str(x.status)) invalidCaseResponse()
  return { id: x.id, title: nullableText(x.title) ? x.title : undefined,
    subject: nullableText(x.subject) ? x.subject : undefined, status: x.status }
}

export function getDeletionImpact(id: string, signal?: AbortSignal) {
  return request(`${path(id)}/deletion-impact`, 200, (x): DeletionImpact => {
    if (!object(x) || x.id !== id || !str(x.impact_version) || !x.impact_version || !count(x.revision_count) || !x.revision_count ||
        !object(x.counts) || !object(x.groups)) invalidCaseResponse()
    const { facts, habits, labels, annotations, annotation_replies, attachment_references } = x.counts
    if (!count(facts) || !count(habits) || !count(labels) ||
        !count(annotations) || !count(annotation_replies) || !count(attachment_references)) invalidCaseResponse()
    return { ...summary(x), revision_count: x.revision_count, impact_version: x.impact_version,
      counts: { facts, habits, labels, annotations, annotation_replies, attachment_references }, groups: {
        facts: page(x.groups.facts, y => impactPeer('facts', y)), habits: page(x.groups.habits, y => impactPeer('habits', y)),
        labels: page(x.groups.labels, y => impactPeer('labels', y)),
      } }
  }, { signal })
}

export function getImpactPage(id: string, group: ImpactGroup, cursor: string, expected: string, signal?: AbortSignal) {
  const q = new URLSearchParams({ group, cursor, expected_impact: expected })
  return request(`${path(id)}/deletion-impact?${q}`, 200, x => {
    if (!object(x) || x.id !== id || x.group !== group || !routes.has(group) || x.impact_version !== expected) invalidCaseResponse()
    return page(x, y => impactPeer(group, y))
  }, { signal })
}

export function deleteCase(id: string, expected: string) {
  return request(`${path(id)}?${new URLSearchParams({ expected_impact: expected })}`, 204, () => undefined, { method: 'DELETE' })
}
