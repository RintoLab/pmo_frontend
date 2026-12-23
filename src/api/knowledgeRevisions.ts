import { api, apiBlob, apiRequest } from './client'
import { caseText, type CaseText } from './cases'
import { ApiError } from './errors'
import { isLabels } from './labels'
import type { FactClassification, KnowledgeChange } from './knowledge'
import { readChainProblem, sameRevision, type DiscussionAnchor, type DiscussionReceipt, type KnowledgeObject, type KnowledgeRevisionIdentity } from '@/lib/businessRevision'
import type { VisibleDiscussion } from '@/lib/businessRevisionView'
import { getActiveLocale, translate } from '@/i18n'

const classifications: readonly FactClassification[] = ['current_confirmed', 'current_pending', 'superseded', 'historical_confirmed', 'rejected']
const utf8 = new TextEncoder()
const encode = encodeURIComponent
const resourcePath = (target: KnowledgeObject) => `/${target.source}s/${encode(target.id)}`
const directoryPath = (target: KnowledgeObject) => resourcePath(target) + '/revisions'
const exactPath = (target: KnowledgePin) => `${directoryPath(target)}/${encode(target.revisionId)}`
const threadsPath = (target: KnowledgePin) => exactPath(target) + '/annotations'
const threadPath = (target: KnowledgePin, root: string) => `${threadsPath(target)}/${encode(root)}`
export type KnowledgePin = KnowledgeObject & Readonly<{ revisionId: string }>
export type MarkdownDraft = Readonly<{ title: string; markdown: string }>
export type KnowledgeProposal = MarkdownDraft & Readonly<{
  request_id: string; base_revision_id: string | null; expected_pending_revision_id: string | null
}>
const invalid = (): never => { throw new ApiError({ status: 200, code: 'invalid_response', message: translate(getActiveLocale(), 'knowledge.invalidResponse') }) }
const record = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : invalid()
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : invalid()
const text = (v: unknown) => typeof v === 'string' ? v : invalid()
const id = (v: unknown) => /^[\w-]+$/.test(text(v)) ? text(v) : invalid()
const maybeId = (v: unknown) => v === null ? null : id(v)
const optionalText = (v: unknown) => v == null ? null : text(v)
const flag = (v: unknown) => typeof v === 'boolean' ? v : invalid()
const count = (v: unknown, min = 0) => typeof v === 'number' && Number.isSafeInteger(v) && v >= min ? v : invalid()
const nonempty = (v: unknown) => text(v).length ? text(v) : invalid()
const cursorValue = (v: unknown) => v === null ? null : nonempty(v)
const format = (v: unknown) => v === 'legacy' || v === 'dedicated' ? v : invalid()
const role = (v: unknown) => v === 'title' || v === 'body' ? v : invalid()
const match = (r: Record<string, unknown>, t: KnowledgeObject) => { if (r.type !== t.source || r.id !== t.id) invalid() }
const classification = (v: unknown) => classifications.find(c => c === v) ?? invalid()
const read = async (path: string, signal: AbortSignal) => {
  const wire = await apiRequest<unknown>(path, { signal, cache: 'no-store' })
  signal.throwIfAborted()
  return record(wire)
}

export function knowledgeRevisionPath(t: KnowledgePin, root?: string) {
  const query = new URLSearchParams()
  if (t.source === 'fact') query.set('fact', t.id)
  query.set('revision', t.revisionId)
  if (root) query.set('discussion', root)
  return `${t.source === 'fact' ? '/facts' : resourcePath(t)}?${query}`
}

function identity(target: KnowledgeObject, row: Record<string, unknown>): KnowledgeRevisionIdentity {
  const revisionId = id(row.revision_id)
  return target.source === 'habit'
    ? { source: 'habit', id: target.id, revisionId, contentSeq: count(row.content_seq, 1) }
    : { source: 'fact', id: target.id, revisionId }
}

function effective(raw: unknown, source: KnowledgeObject['source']) {
  const r = record(raw)
  const target = { source, id: id(r.id) }
  match(r, target)
  // Do not accept the old all-versions projection as an effective read.
  if (['pending', 'pending_revision_id', 'pending_count', 'revisions', 'latest_content_seq'].some(k => k in r)) invalid()
  return { revision: identity(target, r), format: format(r.content_source), title: text(r.title), excerpt: optionalText(r.excerpt),
    appliesTo: optionalText(r.applies_to), reference: optionalText(r.reference) }
}

