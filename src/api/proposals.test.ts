import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  commitDocument,
  commitMany,
  decideProposal,
  getConversationWorkingSet,
  getConversationDocumentBlocks,
  listContentions,
  listProposals,
  parseWorkingSet,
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

  it('decides a proposal without treating it as committed', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: { status: 'live' } }))
    vi.stubGlobal('fetch', fetchMock)

    await decideProposal('doc-1', 'proposal/1')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc-1/proposals/proposal%2F1/decide',
      expect.objectContaining({
        method: 'POST',
        body: undefined,
      }),
    )
  })

  it('keeps document-level contentions separate from block contentions', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      data: [{ block_id: 'block-1', proposals: [] }],
      document_scopes: [{ scope: 'title', proposals: [] }],
    }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await listContentions('doc-1')

    expect(result.blocks[0].block_id).toBe('block-1')
    expect(result.documentScopes[0].scope).toBe('title')
  })

  it('reads the optional revision id from conversation blocks', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      data: [],
      revision_id: 'revision-2',
      document_proposal: null,
    }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await getConversationDocumentBlocks('doc/1', 'topic/1')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc%2F1/conversations/topic%2F1/blocks',
      expect.objectContaining({ method: 'GET' }),
    )
    expect(result.revision_id).toBe('revision-2')
  })

  it('sends block and annotation selections in one commit', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: {} }, 201))
    vi.stubGlobal('fetch', fetchMock)
    const input = {
      actor_id: 'human-1',
      base_revision_id: 'revision-1',
      block_ids: ['block-1'],
      confirm_annotation_ids: ['annotation-1'],
      source_conversation_id: 'topic-1',
      change_summary: 'Align terms',
    }

    await commitDocument('doc-1', input)

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc-1/commit',
      expect.objectContaining({ method: 'POST', body: JSON.stringify(input) }),
    )
  })

  it('sends a document proposal and explicit block selections together', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: {} }, 201))
    vi.stubGlobal('fetch', fetchMock)
    const input = {
      base_revision_id: 'revision-1',
      document_proposal_id: 'document-proposal-1',
      block_ids: ['block-2', 'block-3'],
    }

    await commitDocument('doc-1', input)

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
          { id: 'p-1', block_id: 'b-1', contended: false },
          { id: 'p-2', block_id: 'b-2', contended: true },
        ],
      },
      {
        document: {
          id: 'doc-2',
          latest_revision: { id: 'rev-2', title: '接口文档' },
        },
        proposals: [{ id: 'p-3', block_id: 'b-9', contended: false }],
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

  it('accepts document and title proposals with a null block id', () => {
    const parsed = parseWorkingSet({
      document_count: 1,
      proposal_count: 2,
      documents: [{
        document: workingSetBody.documents[0].document,
        proposals: [
          { id: 'p-doc', scope: 'document', block_id: null, contended: false },
          { id: 'p-title', scope: 'title', block_id: null, contended: true },
        ],
      }],
    })

    expect(parsed?.documents[0].proposals.map((proposal) => proposal.scope)).toEqual([
      'document',
      'title',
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
  })
})

describe('batch commit', () => {
  it('posts one /commits call with every entry, order preserved', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: [{ id: 'r-1' }, { id: 'r-2' }] }, 201))
    vi.stubGlobal('fetch', fetchMock)
    const entries = [
      {
        document_id: 'doc-1',
        actor_id: 'human-1',
        base_revision_id: 'rev-1',
        block_ids: ['b-1'],
        source_conversation_id: 'topic-1',
        change_summary: null,
      },
      {
        document_id: 'doc-2',
        actor_id: 'human-1',
        base_revision_id: 'rev-2',
        block_ids: [],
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
