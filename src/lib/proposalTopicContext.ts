import { withDocumentRef } from '@/lib/conversations'
import type { MessageRefInput } from '@/types/conversations'
import type { BlockProposal } from '@/types/docs'

type ProposalVersions = {
  proposals: readonly BlockProposal[]
  competitors: readonly BlockProposal[]
}

export function proposalVersions(candidate: ProposalVersions): BlockProposal[] {
  const versionsById = new Map(
    [...candidate.proposals, ...candidate.competitors]
      .filter((proposal) => proposal.status === 'live')
      .map((proposal) => [proposal.id, proposal]),
  )
  return [...versionsById.values()].sort(
    (left, right) =>
      left.inserted_at.localeCompare(right.inserted_at) || left.id.localeCompare(right.id),
  )
}

/** 未决冲突带全部版本；列表里的已决冲突只带采用的版本。 */
export function proposalTopicIds(
  candidate: ProposalVersions | null,
  conflictView: boolean,
): string[] {
  if (!candidate) return []
  const versions = proposalVersions(candidate)
  const adopted = versions.find((proposal) => proposal.adopted)
  return (!conflictView && adopted ? [adopted] : versions).map((proposal) => proposal.id)
}

/** 再次打开草稿时替换本页自动引用的提案，保留其余资源与输入框内的手动引用。 */
export function withProposalTopicRefs(
  documentId: string,
  proposalIds: readonly string[],
  refs: readonly MessageRefInput[] = [],
): MessageRefInput[] {
  return withDocumentRef(documentId, [
    ...refs.filter((ref) => ref.type !== 'proposal' || ref.document_id !== documentId),
    ...proposalIds.map((id): MessageRefInput => ({
      type: 'proposal',
      id,
      document_id: documentId,
    })),
  ])
}
