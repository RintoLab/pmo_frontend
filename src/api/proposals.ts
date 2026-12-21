import { api } from '@/api/client'
import type { DataResponse } from '@/types/api'
import type {
  BatchPublicationConfirmationEntry, BatchPublicationEntry, ContentContext, HeadPrecondition,
  PublicationConfirmationEntry, PublicationEntry, PublicationPreview, PublicationResult,
} from '@/types/documentPolicy'
import type {
  DocumentProposal, ProposalListResponse, ProposalCommitInput, ProposalCommitResponse,
} from '@/types/docs'

function documentPath(id: string) {
  return `/documents/${encodeURIComponent(id)}`
}

export function listProposals(id: string, signal?: AbortSignal) {
  return api.get<ProposalListResponse>(`${documentPath(id)}/proposals`, signal)
}

export type ScopedProposalList = Omit<ProposalListResponse, 'meta'> & {
  meta: Omit<ContentContext, 'document_id'> & { proposal_count: number; pending_count: number }
}

export function listScopedProposals(id: string, actorId?: string, signal?: AbortSignal) {
  const query = actorId ? `?actor_id=${encodeURIComponent(actorId)}` : ''
  return api.get<ScopedProposalList>(`${documentPath(id)}/proposals${query}`, signal)
}

export function previewPublication(id: string, entry: PublicationEntry) {
  return api.post<PublicationPreview>(`${documentPath(id)}/commit`, { ...entry, action: 'preview' })
}

export function publishPreview(id: string, input: PublicationConfirmationEntry & { preview_match: string }) {
  return api.post<PublicationResult>(`${documentPath(id)}/commit`, { ...input, action: 'publish' })
}

// The browser review panel is single-document. These wrappers target the
// batch REST protocol for a caller that explicitly captures and reviews a batch.
export function previewPublicationBatch(commits: readonly BatchPublicationEntry[]) {
  return api.post<PublicationPreview>('/commits', { action: 'preview', commits })
}

export function publishPreviewBatch(confirmation: { preview_match: string; commits: readonly BatchPublicationConfirmationEntry[] }) {
  return api.post<PublicationResult>('/commits', { ...confirmation, action: 'publish' })
}

export function pinScopedProposal(id: string, proposalId: string, precondition: HeadPrecondition) {
  return api.post<DataResponse<DocumentProposal>>(
    `${documentPath(id)}/proposals/${encodeURIComponent(proposalId)}/pin`, precondition,
  )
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
