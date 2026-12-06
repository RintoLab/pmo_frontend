import { api } from '@/api/client'
import type { DataResponse } from '@/types/api'
import type {
  DocumentProposal, ProposalListResponse, ProposalCommitInput, ProposalCommitResponse,
} from '@/types/docs'

function documentPath(id: string) {
  return `/documents/${encodeURIComponent(id)}`
}

export function listProposals(id: string, signal?: AbortSignal) {
  return api.get<ProposalListResponse>(`${documentPath(id)}/proposals`, signal)
}

export function getProposal(id: string, proposalId: string, signal?: AbortSignal) {
  return api.get<DataResponse<DocumentProposal>>(
    `${documentPath(id)}/proposals/${encodeURIComponent(proposalId)}`, signal,
  )
}

export function pinProposal(id: string, proposalId: string) {
  return api.post<DataResponse<DocumentProposal>>(
    `${documentPath(id)}/proposals/${encodeURIComponent(proposalId)}/pin`,
  )
}

export function commitProposalSelection(id: string, input: ProposalCommitInput) {
  return api.post<ProposalCommitResponse>(`${documentPath(id)}/commit`, input)
}
