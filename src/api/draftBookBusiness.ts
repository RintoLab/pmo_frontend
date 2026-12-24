import { apiRequest } from './client'
import { ApiError } from './errors'
import { isId } from './labels'
import { sameRevisionRef, type RevisionRef } from './revisionDiscussion'
import type { DraftInput, DraftSnapshot } from '@/lib/businessDraftEditor'
import { readChainProblem, sameRevision, type RevisionIdentity } from '@/lib/businessRevision'

export type DraftBookTarget = Readonly<{ bookId: string; itemId: string }>
export type DraftBookBlock = Readonly<{ id: string; role: 'title' | 'body'; content: string }>
export type DraftBookRevision = DraftSnapshot & {
  readonly contentRef: RevisionRef
  readonly blocks: readonly DraftBookBlock[]
  readonly insertedAt: string
  readonly creatorId: string | null
}
export type CurrentDraftBookRevision = DraftBookRevision

const itemPath = ({ bookId, itemId }: DraftBookTarget) => `/worksets/${identifier(bookId)}/documents/${identifier(itemId)}`
const historyPath = (target: DraftBookTarget, revisionId: string) => `${itemPath(target)}/revisions/${identifier(revisionId)}`

export function draftBookRevisionPath(rev: Pick<RevisionIdentity, 'bookId' | 'itemId' | 'revisionId'>, rootId?: string) {
  const params = new URLSearchParams({ revision: identifier(rev.revisionId) })
  if (rootId) params.set('annotation', identifier(rootId))
  return `${itemPath(rev)}?${params}`
}

function invalid(): never {
  throw new ApiError({ status: 200, code: 'invalid_json', message: 'Invalid DraftBook response' })
}
function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return invalid()
  return value as Record<string, unknown>
}
function list(value: unknown): unknown[] { return Array.isArray(value) ? value : invalid() }
function string(value: unknown): string { return typeof value === 'string' ? value : invalid() }
function identifier(value: unknown): string {
  const id = string(value)
  // Opaque business identifiers, never separators or dot segments in our route.
  return /^[A-Za-z0-9_-]+$/.test(id) ? id : invalid()
}
function integer(value: unknown, minimum = 0): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum ? value : invalid()
}
function cursor(value: unknown): string | null { return value === null ? null : string(value) || invalid() }
function role(value: unknown): DraftBookBlock['role'] { return value === 'title' || value === 'body' ? value : invalid() }
function identity(target: DraftBookTarget, rev: unknown, version: unknown): RevisionIdentity {
  return { source: 'draft_book_item', bookId: target.bookId, itemId: target.itemId, revisionId: identifier(rev), version: integer(version, 1) }
}
function optionalId(value: unknown) { return value == null ? null : identifier(value) }
function decodeContentRef(fields: Record<string, unknown>): RevisionRef {
  if (!isId(fields.content_document_id) || !isId(fields.document_revision_id)) return invalid()
  return { documentId: fields.content_document_id, revisionId: fields.document_revision_id }
}

export function draftBookNormalization(error: unknown, field: 'markdown' | 'content'): string | undefined {
  if (!(error instanceof ApiError) || error.status !== 422 || error.code !== 'content_preview_required') return
  const details = error.details
  if (!details || typeof details !== 'object' || !(field in details)) return
  const preview = (details as Record<string, unknown>)[field]
  return typeof preview === 'string' ? preview : undefined
}
function cancelled(signal: AbortSignal) { signal.throwIfAborted() }
async function read(path: string, signal: AbortSignal) {
  const result = await apiRequest<{ data: unknown }>(path, { signal, cache: 'no-store' })
  cancelled(signal)
  return result.data
}

function fullRevision(
  revision: RevisionIdentity,
  contentRef: RevisionRef,
  fields: Record<string, unknown>,
  blocks: readonly DraftBookBlock[],
): DraftBookRevision {
  if (blocks[0]?.role !== 'title' || blocks.slice(1).some(b => b.role !== 'body') || new Set(blocks.map(b => b.id)).size !== blocks.length) return invalid()
  return {
    revision,
    contentRef,
    blocks,
    creatorId: optionalId(fields.creator_id),
    insertedAt: string(fields.inserted_at),
    content: {
      title: blocks[0].content,
      markdown: blocks.slice(1).map(b => b.content).join(''),
    },
  }
}