function management(raw: unknown, source: KnowledgeObject['source']) {
  const r = record(raw)
  const target = { source, id: id(r.id) }
  match(r, target)
  const current = maybeId(r.current_revision_id), pending = maybeId(r.pending_revision_id)
  if (current !== null && current === pending) invalid()
  const canResubmit = flag(r.can_resubmit)
  const sourceFormat = format(r.content_source)
  if (canResubmit && (current !== null || pending !== null || sourceFormat !== 'dedicated')) invalid()
  return { target, current, pending, format: sourceFormat, title: text(r.title), canResubmit,
    contentSeq: source === 'habit' ? count(r.content_seq, 1) : undefined, archived: optionalText(r.archived_at) !== null }
}

function labels(raw: unknown) { return isLabels(raw) ? raw : invalid() }
export type KnowledgeManagement = ReturnType<typeof management>
export async function readKnowledgeList(source: KnowledgeObject['source'], params: URLSearchParams, signal: AbortSignal) {
  const query = new URLSearchParams(params)
  query.set('tab', source)
  const wire = await read(`/knowledge-library?${query}`, signal)
  if (wire.tab !== source || wire.projection === 'management') return invalid()
  return { records: list(wire.records).map(r => effective(r, source)), labels: labels(wire.labels) }
}

export async function readKnowledgeEffective(target: KnowledgeObject, signal: AbortSignal) {
  const wire = await read(`/knowledge-library?${new URLSearchParams({ tab: target.source, id: target.id })}`, signal)
  if (wire.tab !== target.source || wire.projection === 'management') return invalid()
  const detail = effective(wire.detail, target.source)
  if (detail.revision.id !== target.id) return invalid()
  // Raw event payloads are not consumed. Only use the fields already understood by RecordChanges.
  const changes: KnowledgeChange[] = list(wire.changes).map(raw => {
    const r = record(raw), v = record(r.version)
    if ((v.revision_id !== undefined && v.revision_id !== detail.revision.revisionId) ||
        (v.content_seq !== undefined && (detail.revision.source !== 'habit' || v.content_seq !== detail.revision.contentSeq))) return invalid()
    return { action: text(r.action), version: { revision_id: v.revision_id === undefined ? undefined : id(v.revision_id),
      content_seq: v.content_seq === undefined ? undefined : count(v.content_seq, 1) }, performed_at: text(r.performed_at),
      operator_id: optionalText(r.operator_id), channel: text(r.channel), channel_subject: optionalText(r.channel_subject) }
  })
  return { detail, labels: labels(wire.labels), changes }
}

export async function readKnowledgeManagement(source: KnowledgeObject['source'], cursor: string | null, signal: AbortSignal) {
  const query = new URLSearchParams({ tab: source, projection: 'management', limit: '20' })
  if (cursor !== null) query.set('cursor', cursor)
  const wire = await read(`/knowledge-library?${query}`, signal)
  if (wire.tab !== source || wire.projection !== 'management') return invalid()
  const rows = list(wire.records).map(r => management(r, source))
  if (rows.some(r => r.pending === null)) return invalid()
  return { rows, next: cursorValue(wire.next_cursor) }
}

export async function readManagementRecord(target: KnowledgeObject, signal: AbortSignal) {
  const query = new URLSearchParams({ tab: target.source, projection: 'management', id: target.id })
  const wire = await read(`/knowledge-library?${query}`, signal)
  if (wire.tab !== target.source || wire.projection !== 'management') return invalid()
  const detail = management(wire.detail, target.source)
  if (detail.target.id !== target.id) return invalid()
  return detail
}

export async function readKnowledgeDirectory(target: KnowledgeObject, options: { cursor?: string; contentSeq?: number }, signal: AbortSignal) {
  const query = new URLSearchParams()
  if (options.cursor !== undefined) query.set('cursor', options.cursor)
  if (options.contentSeq !== undefined) query.set('content_seq', String(options.contentSeq))
  const r = record((await read(`${directoryPath(target)}${query.size ? `?${query}` : ''}`, signal)).data)
  match(r, target)
  const rows = list(r.revisions).map(raw => {
    const row = record(raw)
    return { revision: identity(target, row), base: maybeId(row.base_revision_id), classification: classification(row.classification), proposedAt: optionalText(row.proposed_at) }
  })
  if (new Set(rows.map(r => r.revision.revisionId)).size !== rows.length) return invalid()
  return { rows, next: cursorValue(r.next_cursor) }
}

