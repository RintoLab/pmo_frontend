import { readChainProblem, sameBusinessObject, sameRevision, type BusinessRevisionIdentity } from './businessRevision'

export type BusinessComparisonSide = Readonly<{
  revision: BusinessRevisionIdentity
  title: string
  source: string
}>

/** A comparison never renders one authorized side against an assumed or stale other side. */
export type BusinessComparisonView =
  | { kind: 'loading' | 'unavailable' | 'failed' }
  | { kind: 'ready'; before: BusinessComparisonSide; after: BusinessComparisonSide }

export async function readBusinessComparison<R extends BusinessRevisionIdentity>(
  before: R,
  after: R,
  readExact: (revision: R, signal: AbortSignal) => Promise<BusinessComparisonSide>,
  signal: AbortSignal,
): Promise<BusinessComparisonView> {
  if (signal.aborted || !sameBusinessObject(before, after)) return { kind: 'unavailable' }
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
