import { api, apiBlob, apiRequest } from './client'
import { ApiError } from './errors'
import { stageBusinessAttachment } from './draftBookUpload'
import { readChainProblem, type DiscussionAnchor, type DiscussionReceipt, type RequirementRevisionIdentity } from '@/lib/businessRevision'
import type { VisibleDiscussion } from '@/lib/businessRevisionView'
import type { TaskPriority } from '@/types/tasks'

export type BodyInput = Readonly<{ title: string; description: string }>
export type BodyBlock = Readonly<{ id: string; role: 'title' | 'body'; content: string }>
export type BodySummary = Readonly<{
  revision: RequirementRevisionIdentity
  parentId: string | null
  current: boolean
  insertedAt: string
  creatorId: string | null
}>
export type ExactRequirementBody = BodySummary & Readonly<{
  format: 'dedicated'
  blocks: readonly BodyBlock[]
  input: BodyInput
}>
export type CurrentRequirementBody = (Omit<ExactRequirementBody, 'parentId'> & { parentId?: never }) | {
  format: 'legacy'; input: BodyInput
}
export type BodyPatch = Partial<BodyInput> & (
  | { base_body_revision_id: string; expected_legacy_body?: never }
  | { expected_legacy_body: BodyInput; base_body_revision_id?: never }
)

export function requirementPath(id: string) { return `/requirements/${encodeURIComponent(id)}` }
const historyPath = (id: string) => `${requirementPath(id)}/body/revisions`
const exactPath = (rev: RequirementRevisionIdentity) => `${historyPath(rev.requirementId)}/${encodeURIComponent(rev.revisionId)}`
const annotationsPath = (rev: RequirementRevisionIdentity) => `${exactPath(rev)}/annotations`
const threadPath = (rev: RequirementRevisionIdentity, root: string) => `${annotationsPath(rev)}/${encodeURIComponent(root)}`
const utf8 = new TextEncoder()

export function requirementRevisionPath(revision: RequirementRevisionIdentity, rootId?: string) {
  const params = new URLSearchParams({ revision: revision.revisionId })
  if (rootId) params.set('annotation', rootId)
  return `${requirementPath(revision.requirementId)}?${params}`
}

export function requirementRevisionDraftMatch(requirementId: string) {
  const prefix = `${requirementPath(requirementId)}?revision=`
  return (targetKey: string) => targetKey.startsWith(prefix)
}

function invalid(): never {
  throw new ApiError({ status: 200, code: 'invalid_json', message: 'Invalid requirement body response' })
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  return value as Record<string, unknown>
}
function list(value: unknown): unknown[] { return Array.isArray(value) ? value : invalid() }
function text(value: unknown) { return typeof value === 'string' ? value : invalid() }
function id(value: unknown) { return /^[A-Za-z0-9_-]+$/.test(text(value)) ? text(value) : invalid() }
function optionalId(value: unknown) { return value == null ? null : id(value) }
function cursor(value: unknown) { return value === null ? null : text(value) || invalid() }
function offset(value: unknown) { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : invalid() }
function identity(requirementId: string, rev: unknown): RequirementRevisionIdentity {
  return { source: 'requirement_body', requirementId, revisionId: id(rev) }
}
async function read(path: string, signal: AbortSignal) {
  const result = await apiRequest<{ data: unknown }>(path, { signal, cache: 'no-store' })
  signal.throwIfAborted()
  return result.data
}

function toInput(blocks: readonly BodyBlock[]): BodyInput {
  const first = blocks[0]
  if (!first || first.role !== 'title' || blocks.slice(1).some(b => b.role !== 'body') || new Set(blocks.map(b => b.id)).size !== blocks.length) return invalid()
  return { title: first.content, description: blocks.slice(1).map(b => b.content).join('') }
}

