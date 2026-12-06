import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/api/client'
import { getMyWorkingCopy, updateDocumentContent } from '@/api/documentContent'
import { commitProposalSelection, getProposal, listProposals, pinProposal } from '@/api/proposals'

vi.mock('@/api/client', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
}))

beforeEach(() => vi.clearAllMocks())

describe('document review REST contract', () => {
  it('reads net differences, fetches and pins the same UUID', async () => {
    const change = { id: 'p', operation: 'title', before: 'A', after: 'B' }
    vi.mocked(api.get).mockResolvedValueOnce({ data: [change], meta: { current_revision_id: 'r' } })
      .mockResolvedValueOnce({ data: change })
    vi.mocked(api.post).mockResolvedValue({ data: { ...change, captured_at: 'today' } })
    expect(await listProposals('d/a')).toMatchObject({ data: [change], meta: { current_revision_id: 'r' } })
    expect(await getProposal('d/a', 'p')).toMatchObject({ data: change })
    expect(await pinProposal('d/a', 'p')).toMatchObject({ data: { id: 'p', captured_at: 'today' } })
    expect(api.get).toHaveBeenNthCalledWith(1, '/documents/d%2Fa/proposals', undefined)
    expect(api.get).toHaveBeenNthCalledWith(2, '/documents/d%2Fa/proposals/p', undefined)
    expect(api.post).toHaveBeenCalledWith('/documents/d%2Fa/proposals/p/pin')
  })

  it('publishes the exact explicit selection against the reviewed base', async () => {
    const input = { base_revision_id: 'r', proposal_ids: ['second', 'title'] }
    await commitProposalSelection('d', input)
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/documents/d/commit', input)
  })

  it('reads and updates only the caller’s working copy with the version actually read', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { working_copies: [{ base_revision_id: 'r', version: 7 }] } })
    vi.mocked(api.put).mockResolvedValue({ data: { outcome: 'working_copy_saved' } })
    const copy = await getMyWorkingCopy('d')
    expect(api.get).toHaveBeenCalledExactlyOnceWith('/documents/d/content?working_copy=true&actor_id=me', undefined)
    const input = { base_revision_id: copy.base_revision_id, working_copy_version: copy.version, title: 'New' }
    expect(await updateDocumentContent('d', input)).toMatchObject({ outcome: 'working_copy_saved' })
    expect(api.put).toHaveBeenCalledExactlyOnceWith('/documents/d/content', input)
  })
})
