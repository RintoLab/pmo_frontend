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
  DocumentCommitInput,
  DocumentScopeContention,
  ProposalContentions,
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

export async function listContentions(
  documentId: string,
  signal?: AbortSignal,
): Promise<ProposalContentions> {
  const response = await api.get<{
    data: Contention[]
    document_scopes?: DocumentScopeContention[]
  }>(`${documentPath(documentId)}/contentions`, signal)
  return {
    blocks: response.data,
    documentScopes: response.document_scopes ?? [],
  }
}

/**
 * 某个话题眼中的块列表。revision_id 是渐进增强字段：旧服务端缺席时，
 * 调用方必须继续展示内容，但不能据此宣称 document 提案已过期。
 */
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

/** 采用该版；其余 live 提案转 rejected，赢家仍为 live，尚未提交。 */
export function decideProposal(
  documentId: string,
  proposalId: string,
  signal?: AbortSignal,
) {
  return api.post<DataResponse<BlockProposal>>(
    `${documentPath(documentId)}/proposals/${encodeURIComponent(proposalId)}/decide`,
    undefined,
    signal,
  )
}

export function rebaseProposal(
  documentId: string,
  proposalId: string,
  signal?: AbortSignal,
) {
  return api.post<DataResponse<BlockProposal>>(
    `${documentPath(documentId)}/proposals/${encodeURIComponent(proposalId)}/rebase`,
    undefined,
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
      const scope = p.scope === 'document' || p.scope === 'title' ? p.scope : 'block'
      if (
        typeof p.id !== 'string' ||
        (scope === 'block' && typeof p.block_id !== 'string') ||
        (scope !== 'block' && p.block_id !== null)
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
  return api.post<DataResponse<DocRevisionSummary[]>>(
    '/commits',
    { commits: entries },
    signal,
  )
}