async function readCurrentOnce(requirementId: string, signal: AbortSignal): Promise<CurrentRequirementBody> {
  const accumulated: { id: string; role: 'title' | 'body'; size: number; parts: string[] }[] = []
  const seen = new Set<string>()
  let first: { format: 'legacy' | 'dedicated'; revision: RequirementRevisionIdentity | null; insertedAt: string; creatorId: string | null } | undefined
  let next: string | null = null
  do {
    const params = new URLSearchParams({ page: 'content' })
    if (next !== null) params.set('cursor', next)
    const page = record(await read(`${requirementPath(requirementId)}?${params}`, signal))
    const format = page.content_source
    if (page.id !== requirementId || (format !== 'legacy' && format !== 'dedicated')) return invalid()
    const revision = format === 'dedicated' ? identity(requirementId, page.body_revision_id) : null
    if (format === 'legacy' && page.body_revision_id != null) return invalid()
    const creatorId = optionalId(page.creator_id)
    if (first && (first.revision?.revisionId !== revision?.revisionId || first.format !== format || first.creatorId !== creatorId)) return invalid()
    first ??= { format, revision, insertedAt: format === 'dedicated' ? text(page.inserted_at) : '', creatorId }
    let progress = false
    for (const value of list(page.fragments)) {
      const part = record(value)
      const position = offset(part.position)
      const role = position === 0 ? 'title' : 'body'
      if (role !== part.role || (format === 'legacy' && (position > 1 || part.block_id != null))) return invalid()
      const blockId = format === 'dedicated' ? id(part.block_id) : String(position)
      if (position === accumulated.length) accumulated.push({ id: blockId, role, size: 0, parts: [] })
      const block = accumulated[position]
      const fragment = text(part.text)
      const bytes = utf8.encode(fragment).length
      if (!block || position !== accumulated.length - 1 || block.id !== blockId || block.role !== role ||
          part.start_byte !== block.size || part.end_byte !== block.size + bytes || (bytes === 0 && block.parts.length > 0)) return invalid()
      block.parts.push(fragment)
      block.size += bytes
      progress ||= bytes > 0
    }
    next = cursor(page.next_cursor)
    if (next !== null) {
      if (!progress || seen.has(next)) return invalid()
      seen.add(next)
    }
  } while (next !== null)
  const blocks = accumulated.map(block => ({ id: block.id, role: block.role, content: block.parts.join('') }))
  const input = toInput(blocks)
  return first.revision
    ? { format: 'dedicated', revision: first.revision, input, blocks, current: true, insertedAt: first.insertedAt, creatorId: first.creatorId }
    : { format: 'legacy', input }
}

export async function readCurrentRequirementBody(requirementId: string, signal: AbortSignal) {
  try { return await readCurrentOnce(requirementId, signal) }
  catch (error) {
    if (signal.aborted || readChainProblem(error) !== 'head-changed') throw error
    return readCurrentOnce(requirementId, signal)
  }
}

function summary(requirementId: string, wire: unknown): BodySummary {
  const row = record(wire)
  if (typeof row.current !== 'boolean') return invalid()
  const revision = identity(requirementId, row.body_revision_id)
  const parentId = row.parent_body_revision_id === null ? null : id(row.parent_body_revision_id)
  if (parentId === revision.revisionId) return invalid()
  return { revision, parentId, current: row.current, insertedAt: text(row.inserted_at), creatorId: optionalId(row.creator_id) }
}

export async function listRequirementBodyRevisions(requirementId: string, signal: AbortSignal) {
  const rows = list(await read(historyPath(requirementId), signal)).map(row => summary(requirementId, row))
  if (new Set(rows.map(row => row.revision.revisionId)).size !== rows.length) return invalid()
  return rows
}

export async function readExactRequirementBody(revision: RequirementRevisionIdentity, signal: AbortSignal): Promise<ExactRequirementBody> {
  const wire = record(await read(exactPath(revision), signal))
  const row = summary(revision.requirementId, wire)
  if (wire.id !== revision.requirementId || row.revision.revisionId !== revision.revisionId || wire.content_source !== 'dedicated') return invalid()
  const blocks = list(wire.blocks).map((value, position): BodyBlock => {
    const block = record(value)
    const role = position === 0 ? 'title' : 'body'
    if (block.position !== position || block.role !== role) return invalid()
    return { id: id(block.block_id), role, content: text(block.content) }
  })
  return { ...row, format: 'dedicated', blocks, input: toInput(blocks) }
}

export type RequirementWriteReceipt =
  | { result: 'committed' }
  | { result: 'updated' | 'unchanged'; bodyRevisionId: string | null }

export async function writeRequirementBody(idValue: string, patch: BodyPatch | { priority: TaskPriority }) {
  const wire = await api.patch<{ data: unknown }>(requirementPath(idValue), patch)
  const data = record(wire.data)
  if (data.result === 'committed') return { result: 'committed' } satisfies RequirementWriteReceipt
  if (data.id !== idValue || (data.result !== 'updated' && data.result !== 'unchanged')) return invalid()
  const bodyRevisionId = optionalId(data.body_revision_id)
  if ('base_body_revision_id' in patch && !bodyRevisionId) return invalid()
  return { result: data.result, bodyRevisionId } satisfies RequirementWriteReceipt
}

