import { api } from '@/api/client'
import { ApiError } from '@/api/errors'
import { getActiveLocale, translate } from '@/i18n'
import type { DataResponse, ListResponse } from '@/types/api'
import type {
  BatchCommitEntry,
  BlockProposal,
  BlockProposalCreateInput,
  Contention,
  ConversationWorkingSet,
  ConversationDocumentBlocksResponse,
  DocRevision,
  DocRevisionSummary,
  Document,
  ProposalCommitInput,
  ProposalCommitResponse,
  ProposalListResponse,
  ProposalResponse,
  ProposalStatus,
  ProposedResponse,
  WorkingSetEntry,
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

/** 某个话题眼中的派生视图：当前正文 + 它自己还能应用的改动。 */
export function getConversationDocumentBlocks(
  documentId: string,
  conversationId: string,
  signal?: AbortSignal,
) {
  return api.get<ConversationDocumentBlocksResponse>(
    `${documentPath(documentId)}/conversations/${encodeURIComponent(conversationId)}/blocks`,
    signal,
  )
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

// ---- 跨文档工作集 / 批量提交 ------------------------------------------------

/**
 * 轻量校验：不是 schedule.ts 那种逐字段硬校验，但形状不对就不给调用方。
 * 文档 / 提案本身沿用现有类型，contended 是本端点独有的派生字段。
 */
export function parseWorkingSet(raw: unknown): ConversationWorkingSet | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  const documents = Array.isArray(rec.documents) ? rec.documents : null
  if (!documents) return null
  const documentCount = typeof rec.document_count === 'number' ? rec.document_count : null
  const proposalCount = typeof rec.proposal_count === 'number' ? rec.proposal_count : null
  if (documentCount === null || proposalCount === null) return null

  const entries: WorkingSetEntry[] = []
  for (const item of documents) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null
    const entry = item as Record<string, unknown>
    const document = entry.document as Document | null
    if (
      !document ||
      typeof document !== 'object' ||
      typeof (document as Document).id !== 'string' ||
      !document.latest_revision ||
      typeof (document.latest_revision as DocRevisionSummary).id !== 'string'
    ) {
      return null
    }
    const proposals = Array.isArray(entry.proposals) ? entry.proposals : null
    if (!proposals) return null
    const parsedProposals: WorkingSetEntry['proposals'] = []
    for (const proposal of proposals) {
      if (!proposal || typeof proposal !== 'object') return null
      const p = proposal as Record<string, unknown>
      const scope = p.scope
      if (
        typeof p.id !== 'string' ||
        (scope !== 'block' && scope !== 'title') ||
        (scope === 'block' && typeof p.block_id !== 'string') ||
        (scope === 'title' && p.block_id !== null)
      ) return null
      parsedProposals.push({
        ...(proposal as BlockProposal),
        scope,
        contended: p.contended === true,
      })
    }
    entries.push({ document, proposals: parsedProposals })
  }
  return { document_count: documentCount, proposal_count: proposalCount, documents: entries }
}

/** 一次拿到整个话题的待提交工作集（按文档分组、带 contended）；404 = 话题不存在。 */
export async function getConversationWorkingSet(
  conversationId: string,
  signal?: AbortSignal,
): Promise<DataResponse<ConversationWorkingSet>> {
  const res = await api.get<DataResponse<unknown>>(
    `/conversations/${encodeURIComponent(conversationId)}/proposals`,
    signal,
  )
  const workingSet = parseWorkingSet(res.data)
  if (!workingSet) {
    throw new ApiError({
      status: 0,
      code: 'invalid_response',
      message: translate(getActiveLocale(), 'error.network.invalidJson'),
    })
  }
  return { data: workingSet }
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