export type ExactKnowledge = ReturnType<typeof header> & (
  | { format: 'dedicated'; blocks: KnowledgeBlock[]; content: MarkdownDraft }
  | { format: 'legacy'; subject: string; statement: string; appliesTo: string | null; evidence: string | null }
)
type KnowledgeBlock = { id: string; role: 'title' | 'body'; content: string }
function decodeCases(r: Record<string, unknown>): CaseText[] | undefined {
  if (!('cases' in r)) return undefined
  const rows = list(r.cases).map(caseText)
  if (new Set(rows.map(row => row.id)).size !== rows.length) return invalid()
  return rows
}
function header(target: KnowledgePin, r: Record<string, unknown>, includeCases = false) {
  match(r, target)
  const revision = identity(target, r)
  if (revision.revisionId !== target.revisionId) return invalid()
  const cls = classification(r.classification)
  const archived = optionalText(r.archived_at) !== null
  const base = { revision, base: maybeId(r.base_revision_id), classification: cls, archived,
    creatorId: optionalText(r.creator_id ?? r.proposed_by), insertedAt: optionalText(r.inserted_at ?? r.proposed_at),
    currentRevisionId: undefined as string | null | undefined, pendingRevisionId: undefined as string | null | undefined,
    reviewable: undefined as boolean | undefined, cases: undefined as CaseText[] | undefined }
  if (!includeCases) return base
  const currentRevisionId = maybeId(r.current_revision_id)
  const pendingRevisionId = maybeId(r.pending_revision_id)
  const reviewable = flag(r.reviewable)
  if (reviewable !== (cls === 'current_pending') ||
      (reviewable && (archived || revision.revisionId !== pendingRevisionId)) ||
      (cls === 'current_confirmed' && revision.revisionId !== currentRevisionId)) return invalid()
  return { ...base, currentRevisionId, pendingRevisionId, reviewable, cases: decodeCases(r) }
}
function assembled(h: ReturnType<typeof header>, blocks: KnowledgeBlock[]): ExactKnowledge {
  if (blocks[0]?.role !== 'title' || blocks.slice(1).some(b => b.role !== 'body') ||
      new Set(blocks.map(b => b.id)).size !== blocks.length) return invalid()
  return { ...h, format: 'dedicated', blocks, content: { title: blocks[0].content, markdown: blocks.slice(1).map(b => b.content).join('') } }
}
async function readKnowledgeFragments(target: KnowledgePin, signal: AbortSignal): Promise<ExactKnowledge> {
  let cursor: string | null = null
  let first: ReturnType<typeof header> | undefined
  const seen = new Set<string>()
  const blocks: KnowledgeBlock[] = []
  do {
    const q = new URLSearchParams({ page: 'content' })
    if (cursor !== null) q.set('cursor', cursor)
    const r = record((await read(`${exactPath(target)}?${q}`, signal)).data)
    const h = header(target, r)
    if (r.content_source !== 'dedicated' || (first && (!sameRevision(h.revision, first.revision) || h.base !== first.base ||
        h.classification !== first.classification || h.archived !== first.archived || h.creatorId !== first.creatorId || h.insertedAt !== first.insertedAt))) return invalid()
    first ??= h
    let progress = false
    for (const raw of list(r.fragments)) {
      const part = record(raw), position = count(part.position), key = id(part.block_id), kind = role(part.role)
      const chunk = text(part.text), length = utf8.encode(chunk).length
      const existing = blocks[position]
      if (existing && !length) return invalid()
      if (position === blocks.length) blocks.push({ id: key, role: kind, content: '' })
      const block = blocks[position]
      if (!block || position !== blocks.length - 1 || block.id !== key || block.role !== kind) return invalid()
      const start = utf8.encode(block.content).length
      if (part.start_byte !== start || part.end_byte !== start + length) return invalid()
      block.content += chunk
      progress ||= length > 0
    }
    cursor = cursorValue(r.next_cursor)
    if (cursor !== null) {
      if (!progress || seen.has(cursor)) return invalid()
      seen.add(cursor)
    }
  } while (cursor !== null)
  return assembled(first, blocks)
}

