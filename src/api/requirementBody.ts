import { api, apiRequest } from './client'
import { ApiError } from './errors'
import { isId } from './labels'
import { sameRevisionRef, type RevisionRef } from './revisionDiscussion'
import { stageBusinessAttachment } from './draftBookUpload'
import { readChainProblem, type RequirementRevisionIdentity } from '@/lib/businessRevision'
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
  contentRef: RevisionRef
  blocks: readonly BodyBlock[]
  input: BodyInput
}>
export type CurrentRequirementBody = Omit<ExactRequirementBody, 'parentId'> & { parentId?: never }
export type BodyPatch = Partial<BodyInput> & { base_body_revision_id: string }

export function requirementPath(id: string) { return `/requirements/${encodeURIComponent(id)}` }
const historyPath = (id: string) => `${requirementPath(id)}/body/revisions`
const exactPath = (rev: RequirementRevisionIdentity) => `${historyPath(rev.requirementId)}/${encodeURIComponent(rev.revisionId)}`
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
function decodeContentRef(fields: Record<string, unknown>, expectedRevisionId: string): RevisionRef {
  if (!isId(fields.content_document_id) || !isId(fields.document_revision_id) || fields.document_revision_id !== expectedRevisionId) {
    return invalid()
  }
  return { documentId: fields.content_document_id, revisionId: fields.document_revision_id }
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
  let first: { revision: RequirementRevisionIdentity; contentRef: RevisionRef; insertedAt: string; creatorId: string | null } | undefined
  let next: string | null = null
  do {
    const params = new URLSearchParams({ page: 'content' })
    if (next !== null) params.set('cursor', next)
    const page = record(await read(`${requirementPath(requirementId)}?${params}`, signal))
    if (page.id !== requirementId || page.content_source !== 'dedicated') return invalid()
    const revision = identity(requirementId, page.body_revision_id)
    const contentRef = decodeContentRef(page, revision.revisionId)
    const creatorId = optionalId(page.creator_id)
    if (first && (first.revision.revisionId !== revision.revisionId || !sameRevisionRef(first.contentRef, contentRef) || first.creatorId !== creatorId)) return invalid()
    first ??= { revision, contentRef, insertedAt: text(page.inserted_at), creatorId }
    let progress = false
    for (const value of list(page.fragments)) {
      const part = record(value)
      const position = offset(part.position)
      const role = position === 0 ? 'title' : 'body'
      if (role !== part.role) return invalid()
      const blockId = id(part.block_id)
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
  return { revision: first.revision, contentRef: first.contentRef, input, blocks, current: true, insertedAt: first.insertedAt, creatorId: first.creatorId }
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
  const contentRef = decodeContentRef(wire, revision.revisionId)
  const blocks = list(wire.blocks).map((value, position): BodyBlock => {
    const block = record(value)
    const role = position === 0 ? 'title' : 'body'
    if (block.position !== position || block.role !== role) return invalid()
    return { id: id(block.block_id), role, content: text(block.content) }
  })
  return { ...row, contentRef, blocks, input: toInput(blocks) }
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

export function uploadRequirementAttachment(
  requirementId: string,
  target: { base_body_revision_id: string },
  file: File,
  signal: AbortSignal,
) {
  return stageBusinessAttachment(`${requirementPath(requirementId)}/body/attachments/uploads`, target, file, signal)
}