export function normalizedRequirementDescription(error: unknown) {
  if (!(error instanceof ApiError) || error.status !== 422 || error.code !== 'content_preview_required' ||
      !error.details || typeof error.details !== 'object' || !('markdown' in error.details)) return undefined
  return typeof error.details.markdown === 'string' ? error.details.markdown : undefined
}

function threadIdentity(row: Record<string, unknown>, rev: RequirementRevisionIdentity) {
  if (row.body_revision_id !== rev.revisionId || (row.requirement_id !== undefined && row.requirement_id !== rev.requirementId)) return invalid()
}
function decodeAnchor(row: Record<string, unknown>): DiscussionAnchor {
  if (row.block_id === null && row.selection === null) return { kind: 'revision' }
  const blockId = id(row.block_id)
  if (row.selection === null) return { kind: 'block', blockId }
  const selection = record(row.selection)
  const start = offset(selection.start), end = offset(selection.end), quote = text(row.selected_text)
  if (start >= end || utf8.encode(quote).length !== end - start) return invalid()
  return { kind: 'selection', blockId, selection: { start, end, quote } }
}

export async function readRequirementDiscussions(rev: RequirementRevisionIdentity, signal: AbortSignal): Promise<VisibleDiscussion[]> {
  return list(await read(annotationsPath(rev), signal)).map(raw => {
    const row = record(raw)
    threadIdentity(row, rev)
    const root = id(row.annotation_id)
    return { id: root, anchor: decodeAnchor(row), text: text(row.content), author: null, authorId: optionalId(row.actor_id),
      createdAt: text(row.inserted_at), closed: row.confirmed_at !== null && !!text(row.confirmed_at),
      replies: list(row.replies).map(value => {
        const reply = record(value)
        threadIdentity(reply, rev)
        if (reply.annotation_id !== root) return invalid()
        return { id: id(reply.reply_id), author: null, authorId: optionalId(reply.actor_id), text: text(reply.content), createdAt: text(reply.inserted_at) }
      }),
    }
  })
}

export async function createRequirementDiscussion(rev: RequirementRevisionIdentity, anchor: DiscussionAnchor, content: string): Promise<DiscussionReceipt> {
  const fields = anchor.kind === 'revision' ? {} : { block_id: anchor.blockId, ...(anchor.kind === 'selection' ? { selection: anchor.selection } : {}) }
  const result = record((await api.post<{ data: unknown }>(annotationsPath(rev), { ...fields, content })).data)
  if (result.result === 'committed') return { kind: 'committed' }
  threadIdentity(result, rev)
  return { kind: 'created', annotationId: id(result.annotation_id) }
}

export async function replyRequirementDiscussion(rev: RequirementRevisionIdentity, root: string, content: string) {
  const result = record((await api.post<{ data: unknown }>(`${threadPath(rev, root)}/replies`, { content })).data)
  if (result.result === 'committed') return 'committed'
  threadIdentity(result, rev)
  if (result.annotation_id !== root) return invalid()
  return 'updated'
}

export async function setRequirementDiscussionClosed(rev: RequirementRevisionIdentity, root: string, closed: boolean) {
  const response = await apiRequest<{ data: unknown }>(`${threadPath(rev, root)}/confirm`, { method: closed ? 'POST' : 'DELETE' })
  if (response?.data && record(response.data).result === 'committed') return 'committed'
  return 'updated'
}

export function uploadRequirementAttachment(requirementId: string, target:
  | { base_body_revision_id: string; body_revision_id?: never; annotation_id?: never }
  | { base_body_revision_id?: never; body_revision_id: string; annotation_id?: string }, file: File, signal: AbortSignal) {
  return stageBusinessAttachment(`${requirementPath(requirementId)}/body/attachments/uploads`, target, file, signal)
}

export function readRequirementAttachment(rev: RequirementRevisionIdentity, attachment: string, signal: AbortSignal, location?: { rootId: string; replyId?: string }) {
  const path = location ? threadPath(rev, location.rootId) + (location.replyId ? `/replies/${encodeURIComponent(location.replyId)}` : '') : exactPath(rev)
  return apiBlob(`${path}/attachments/${encodeURIComponent(attachment)}/content`, signal)
}
