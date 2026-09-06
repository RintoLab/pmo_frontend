import type { BlockProposal } from '@/types/docs'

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
  return new Set(proposals.filter((proposal) => !proposal.contended).map((proposal) => proposal.id))
}

export function explicitCommitSelection(
  proposals: readonly BlockProposal[],
  selectedIds: ReadonlySet<string>,
): { block_ids: string[]; document_proposal_id?: string } {
  const selected = proposals.filter((proposal) => selectedIds.has(proposal.id))
  const block_ids = [...new Set(
    selected
      .filter((proposal) => proposal.scope === 'block')
      .map((proposal) => proposal.block_id)
      .filter((id): id is string => Boolean(id)),
  )]
  const documentProposal = selected.find((proposal) => proposal.scope === 'document')
  return documentProposal
    ? { block_ids, document_proposal_id: documentProposal.id }
    : { block_ids }
}
