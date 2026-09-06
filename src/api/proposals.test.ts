import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  adoptProposal,
  commitMany,
  commitProposalSelection,
  getConversationWorkingSet,
  getConversationDocumentBlocks,
  listContentions,
  listProposals,
  parseWorkingSet,
  rejectProposal,
  unadoptProposal,
  updateProposalStaged,
} from '@/api/proposals'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('proposal API', () => {
  it('encodes proposal list filters', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: [] }))
    vi.stubGlobal('fetch', fetchMock)

    await listProposals('doc/1', {
      status: 'live',
      block_id: 'block 1',
      conversation_id: 'topic/1',
    })

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc%2F1/proposals?status=live&block_id=block+1&conversation_id=topic%2F1',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('reads contentions as pairs rather than groups', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      data: [
        {
          reason: 'competing_text',
          proposal_ids: ['p-1', 'p-2'],
          scope: 'block',
          block_id: 'block-1',
        },
      ],
    }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await listContentions('doc-1')

    expect(result[0].proposal_ids).toEqual(['p-1', 'p-2'])
    expect(result[0].reason).toBe('competing_text')
  })

  it('reads a topic\'s derived view, and what could not be laid over it', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      data: [],
      revision_id: 'revision-2',
      title: 'Doc',
      unapplicable: [{ proposal_id: 'p-9', reason: 'target_deleted' }],
    }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await getConversationDocumentBlocks('doc/1', 'topic/1')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc%2F1/conversations/topic%2F1/blocks',
      expect.objectContaining({ method: 'GET' }),
    )
    expect(result.revision_id).toBe('revision-2')
    expect(result.unapplicable[0].reason).toBe('target_deleted')
  })

  it('sets staged with an explicit boolean', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: { staged: true } }))
    vi.stubGlobal('fetch', fetchMock)

    await updateProposalStaged('doc/1', 'proposal/1', true)

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc%2F1/proposals/proposal%2F1',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ staged: true }) }),
    )
  })

  it('adopts against the revision currently being reviewed', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: { adopted: true } }))
    vi.stubGlobal('fetch', fetchMock)

    await adoptProposal('doc-1', 'proposal-1', 'revision-1')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc-1/proposals/proposal-1/adopt',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ base_revision_id: 'revision-1' }),
      }),
    )
  })

  it('unadopts and rejects through separate operations', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: { status: 'live' } }))
    vi.stubGlobal('fetch', fetchMock)

    await unadoptProposal('doc-1', 'proposal-1')
    await rejectProposal('doc-1', 'proposal-2', 'Not needed')

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/v1/documents/doc-1/proposals/proposal-1/unadopt',
      expect.objectContaining({ method: 'POST', body: undefined }),
    )
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/v1/documents/doc-1/proposals/proposal-2/reject',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ reason: 'Not needed' }),
      }),
    )
  })

  it('freezes explicit proposal ids in the target commit request', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      data: null,
      meta: {
        result: 'already_applied',
        accepted_proposal_ids: [],
        superseded_proposal_ids: [],
        already_applied_proposal_ids: ['proposal-1'],
      },
    }))
    vi.stubGlobal('fetch', fetchMock)
    const input = {
      base_revision_id: 'revision-1',
      proposal_ids: ['proposal-1'],
      confirm_annotation_ids: ['annotation-1'],
    }

    await commitProposalSelection('doc-1', input)

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc-1/commit',
      expect.objectContaining({ method: 'POST', body: JSON.stringify(input) }),
    )
  })
})

describe('conversation working set', () => {
  const workingSetBody = {
    document_count: 2,
    proposal_count: 3,
    documents: [
      {
        document: {
          id: 'doc-1',
          latest_revision: { id: 'rev-1', title: '需求文档' },
        },
        proposals: [
          { id: 'p-1', scope: 'block', block_id: 'b-1', contended: false },
          { id: 'p-2', scope: 'block', block_id: 'b-2', contended: true },
        ],
      },
      {
        document: {
          id: 'doc-2',
          latest_revision: { id: 'rev-2', title: '接口文档' },
        },
        proposals: [{ id: 'p-3', scope: 'block', block_id: 'b-9', contended: false }],
      },
    ],
  }

  it('fetches the working set of one conversation', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: workingSetBody }))
    vi.stubGlobal('fetch', fetchMock)

    const res = await getConversationWorkingSet('topic/1')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/conversations/topic%2F1/proposals',
      expect.objectContaining({ method: 'GET' }),
    )
    expect(res.data.document_count).toBe(2)
    expect(res.data.proposal_count).toBe(3)
    expect(res.data.documents[0].proposals[1].contended).toBe(true)
    // contended 缺席时按 false 归一
    expect(res.data.documents[1].proposals[0].contended).toBe(false)
  })

  it('accepts a title proposal with a null block id', () => {
    const parsed = parseWorkingSet({
      document_count: 1,
      proposal_count: 2,
      documents: [{
        document: workingSetBody.documents[0].document,
        proposals: [
          { id: 'p-title', scope: 'title', block_id: null, contended: true },
          { id: 'p-block', scope: 'block', block_id: 'b-1', contended: false },
        ],
      }],
    })

    expect(parsed?.documents[0].proposals.map((proposal) => proposal.scope)).toEqual([
      'title',
      'block',
    ])
  })

  it('rejects malformed working sets instead of passing them through', () => {
    expect(parseWorkingSet(null)).toBeNull()
    expect(parseWorkingSet({})).toBeNull()
    expect(parseWorkingSet({ documents: [], document_count: 0 })).toBeNull()
    expect(
      parseWorkingSet({ ...workingSetBody, documents: [{ document: null }] }),
    ).toBeNull()
    expect(
      parseWorkingSet({
        ...workingSetBody,
        documents: [{ document: workingSetBody.documents[0].document }],
      }),
    ).toBeNull()
    expect(
      parseWorkingSet({
        document_count: 1,
        proposal_count: 1,
        documents: [{
          document: workingSetBody.documents[0].document,
          proposals: [{ id: 'legacy', scope: 'document', block_id: null }],
        }],
      }),
    ).toBeNull()
  })
})

describe('batch commit', () => {
  it('posts one /commits call with every entry, order preserved', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: [{ id: 'r-1' }, { id: 'r-2' }] }, 201))
    vi.stubGlobal('fetch', fetchMock)
    // 每一条都自己点名要发布哪几个提案 —— 和单篇发布同一个理由：不推断。
    const entries = [
      {
        document_id: 'doc-1',
        base_revision_id: 'rev-1',
        proposal_ids: ['p-1'],
        source_conversation_id: 'topic-1',
        change_summary: null,
      },
      {
        document_id: 'doc-2',
        base_revision_id: 'rev-2',
        proposal_ids: ['p-3'],
      },
    ]

    await commitMany(entries)

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/commits',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ commits: entries }),
      }),
    )
  })
})
