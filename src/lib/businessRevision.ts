import { ApiError } from '@/api/errors'
import { revisionQuoteTargets, type BlockQuoteSegment, type ExactQuote } from './documentReview'

export type RevisionIdentity = Readonly<{
  source: 'draft_book_item'
  bookId: string
  itemId: string
  revisionId: string
  version: number
}>

export type RequirementRevisionIdentity = Readonly<{
  source: 'requirement_body'
  requirementId: string
  revisionId: string
}>
export type KnowledgeKind = 'fact' | 'habit'
export type KnowledgeObject = Readonly<{ source: KnowledgeKind; id: string }>
export type KnowledgeRevisionIdentity = Readonly<{ id: string; revisionId: string } & (
  | { source: 'fact' }
  | { source: 'habit'; contentSeq: number }
)>
export type BusinessRevisionIdentity = RevisionIdentity | RequirementRevisionIdentity | KnowledgeRevisionIdentity

export type RevisionScope = Readonly<{
  principal: string
  authorizationGeneration: number
  revision: BusinessRevisionIdentity
  view: 'reader' | 'history' | 'comparison' | 'editor' | 'discussion'
  otherRevision?: BusinessRevisionIdentity
  rootId?: string
}>

export function businessObjectKey(revision: BusinessRevisionIdentity) {
  if (revision.source === 'draft_book_item') return [revision.source, revision.bookId, revision.itemId] as const
  return [revision.source, revision.source === 'requirement_body' ? revision.requirementId : revision.id] as const
}

export function sameBusinessObject(a: BusinessRevisionIdentity, b: BusinessRevisionIdentity) {
  if (a.source === 'draft_book_item') return b.source === a.source && a.bookId === b.bookId && a.itemId === b.itemId
  if (a.source === 'requirement_body') return b.source === a.source && a.requirementId === b.requirementId
  return b.source === a.source && a.id === b.id
}

export function sameRevision(a: BusinessRevisionIdentity, b: BusinessRevisionIdentity) {
  return sameBusinessObject(a, b) && a.revisionId === b.revisionId &&
    (a.source !== 'draft_book_item' || b.source === 'draft_book_item' && a.version === b.version) &&
    (a.source !== 'habit' || b.source === 'habit' && a.contentSeq === b.contentSeq)
}

export function revisionScopeKey(scope: RevisionScope) {
  const identity = (rev: BusinessRevisionIdentity) =>
    [...businessObjectKey(rev), rev.revisionId, rev.source === 'draft_book_item' ? rev.version : rev.source === 'habit' ? rev.contentSeq : null]
  return JSON.stringify([
    scope.principal, scope.authorizationGeneration, identity(scope.revision), scope.view,
    scope.otherRevision ? identity(scope.otherRevision) : null, scope.rootId ?? null,
  ])
}

/** One owner per view or operation. Returning to the same key never revives a lease. */
export function revisionRequestOwner() {
  let active: AbortController | undefined
  function clear() {
    const previous = active
    active = undefined
    previous?.abort()
  }
  return {
    clear,
    begin() {
      clear()
      const lease = new AbortController()
      active = lease
      return { signal: lease.signal, isCurrent: () => active === lease && !lease.signal.aborted }
    },
  }
}

export type ReadChainProblem = 'access-lost' | 'search-changed' | 'head-changed' | 'invalid-chain' | 'read-failed'

export function readChainProblem(error: unknown): ReadChainProblem {
  if (!(error instanceof ApiError)) return 'read-failed'
  if ([401, 403, 404].includes(error.status)) return 'access-lost'
  if (error.status === 409 && error.code === 'search_changed') return 'search-changed'
  if (error.status === 409 && (error.code === 'content_read_changed' || error.code === 'knowledge_read_changed')) return 'head-changed'
  if (error.status === 400) return 'invalid-chain'
  return 'read-failed'
}

export type WriteProblem = 'not-authorized' | 'conflict' | 'invalid' | 'unknown' | 'rejected'

export function writeProblem(error: unknown): WriteProblem {
  // An aborted transport cannot tell us whether a dispatched write committed.
  if (!(error instanceof ApiError) || !error.status || error.status >= 500 || error.code === 'invalid_json') return 'unknown'
  if ([401, 403, 404].includes(error.status)) return 'not-authorized'
  if (error.status === 409 && (error.code === 'stale_review_document' || error.code === 'stale_requirement_body')) return 'conflict'
  if (error.status === 422) return 'invalid'
  return 'rejected'
}

