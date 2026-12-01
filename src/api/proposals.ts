import { api } from '@/api/client'
import type { ListResponse } from '@/types/api'
import type {
  BatchCommitEntry,
  BlockProposalCreateInput,
  Contention,
  DocRevision,
  ProposalCommitInput,
  ProposalCommitResponse,
  ProposalListResponse,
  ProposalResponse,
  ProposalStatus,
  ProposedResponse,
} from '@/types/docs'

function documentPath(documentId: string): string {
  return `/documents/${encodeURIComponent(documentId)}`
}

export type ProposalListFilter = {
  status?: ProposalStatus
  block_id?: string
}

export function listProposals(
  documentId: string,
  filter: ProposalListFilter = {},
  signal?: AbortSignal,
) {
  const query = new URLSearchParams()
  if (filter.status) query.set('status', filter.status)
  if (filter.block_id) query.set('block_id', filter.block_id)
  const suffix = query.size > 0 ? `?${query}` : ''
  return api.get<ProposalListResponse>(
    `${documentPath(documentId)}/proposals${suffix}`,
    signal,
  )
}

export function getProposal(
  documentId: string,
  proposalId: string,
  signal?: AbortSignal,
) {
  return api.get<ProposalResponse>(
    `${documentPath(documentId)}/proposals/${encodeURIComponent(proposalId)}`,
    signal,
  )
}

/**
 * AI/agent 写入提案；人类审阅界面不直接编辑正文。
 *
 * 整篇 markdown 是输入格式，回来的是它拆成的若干条局部提案 —— 没有一条代表
 * 「这次重写」，因为人对其中每一件事会有单独的意见。
 */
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

/** 两两一对的冲突关系。不是分组：冲突是关系，不传递。 */
export async function listContentions(
  documentId: string,
  signal?: AbortSignal,
): Promise<Contention[]> {
  const response = await api.get<ListResponse<Contention>>(
    `${documentPath(documentId)}/contentions`,
    signal,
  )
  return response.data
}


/** 只存勾选框。不是 toggle：传什么存什么，重复存同一个值是正常操作。 */
export function updateProposalStaged(
  documentId: string,
  proposalId: string,
  staged: boolean,
  signal?: AbortSignal,
) {
  return api.patch<ProposalResponse>(
    `${documentPath(documentId)}/proposals/${encodeURIComponent(proposalId)}`,
    { staged },
    signal,
  )
}

/**
 * 在互相竞争的候选里选这一条。
 *
 * 落选的仍然 live，只是掉了勾选 —— 没有任何东西被裁掉。只有发布才会作废它们，
 * 而且只作废真正冲突的那几条。已有别的候选被选用时会被拒绝：界面允许先预览
 * 其他候选，只在确认采用新候选时才先 unadopt 原候选。
 */
export function adoptProposal(
  documentId: string,
  proposalId: string,
  baseRevisionId: string,
  signal?: AbortSignal,
) {
  return api.post<ProposalResponse>(
    `${documentPath(documentId)}/proposals/${encodeURIComponent(proposalId)}/adopt`,
    { base_revision_id: baseRevisionId },
    signal,
  )
}

/** 只清掉这一条的选用。不恢复任何东西：不恢复拒绝，也不恢复别人当初的勾选。 */
export function unadoptProposal(
  documentId: string,
  proposalId: string,
  signal?: AbortSignal,
) {
  return api.post<ProposalResponse>(
    `${documentPath(documentId)}/proposals/${encodeURIComponent(proposalId)}/unadopt`,
    undefined,
    signal,
  )
}

/** 主动说不要。没有撤回、删除或撤销与之并列 —— 行还在，理由也留着。 */
export function rejectProposal(
  documentId: string,
  proposalId: string,
  reason?: string,
  signal?: AbortSignal,
) {
  return api.post<ProposalResponse>(
    `${documentPath(documentId)}/proposals/${encodeURIComponent(proposalId)}/reject`,
    reason ? { reason } : undefined,
    signal,
  )
}

/**
 * 发布本次明确选择的提案，仅此而已。
 *
 * 服务端不推断任何东西：不看服务器上存着的勾选，不顺手带上没人争的标题，也不
 * 替你补上被依赖的提案。所以一次没送达的 PATCH 只会让人少一个勾，不会让发布
 * 的内容变成别的。
 */
export function commitProposalSelection(
  documentId: string,
  input: ProposalCommitInput,
  signal?: AbortSignal,
) {
  return api.post<ProposalCommitResponse>(
    `${documentPath(documentId)}/commit`,
    input,
    signal,
  )
}


/**
 * 一个事务提交 N 篇文档：任何一条失败整批回滚，错误 details.document_id
 * 指出是哪一篇。返回顺序 = 请求顺序。
 */
export function commitMany(
  entries: readonly BatchCommitEntry[],
  signal?: AbortSignal,
) {
  return api.post<{
    data: (DocRevision | null)[]
    meta: ProposalCommitResponse['meta'][]
  }>('/commits', { commits: entries }, signal)
}
