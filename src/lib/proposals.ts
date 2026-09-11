import type { BlockProposal } from '@/types/docs'

type ProposalIdentity = Pick<BlockProposal, 'id'>
type ProposalSlot = Pick<BlockProposal, 'id' | 'scope' | 'block_id' | 'operation'>
type ProposalReference = Pick<BlockProposal, 'operation' | 'block_id' | 'after_block_id'>

/** 审阅列表用哪个现有 block 定位；insert 自己的 block 还不存在，只能看锚点。 */
export function proposalReferenceBlockId(proposal: ProposalReference): string | null {
  return proposal.operation === 'insert' ? proposal.after_block_id : proposal.block_id
}

/**
 * 一个话题在某处只能挂一条的那个「槽」。
 *
 * 槽是 (block, operation)，不是 block：同一段的「改写」和「移动」是两件能同时
 * 成立的事，共用一个槽就等于逼人二选一。
 */
export function proposalSlotKey(proposal: ProposalSlot): string {
  if (proposal.scope === 'title') return 'title:update'
  if (!proposal.block_id) return `proposal:${proposal.id}`
  return `block:${proposal.block_id}:${proposal.operation}`
}

export function proposalsByOperationSlot<T extends ProposalSlot>(
  proposals: readonly T[],
): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const proposal of proposals) {
    const key = proposalSlotKey(proposal)
    groups.set(key, [...(groups.get(key) ?? []), proposal])
  }
  return groups
}

export function stagedProposalIds(
  proposals: readonly (ProposalIdentity & { staged: boolean })[],
): Set<string> {
  return new Set(
    proposals.filter((proposal) => proposal.staged).map((proposal) => proposal.id),
  )
}

export function selectedProposalsById<T extends ProposalIdentity>(
  proposals: readonly T[],
  selectedIds: ReadonlySet<string>,
): T[] {
  return proposals.filter((proposal) => selectedIds.has(proposal.id))
}

export function selectedProposalIdSnapshot(
  proposals: readonly ProposalIdentity[],
  selectedIds: ReadonlySet<string>,
): string[] {
  return selectedProposalsById(proposals, selectedIds).map((proposal) => proposal.id)
}

export function updateProposalSelection(
  selectedIds: ReadonlySet<string>,
  proposalId: string,
  selected = !selectedIds.has(proposalId),
): Set<string> {
  const next = new Set(selectedIds)
  if (selected) next.add(proposalId)
  else next.delete(proposalId)
  return next
}

export function replaceProposalSelection(
  selectedIds: ReadonlySet<string>,
  candidateIds: Iterable<string>,
  proposalId: string | null,
): Set<string> {
  const next = new Set(selectedIds)
  for (const candidateId of candidateIds) next.delete(candidateId)
  if (proposalId) next.add(proposalId)
  return next
}

export function proposalCanBePublished(
  proposal: Pick<BlockProposal, 'state' | 'adopted'> & { contended?: boolean },
): boolean {
  if (proposal.state === 'not_applicable' || proposal.state === 'already_applied') {
    return false
  }
  if (proposal.state === 'needs_confirmation' && !proposal.adopted) return false
  return !proposal.contended || proposal.adopted
}

/** 批量纳入只补选可发布的无冲突提案，不替用户挑选竞争版本。 */
export function proposalsForAdoptAll(
  proposals: readonly BlockProposal[],
  selectedIds: ReadonlySet<string>,
): BlockProposal[] {
  const live = proposals.filter((proposal) => proposal.status === 'live')
  const liveIds = new Set(live.map((proposal) => proposal.id))
  const slots = proposalsByOperationSlot(live)
  const conflictedIds = new Set<string>()
  for (const proposal of live) {
    for (const competitorId of proposal.conflicting_proposal_ids) {
      if (!liveIds.has(competitorId)) continue
      conflictedIds.add(proposal.id)
      conflictedIds.add(competitorId)
    }
  }

  return live.filter((proposal) =>
    !selectedIds.has(proposal.id) &&
    !conflictedIds.has(proposal.id) &&
    slots.get(proposalSlotKey(proposal))?.length === 1 &&
    proposalCanBePublished(proposal),
  )
}

/** 服务端保证同一轮撤下的提案共用 decided_at；列表顺序本身不能作为轮次依据。 */
export function latestSupersededRound(
  proposals: readonly BlockProposal[],
): BlockProposal[] {
  const decided = proposals.filter(
    (proposal) => proposal.status === 'superseded' && proposal.decided_at,
  )
  const latestAt = decided.reduce<string | null>(
    (latest, proposal) =>
      !latest || proposal.decided_at! > latest ? proposal.decided_at! : latest,
    null,
  )
  return latestAt
    ? decided.filter((proposal) => proposal.decided_at === latestAt)
    : []
}

export function defaultWorkingSetProposalIds(
  proposals: readonly (BlockProposal & { contended?: boolean })[],
): Set<string> {
  return stagedProposalIds(proposals)
}