/** Normalized adapter output. Offsets here are over the unchanged UTF-8 source, not rendered HTML. */
export type RevisionContentPage = Readonly<{
  revision: RevisionIdentity
  start: number
  end: number
  fragment: string
  nextCursor: string | null
}>

type CurrentSourceOutcome =
  | { kind: 'ready'; revision: RevisionIdentity; source: string }
  | { kind: 'cancelled' }
  | { kind: ReadChainProblem; error?: unknown }

/** This reader is only for a current-content entry point. Never pass a history reader here. */
export async function readCurrentRevisionSource(
  item: Pick<RevisionIdentity, 'bookId' | 'itemId'>,
  read: (cursor: string | null, signal: AbortSignal) => Promise<RevisionContentPage>,
  signal: AbortSignal,
): Promise<CurrentSourceOutcome> {
  const encoder = new TextEncoder()
  // A continually moving head must not cause an endless refresh loop.
  for (let attempt = 0; attempt < 2; attempt++) {
    const chunks: string[] = []
    const seen = new Set<string>()
    let revision: RevisionIdentity | undefined
    let cursor: string | null = null
    let offset = 0
    try {
      while (!signal.aborted) {
        const page = await read(cursor, signal)
        if (signal.aborted) return { kind: 'cancelled' }
        if (
          page.revision.bookId !== item.bookId || page.revision.itemId !== item.itemId ||
          (revision && !sameRevision(revision, page.revision)) || page.start !== offset ||
          page.end !== offset + encoder.encode(page.fragment).length ||
          (page.nextCursor !== null && (!page.fragment.length || !page.nextCursor || seen.has(page.nextCursor)))
        ) return { kind: 'invalid-chain' }
        revision = page.revision
        chunks.push(page.fragment)
        if (page.nextCursor === null) return { kind: 'ready', revision, source: chunks.join('') }
        seen.add(page.nextCursor)
        cursor = page.nextCursor
        offset = page.end
      }
      return { kind: 'cancelled' }
    } catch (error) {
      if (signal.aborted) return { kind: 'cancelled' }
      const kind = readChainProblem(error)
      if (kind !== 'head-changed' || attempt !== 0) return { kind, error }
      // Drop all old fragments before re-entering the same authorized current endpoint.
    }
  }
  return { kind: 'head-changed' }
}

export type DiscussionAnchor =
  | { readonly kind: 'revision' }
  | { readonly kind: 'block'; readonly blockId: string }
  | { readonly kind: 'selection'; readonly blockId: string; readonly selection: ExactQuote }

export type DiscussionList<T> =
  | { kind: 'unavailable' | 'loading' | 'not-authorized' | 'failed' }
  | { kind: 'ready'; items: readonly T[] }

export type DiscussionReceipt =
  | { kind: 'created'; annotationId: string }
  | { kind: 'committed' }

export type SegmentOutcome = Readonly<{ blockId: string } & (
  | DiscussionReceipt
  | { kind: WriteProblem; error: unknown }
  | { kind: 'not-submitted' }
)>

/** Caller supplies the complete, explicitly confirmed selection, not a live DOM range. */
export async function submitConfirmedSegments<R extends BusinessRevisionIdentity>(
  revision: R,
  segments: readonly BlockQuoteSegment[],
  submit: (revision: R, anchor: Extract<DiscussionAnchor, { kind: 'selection' }>) => Promise<DiscussionReceipt>,
  mayContinue: () => boolean,
): Promise<SegmentOutcome[] | null> {
  const targets = revisionQuoteTargets(revision.revisionId, segments)
  if (!targets) return null
  const results: SegmentOutcome[] = []
  let stopped = false
  for (const target of targets) {
    const blockId = target.block_id
    if (stopped || !mayContinue()) {
      stopped = true
      results.push({ blockId, kind: 'not-submitted' })
      continue
    }
    try {
      const receipt = await submit(revision, { kind: 'selection', blockId, selection: target.selection })
      results.push({ blockId, ...receipt })
      if (receipt.kind === 'committed') stopped = true
    } catch (error) {
      const kind = writeProblem(error)
      results.push({ blockId, kind, error })
      if (kind === 'unknown' || kind === 'not-authorized') stopped = true
    }
  }
  return results
}
