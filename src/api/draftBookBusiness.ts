import { apiBlob, apiRequest } from './client'
import { ApiError } from './errors'
import type { DraftInput, DraftSnapshot } from '@/lib/businessDraftEditor'
import { readChainProblem, sameRevision, type DiscussionAnchor, type DiscussionReceipt, type RevisionIdentity } from '@/lib/businessRevision'
import type { VisibleDiscussion } from '@/lib/businessRevisionView'
import type { BusinessSearchPage, BusinessSearchQuery } from '@/lib/businessSearch'

export type DraftBookTarget = Readonly<{ bookId: string; itemId: string }>
export type DraftBookBlock = Readonly<{ id: string; role: 'title' | 'body'; content: string }>
export type DraftBookRevision = DraftSnapshot & {
  readonly format: 'legacy' | 'dedicated'
  readonly blocks: readonly DraftBookBlock[]
  readonly insertedAt: string
  readonly creatorId: string | null
}
export type CurrentDraftBookRevision = DraftBookRevision | {
  readonly format: 'legacy'
  readonly revision: null
  readonly content: DraftInput
  readonly version: number
  readonly insertedAt: string
}

const itemPath = ({ bookId, itemId }: DraftBookTarget) => `/worksets/${identifier(bookId)}/documents/${identifier(itemId)}`
const historyPath = (target: DraftBookTarget, revisionId: string) => `${itemPath(target)}/revisions/${identifier(revisionId)}`
const discussionPath = (rev: RevisionIdentity) => `${historyPath(rev, rev.revisionId)}/annotations`
const rootPath = (rev: RevisionIdentity, id: string) => `${discussionPath(rev)}/${identifier(id)}`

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
function format(value: unknown) { return value === 'legacy' || value === 'dedicated' ? value : invalid() }
function role(value: unknown): DraftBookBlock['role'] { return value === 'title' || value === 'body' ? value : invalid() }
function identity(target: DraftBookTarget, rev: unknown, version: unknown): RevisionIdentity {
  return { source: 'draft_book_item', bookId: target.bookId, itemId: target.itemId, revisionId: identifier(rev), version: integer(version, 1) }
}
function optionalId(value: unknown) { return value == null ? null : identifier(value) }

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

function fullRevision(revision: RevisionIdentity, kind: 'legacy' | 'dedicated', fields: Record<string, unknown>, blocks: readonly DraftBookBlock[]): DraftBookRevision {
  if (kind === 'dedicated' && (blocks[0]?.role !== 'title' || blocks.slice(1).some(b => b.role !== 'body') || new Set(blocks.map(b => b.id)).size !== blocks.length)) return invalid()
  return {
    revision, format: kind, blocks: kind === 'dedicated' ? blocks : [], creatorId: optionalId(fields.creator_id), insertedAt: string(fields.inserted_at),
    content: kind === 'legacy' && 'markdown' in fields
      ? { title: string(fields.title), markdown: string(fields.markdown) }
      : { title: blocks[0]?.role === 'title' ? blocks[0].content : '', markdown: blocks.filter(b => b.role === 'body').map(b => b.content).join('') },
  }
}

