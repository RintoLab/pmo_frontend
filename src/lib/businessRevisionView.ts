import type { ReactNode } from 'react'
import { readChainProblem, sameRevision, type DiscussionAnchor, type DiscussionList, type RevisionIdentity } from './businessRevision'

export type VisibleDiscussion = Readonly<{
  id: string
  anchor: DiscussionAnchor
  text: string
  author: string | null
  authorId?: string | null
  createdAt: string
  closed: boolean
  replies: readonly { id: string; text: string; author: string | null; authorId?: string | null; createdAt: string }[]
}>

/** `count` is derived by the view from `ready` only, not from a denied or pending list. */
export type BusinessDiscussionRailProps = Readonly<{
  revision: RevisionIdentity
  open: boolean
  onOpenChange: (open: boolean) => void
  list: DiscussionList<VisibleDiscussion>
  replyTarget: { revision: RevisionIdentity; rootId: string } | null
  onOpenDiscussion: (id: string) => void
  onReply: (id: string) => void
  onCloseReply: () => void
  replyForm?: ReactNode
}>

export type BusinessComparisonSide = Readonly<{
  revision: RevisionIdentity
  title: string
  source: string
}>

/** A comparison never renders one authorized side against an assumed or stale other side. */
export type BusinessComparisonView =
  | { kind: 'loading' | 'unavailable' | 'failed' }
  | { kind: 'ready'; before: BusinessComparisonSide; after: BusinessComparisonSide }

export async function readBusinessComparison(
  before: RevisionIdentity,
  after: RevisionIdentity,
  readExact: (revision: RevisionIdentity, signal: AbortSignal) => Promise<BusinessComparisonSide>,
  signal: AbortSignal,
): Promise<BusinessComparisonView> {
  if (signal.aborted || before.source !== after.source || before.bookId !== after.bookId || before.itemId !== after.itemId) return { kind: 'unavailable' }
  const reads = new AbortController()
  const active = AbortSignal.any([signal, reads.signal])
  try {
    const [left, right] = await Promise.all([readExact(before, active), readExact(after, active)])
    if (active.aborted) return { kind: 'unavailable' }
    if (!sameRevision(left.revision, before) || !sameRevision(right.revision, after)) return { kind: 'failed' }
    return { kind: 'ready', before: left, after: right }
  } catch (error) {
    reads.abort()
    return { kind: signal.aborted || readChainProblem(error) === 'access-lost' ? 'unavailable' : 'failed' }
  }
}
