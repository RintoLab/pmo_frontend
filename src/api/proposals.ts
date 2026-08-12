import { api } from '@/api/client'
import type { DataResponse, ListResponse } from '@/types/api'
import type {
  BlockProposal,
  BlockProposalCreateInput,
  Contention,
  DocRevision,
  DocumentCommitInput,
  ProposalStatus,
  ProposedResponse,
} from '@/types/docs'

function documentPath(documentId: string): string {
  return `/documents/${encodeURIComponent(documentId)}`
}

export type ProposalListFilter = {
  status?: ProposalStatus
  block_id?: string
  conversation_id?: string
}

export function listProposals(
  documentId: string,
  filter: ProposalListFilter = {},
  signal?: AbortSignal,
) {
  const query = new URLSearchParams()
  if (filter.status) query.set('status', filter.status)
  if (filter.block_id) query.set('block_id', filter.block_id)
  if (filter.conversation_id) query.set('conversation_id', filter.conversation_id)
  const suffix = query.size > 0 ? `?${query}` : ''
  return api.get<ListResponse<BlockProposal>>(
    `${documentPath(documentId)}/proposals${suffix}`,
    signal,
  )
}

export function getProposal(
  documentId: string,
  proposalId: string,
  signal?: AbortSignal,
) {
  return api.get<DataResponse<BlockProposal>>(
    `${documentPath(documentId)}/proposals/${encodeURIComponent(proposalId)}`,
    signal,
  )
}

/** AI/agent 写入提案；人类审阅界面不直接编辑正文。 */
export function proposeBlock(
  documentId: string,
  input: BlockProposalCreateInput,
  signal?: AbortSignal,
) {
  return api.post<ProposedResponse>(
    `${documentPath(documentId)}/proposals`,
    input,
    signal,
  )
}

export function listContentions(documentId: string, signal?: AbortSignal) {
  return api.get<ListResponse<Contention>>(
    `${documentPath(documentId)}/contentions`,
    signal,
  )
}

/** 采用该版；其余 live 提案转 rejected，赢家仍为 live，尚未提交。 */
export function decideProposal(
  documentId: string,
  proposalId: string,
  actorId: string,
  signal?: AbortSignal,
) {
  return api.post<DataResponse<BlockProposal>>(
    `${documentPath(documentId)}/proposals/${encodeURIComponent(proposalId)}/decide`,
    { actor_id: actorId },
    signal,
  )
}

export function commitDocument(
  documentId: string,
  input: DocumentCommitInput,
  signal?: AbortSignal,
) {
  return api.post<DataResponse<DocRevision>>(
    `${documentPath(documentId)}/commit`,
    input,
    signal,
  )
}