async function currentOnce(target: DraftBookTarget, signal: AbortSignal): Promise<DraftBookRevision> {
  type Accumulated = { id: string; role: 'title' | 'body'; length: number; parts: string[] }
  const assembled: Accumulated[] = []
  const seen = new Set<string>()
  const encoder = new TextEncoder()
  let next: string | null = null
  let first: { revision: RevisionIdentity; contentRef: RevisionRef; fields: Record<string, unknown> } | undefined
  do {
    const params = new URLSearchParams({ page: 'content' })
    if (next !== null) params.set('cursor', next)
    const packet = object(await read(`${itemPath(target)}?${params}`, signal))
    if (packet.id !== target.itemId || packet.workset_id !== target.bookId || packet.content_source !== 'dedicated') return invalid()
    const revision = identity(target, packet.revision_id, packet.version)
    const contentRef = decodeContentRef(packet)
    if (first && (!sameRevision(revision, first.revision) || !sameRevisionRef(contentRef, first.contentRef) ||
      optionalId(packet.creator_id) !== optionalId(first.fields.creator_id))) return invalid()
    first ??= { revision, contentRef, fields: packet }
    let progress = false
    for (const part of list(packet.fragments).map(object)) {
      const position = integer(part.position)
      const blockRole = role(part.role)
      const id = identifier(part.block_id)
      if ((position === 0) !== (blockRole === 'title')) return invalid()
      if (position === assembled.length) assembled.push({ id, role: blockRole, length: 0, parts: [] })
      const block = assembled[position]
      const text = string(part.text)
      const length = encoder.encode(text).length
      if (!block || position !== assembled.length - 1 || block.id !== id || block.role !== blockRole ||
        part.start_byte !== block.length || part.end_byte !== block.length + length || (length === 0 && block.parts.length > 0)) return invalid()
      progress ||= length !== 0
      block.parts.push(text)
      block.length += length
    }
    next = cursor(packet.next_cursor)
    if (next !== null && (seen.has(next) || !progress)) return invalid()
    if (next !== null) seen.add(next)
  } while (next !== null)
  const blocks = assembled.map(block => ({ id: block.id, role: block.role, content: block.parts.join('') }))
  return fullRevision(first.revision, first.contentRef, first.fields, blocks)
}

export async function readDraftBookCurrent(target: DraftBookTarget, signal: AbortSignal): Promise<DraftBookRevision> {
  try { return await currentOnce(target, signal) }
  catch (error) {
    if (signal.aborted || readChainProblem(error) !== 'head-changed') throw error
    return currentOnce(target, signal)
  }
}

export async function readDraftBookExact(target: DraftBookTarget, revisionId: string, signal: AbortSignal): Promise<DraftBookRevision> {
  const packet = object(await read(historyPath(target, revisionId), signal))
  if (packet.id !== revisionId || packet.document_id !== target.itemId ||
    (packet.workset_id !== undefined && packet.workset_id !== target.bookId) ||
    packet.content_source !== 'dedicated') return invalid()
  const contentRef = decodeContentRef(packet)
  const blocks = list(packet.blocks).map((raw, position) => {
    const block = object(raw)
    if (block.position !== position) return invalid()
    return { id: identifier(block.block_id), content: string(block.content), role: role(block.role) }
  })
  return fullRevision(identity(target, packet.id, packet.version), contentRef, packet, blocks)
}

async function write(path: string, method: 'POST' | 'PATCH', body: unknown) {
  return object((await apiRequest<{ data: unknown }>(path, { method, body })).data)
}

export async function createDraftBookItem(bookId: string, input: DraftInput) {
  const data = await write(`/worksets/${identifier(bookId)}/documents`, 'POST', input)
  if (data.result === 'committed') return { kind: 'committed' } as const
  if (data.workset_id !== undefined && data.workset_id !== bookId) return invalid()
  return { kind: 'created', id: identifier(data.id) } as const
}

export async function saveDraftBookRevision(rev: RevisionIdentity, input: Partial<DraftInput> & { base_version: number }) {
  const data = await write(itemPath(rev), 'PATCH', input)
  if (data.result === 'committed') return 'committed'
  if (data.id !== rev.itemId || (data.workset_id !== undefined && data.workset_id !== rev.bookId)) return invalid()
  integer(data.version, 1)
  return data.result === 'unchanged' ? 'unchanged' : 'updated'
}
