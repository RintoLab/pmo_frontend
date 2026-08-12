import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  commitDocument,
  decideProposal,
  listProposals,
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

    await decideProposal('doc-1', 'proposal/1', 'human-1')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc-1/proposals/proposal%2F1/decide',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ actor_id: 'human-1' }),
      }),
    )
  })

  it('sends block and annotation selections in one commit', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: {} }, 201))
    vi.stubGlobal('fetch', fetchMock)
    const input = {
      actor_id: 'human-1',
      base_revision_id: 'revision-1',
      block_ids: ['block-1'],
      resolve_annotation_ids: ['annotation-1'],
      source_conversation_id: 'topic-1',
      change_summary: 'Align terms',
    }

    await commitDocument('doc-1', input)

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/documents/doc-1/commit',
      expect.objectContaining({ method: 'POST', body: JSON.stringify(input) }),
    )
  })
})