export async function readKnowledgeExact(target: KnowledgePin, signal: AbortSignal, options?: { includeCases?: boolean }): Promise<ExactKnowledge> {
  const includeCases = options?.includeCases === true
  const path = includeCases ? `${exactPath(target)}?include_cases=true` : exactPath(target)
  for (let attempt = 0; ; attempt++) {
    try {
      const r = record((await read(path, signal)).data)
      const h = header(target, r, includeCases)
      if (r.content_source === 'legacy') return { ...h, format: 'legacy', subject: text(r.subject), statement: text(r.statement),
        appliesTo: optionalText(r.applies_to), evidence: optionalText(r.evidence) }
      if (r.content_source !== 'dedicated') return invalid()
      if (r.blocks !== undefined) return assembled(h, list(r.blocks).map((raw, i) => {
        const b = record(raw)
        if (b.position !== i) return invalid()
        return { id: id(b.block_id), role: role(b.role), content: text(b.content) }
      }))
      // Never fall back to ?page=content when include_cases=true: fragments omit cases.
      if (includeCases) return invalid()
      return await readKnowledgeFragments(target, signal)
    } catch (error) {
      if (signal.aborted) throw error
      if (!includeCases && error instanceof ApiError && error.status === 422 && (error.code === 'content_result_too_large' || error.code === 'knowledge_result_too_large')) {
        try { return await readKnowledgeFragments(target, signal) }
        catch (next) { if (attempt !== 0 || signal.aborted || readChainProblem(next) !== 'head-changed') throw next }
      } else if (attempt !== 0 || readChainProblem(error) !== 'head-changed') throw error
    }
  }
}

export async function readFixedHabit(idValue: string, contentSeq: number, signal: AbortSignal) {
  const target = { source: 'habit', id: idValue } as const
  const { rows, next } = await readKnowledgeDirectory(target, { contentSeq }, signal)
  const row = rows[0]
  const confirmed = (c: FactClassification) => c === 'current_confirmed' || c === 'historical_confirmed'
  if (rows.length !== 1 || next !== null || row.revision.source !== 'habit' ||
      row.revision.contentSeq !== contentSeq || !confirmed(row.classification)) return invalid()
  const exact = await readKnowledgeExact(row.revision, signal)
  if (!sameRevision(row.revision, exact.revision) || !confirmed(exact.classification)) return invalid()
  return exact
}

export async function readKnowledgeApproval(target: KnowledgePin, signal: AbortSignal) {
  const r = await read(`${exactPath(target)}/approval`, signal)
  match(r, target)
  if (r.revision_id !== target.revisionId) return invalid()
  return { base: maybeId(r.base_revision_id), canConfirm: flag(r.can_confirm), canReject: flag(r.can_reject) }
}

export async function decideKnowledge(target: KnowledgePin, action: 'confirm' | 'reject', base: string | null) {
  const prefix = target.source === 'fact' ? resourcePath(target) : exactPath(target)
  const r = record(await api.post<unknown>(`${prefix}/${action}`, {
    ...(target.source === 'fact' ? { revision_id: target.revisionId } : {}),
    ...(action === 'confirm' ? { expected_current_revision_id: base } : {}),
  }))
  if (r.result === 'committed' && Object.keys(r).length === 1) return 'committed'
  if (r[`${target.source}_id`] !== target.id || r.revision_id !== target.revisionId || Object.keys(r).length !== 3) return invalid()
  if (r.status === 'already_processed' || r.status === (action === 'confirm' ? 'confirmed' : 'rejected')) return r.status
  return invalid()
}

const markdownDraft = (raw: unknown): MarkdownDraft => { const d = record(raw); return { title: text(d.title), markdown: text(d.markdown) } }
export function canonicalKnowledge(error: unknown) {
  if (!(error instanceof ApiError) || error.status !== 422 || error.code !== 'content_preview_required') return null
  try { return markdownDraft(record(error.details).canonical) } catch { return null }
}
type Segment = { op: 'equal' | 'remove' | 'add'; text: string }
function diff(raw: unknown, before: string, after: string): Segment[] {
  const segments = list(raw).map((r): Segment => {
    const s = record(r)
    const op = s.op
    return op === 'equal' || op === 'remove' || op === 'add' ? { op, text: text(s.text) } : invalid()
  })
  if (segments.filter(s => s.op !== 'add').map(s => s.text).join('') !== before ||
      segments.filter(s => s.op !== 'remove').map(s => s.text).join('') !== after) return invalid()
  return segments
}
export async function previewKnowledge(t: KnowledgeObject, input: KnowledgeProposal, sides: { current: MarkdownDraft | null; pending: MarkdownDraft | null }, contentSeq: number | undefined, signal: AbortSignal) {
  const wire = record(await apiRequest<unknown>(`${directoryPath(t)}/preview`, { method: 'POST', body: input, signal, cache: 'no-store' }))
  signal.throwIfAborted()
  const p = record(wire.data)
  match(p, t)
  if (p.base_revision_id !== input.base_revision_id || p.expected_pending_revision_id !== input.expected_pending_revision_id ||
      (t.source === 'habit' && count(p.content_seq, 1) !== contentSeq)) return invalid()
  const canonical = markdownDraft(p.canonical)
  const side = (raw: unknown, expected: string | null, before: MarkdownDraft | null) => {
    if (expected === null && raw === null && before === null) return null
    const s = record(raw)
    if (!expected || !before || s.revision_id !== expected) return invalid()
    return { revisionId: expected, title: diff(s.title_diff, before.title, canonical.title), markdown: diff(s.markdown_diff, before.markdown, canonical.markdown) }
  }
  return { canonical, current: side(p.from_current, input.base_revision_id, sides.current), pending: side(p.from_pending, input.expected_pending_revision_id, sides.pending) }
}

