import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  adoptProposal,
  commitMany,
  commitProposalSelection,
  listContentions,
  listProposals,
  proposeBlock,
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
    })

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc%2F1/proposals?status=live&block_id=block+1',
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

  it('submits a proposal against a document revision without a topic', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: [] }))
    vi.stubGlobal('fetch', fetchMock)
    const input = { input: { kind: 'title' as const, content: 'New title', base_revision_id: 'r1' } }
    await proposeBlock('doc/1', input)
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/documents/doc%2F1/proposals',
      expect.objectContaining({ method: 'POST', body: JSON.stringify(input) }))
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