async function currentOnce(target: DraftBookTarget, signal: AbortSignal): Promise<CurrentDraftBookRevision> {
  type Accumulated = { id: string; role: 'title' | 'body'; length: number; parts: string[] }
  const assembled: Accumulated[] = []
  const seen = new Set<string>()
  const encoder = new TextEncoder()
  let next: string | null = null
  let first: { revision: RevisionIdentity; kind: 'legacy' | 'dedicated'; fields: Record<string, unknown> } | undefined
  do {
    const params = new URLSearchParams({ page: 'content' })
    if (next !== null) params.set('cursor', next)
    const packet = object(await read(`${itemPath(target)}?${params}`, signal))
    if (packet.id !== target.itemId || packet.workset_id !== target.bookId) return invalid()
    if (!first && (packet.content_source === undefined || packet.content_source === 'legacy') &&
      !('fragments' in packet) && !('next_cursor' in packet) && typeof packet.markdown === 'string') {
      // Older servers ignored page=content and returned the complete legacy representation.
      return { format: 'legacy', revision: null, version: integer(packet.version, 1), insertedAt: string(packet.updated_at), content: { title: string(packet.title), markdown: packet.markdown } }
    }
    const revision = identity(target, packet.revision_id, packet.version)
    const kind = format(packet.content_source)
    if (first && (!sameRevision(revision, first.revision) || kind !== first.kind ||
      optionalId(packet.creator_id) !== optionalId(first.fields.creator_id))) return invalid()
    first ??= { revision, kind, fields: packet }
    let progress = false
    for (const part of list(packet.fragments).map(object)) {
      const position = integer(part.position)
      const blockRole = role(part.role)
      const id = kind === 'dedicated' ? identifier(part.block_id) : String(position)
      if ((position === 0) !== (blockRole === 'title') || (kind === 'legacy' && position > 1)) return invalid()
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
  return fullRevision(first.revision, first.kind, first.fields, blocks)
}

export async function readDraftBookCurrent(target: DraftBookTarget, signal: AbortSignal): Promise<CurrentDraftBookRevision> {
  try { return await currentOnce(target, signal) }
  catch (error) {
    if (signal.aborted || readChainProblem(error) !== 'head-changed') throw error
    return currentOnce(target, signal)
  }
}

export async function readDraftBookExact(target: DraftBookTarget, revisionId: string, signal: AbortSignal): Promise<DraftBookRevision> {
  const packet = object(await read(historyPath(target, revisionId), signal))
  if (packet.id !== revisionId || packet.document_id !== target.itemId || (packet.workset_id !== undefined && packet.workset_id !== target.bookId)) return invalid()
  const kind = packet.content_source === undefined ? 'legacy' : format(packet.content_source)
  if (kind === 'legacy' && typeof packet.markdown !== 'string') return invalid()
  const blocks = kind === 'legacy' ? [] : list(packet.blocks).map((raw, position) => {
    const block = object(raw)
    if (block.position !== position) return invalid()
    return { id: identifier(block.block_id), content: string(block.content), role: role(block.role) }
  })
  return fullRevision(identity(target, packet.id, packet.version), kind, packet, blocks)
}

function decodeAnchor(item: Record<string, unknown>): DiscussionAnchor {
  if (item.block_id === null && item.selection === null) return { kind: 'revision' }
  const blockId = identifier(item.block_id)
  if (item.selection === null) return { kind: 'block', blockId }
  const selected = object(item.selection)
  const start = integer(selected.start), end = integer(selected.end, start + 1), quote = string(item.selected_text)
  if (new TextEncoder().encode(quote).length !== end - start) return invalid()
  return { kind: 'selection', blockId, selection: { start, end, quote } }
}

function decodeDiscussion(value: unknown, rev: RevisionIdentity): VisibleDiscussion {
  const item = object(value)
  if (item.revision_id !== rev.revisionId || (item.document_id !== undefined && item.document_id !== rev.itemId)) return invalid()
  const rootId = identifier(item.annotation_id)
  return {
    id: rootId, anchor: decodeAnchor(item), text: string(item.content),
    author: null, authorId: optionalId(item.actor_id), createdAt: string(item.inserted_at),
    closed: item.confirmed_at === null ? false : Boolean(string(item.confirmed_at)),
    replies: list(item.replies).map(value => {
      const reply = object(value)
      if (reply.annotation_id !== rootId || reply.revision_id !== rev.revisionId) return invalid()
      return { id: identifier(reply.reply_id), text: string(reply.content), author: null, authorId: optionalId(reply.actor_id), createdAt: string(reply.inserted_at) }
    }),
  }
}

export async function listDraftBookDiscussions(rev: RevisionIdentity, signal: AbortSignal): Promise<VisibleDiscussion[]> {
  return list(await read(discussionPath(rev), signal)).map(value => decodeDiscussion(value, rev))
}

export async function readDraftBookDiscussion(rev: RevisionIdentity, rootId: string, signal: AbortSignal) {
  const item = decodeDiscussion(await read(rootPath(rev, rootId), signal), rev)
  return item.id === rootId ? item : invalid()
}

async function write(path: string, method: 'POST' | 'PATCH', body: unknown) {
  return object((await apiRequest<{ data: unknown }>(path, { method, body })).data)
}
function targetFields(anchor: DiscussionAnchor) {
  if (anchor.kind === 'revision') return {}
  return anchor.kind === 'block' ? { block_id: anchor.blockId } : { block_id: anchor.blockId, selection: anchor.selection }
}
export async function createDraftBookDiscussion(rev: RevisionIdentity, anchor: DiscussionAnchor, content: string): Promise<DiscussionReceipt> {
  const data = await write(discussionPath(rev), 'POST', { ...targetFields(anchor), content })
  if (data.result === 'committed') return { kind: 'committed' }
  if (data.revision_id !== rev.revisionId || (data.document_id !== undefined && data.document_id !== rev.itemId)) return invalid()
  return { kind: 'created', annotationId: identifier(data.annotation_id) }
}
export async function replyDraftBookDiscussion(rev: RevisionIdentity, rootId: string, content: string) {
  const data = await write(`${rootPath(rev, rootId)}/replies`, 'POST', { content })
  if (data.result === 'committed') return 'committed'
  if (data.annotation_id !== rootId || data.revision_id !== rev.revisionId) return invalid()
  return identifier(data.reply_id)
}
export async function setDraftBookDiscussionClosed(rev: RevisionIdentity, rootId: string, closed: boolean) {
  const data = (await apiRequest<{ data: unknown } | undefined>(`${rootPath(rev, rootId)}/confirm`, { method: closed ? 'POST' : 'DELETE' }))?.data
  return data && object(data).result === 'committed' ? 'committed' : 'updated'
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
export function readDraftBookAttachment(rev: RevisionIdentity, attachmentId: string, signal: AbortSignal, location?: { rootId: string; replyId?: string }) {
  const path = location ? rootPath(rev, location.rootId) + (location.replyId ? `/replies/${identifier(location.replyId)}` : '') : historyPath(rev, rev.revisionId)
  return apiBlob(`${path}/attachments/${identifier(attachmentId)}/content`, signal)
}

export async function readBusinessSearch(query: BusinessSearchQuery, next: string | null, signal: AbortSignal): Promise<BusinessSearchPage> {
  const params = new URLSearchParams({ q: query.q, sources: query.sources.join(','), limit: String(query.limit) })
  if (next !== null) params.set('cursor', next)
  const data = object(await read(`/business-search?${params}`, signal))
  const applied = list(data.applied_sources)
  if (applied.length !== 1 || applied[0] !== 'draft_book_item') return invalid()
  return {
    appliedSources: ['draft_book_item'], counts: { draft_book_item: integer(object(data.source_counts).draft_book_item) },
    total: integer(data.total), nextCursor: cursor(data.next_cursor),
    items: list(data.items).map(raw => {
      const hit = object(raw)
      if (hit.source !== 'draft_book_item') return invalid()
      return { revision: identity({ bookId: identifier(hit.draft_book_id), itemId: identifier(hit.document_id) }, hit.revision_id, hit.version), title: string(hit.title), excerpt: string(hit.excerpt) }
    }),
  }
}