export async function submitKnowledge(t: KnowledgeObject, input: KnowledgeProposal) {
  const wire = record(await api.post<unknown>(directoryPath(t), input))
  if (wire.result === 'committed' && Object.keys(wire).length === 1) return { result: 'committed' as const }
  const r = record(wire.data)
  const result = r.result
  if (result !== 'submitted' && result !== 'unchanged' && result !== 'replayed') return invalid()
  if (result === 'replayed' && Object.keys(r).length === 1) return { result }
  if (r.id !== t.id) return invalid()
  const revisionId = id(r.revision_id)
  if (result === 'unchanged' && revisionId !== input.base_revision_id && revisionId !== input.expected_pending_revision_id) return invalid()
  return { result, revisionId }
}

function threadIdentity(row: Record<string, unknown>, t: KnowledgePin) {
  if (row.revision_id !== t.revisionId || (row[`${t.source}_id`] !== undefined && row[`${t.source}_id`] !== t.id)) invalid()
}
function decodeAnchor(row: Record<string, unknown>): DiscussionAnchor {
  if (row.block_id === null && row.selection === null) return { kind: 'revision' }
  const blockId = id(row.block_id)
  if (row.selection === null) return { kind: 'block', blockId }
  const s = record(row.selection), start = count(s.start), end = count(s.end), quote = text(row.selected_text)
  if (start >= end || utf8.encode(quote).length !== end - start) return invalid()
  return { kind: 'selection', blockId, selection: { start, end, quote } }
}
export async function readKnowledgeDiscussions(t: KnowledgePin, signal: AbortSignal): Promise<VisibleDiscussion[]> {
  return list((await read(threadsPath(t), signal)).data).map(raw => {
    const row = record(raw)
    threadIdentity(row, t)
    const root = id(row.annotation_id)
    return { id: root, anchor: decodeAnchor(row), text: text(row.content), author: null, authorId: optionalText(row.actor_id),
      createdAt: text(row.inserted_at), closed: row.confirmed_at !== null && !!text(row.confirmed_at),
      replies: list(row.replies).map(rawReply => {
        const reply = record(rawReply)
        threadIdentity(reply, t)
        if (reply.annotation_id !== root) return invalid()
        return { id: id(reply.reply_id), author: null, authorId: optionalText(reply.actor_id), text: text(reply.content), createdAt: text(reply.inserted_at) }
      }) }
  })
}
export async function createKnowledgeDiscussion(t: KnowledgePin, anchor: DiscussionAnchor, content: string): Promise<DiscussionReceipt> {
  const fields = anchor.kind === 'revision' ? {} : { block_id: anchor.blockId, ...(anchor.kind === 'selection' ? { selection: anchor.selection } : {}) }
  const r = record(record(await api.post<unknown>(threadsPath(t), { ...fields, content })).data)
  if (r.result === 'committed') return { kind: 'committed' }
  threadIdentity(r, t)
  return { kind: 'created', annotationId: id(r.annotation_id) }
}
export async function replyKnowledgeDiscussion(t: KnowledgePin, root: string, content: string) {
  const r = record(record(await api.post<unknown>(`${threadPath(t, root)}/replies`, { content })).data)
  if (r.result === 'committed') return 'committed'
  threadIdentity(r, t)
  if (r.annotation_id !== root) return invalid()
  id(r.reply_id)
  return 'updated'
}
export async function setKnowledgeDiscussionClosed(t: KnowledgePin, root: string, closed: boolean) {
  const r = await apiRequest<{ data: unknown }>(`${threadPath(t, root)}/confirm`, { method: closed ? 'POST' : 'DELETE' })
  return r?.data && record(r.data).result === 'committed' ? 'committed' : 'updated'
}
export function readKnowledgeAttachment(t: KnowledgePin, attachment: string, signal: AbortSignal, location?: { rootId: string; replyId?: string }) {
  const base = location ? threadPath(t, location.rootId) + (location.replyId ? `/replies/${encode(location.replyId)}` : '') : exactPath(t)
  return apiBlob(`${base}/attachments/${encode(attachment)}/content`, signal)
}
