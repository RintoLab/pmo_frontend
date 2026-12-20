import { afterEach, expect, it, vi } from 'vitest'
import { getMyEditingBaseline, writeDocumentContent } from '@/api/documentContent'
import { listNativeDocumentLibrary } from '@/api/documentLibrary'
import { listRequirementDocumentCandidates } from '@/api/documents'
import { previewPublication, publishPreview, publishPreviewBatch } from '@/api/proposals'
import type { ExpectedSelection, PublicationEntry, PublishNowContentUpdate } from '@/types/documentPolicy'

function respond(response: object, status = 200) {
  const fetcher = vi.fn(async (_path: string, _init: RequestInit) => Response.json(response, { status }))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}
afterEach(() => vi.unstubAllGlobals())

it('isolates native library filters from the requirement candidate endpoint', async () => {
  const fetcher = respond({ data: [], total: 0 })
  await listNativeDocumentLibrary({ categoryId: null, locked: false, archived: true, q: 'a b', labelIds: [], labelMatch: 'all', sort: 'revision_desc', limit: 20, offset: 0 })
  await listRequirementDocumentCandidates('req/42')
  const paths = fetcher.mock.calls.map(([url]) => new URL(url, 'https://example.test'))
  expect(paths.map(path => path.pathname)).toEqual(['/api/v1/documents/library', '/api/v1/documents'])
  expect(Object.fromEntries(paths[0].searchParams)).toEqual({ scope: 'native', category_id: 'none', locked: 'false',
    archived: 'true', q: 'a b', sort: 'revision_desc', limit: '20', offset: '0' })
  expect(Object.fromEntries(paths[1].searchParams)).toEqual({ scope: 'requirement_candidates', requirement_id: 'req/42' })
})

it('fails closed on an old or unrelated editor read', async () => {
  const fetcher = respond({ data: { working_copies: [] } })
  await expect(getMyEditingBaseline('d/x')).rejects.toMatchObject({ code: 'invalid_response' })
  expect(fetcher).toHaveBeenCalledExactlyOnceWith('/api/v1/documents/d%2Fx/content?working_copy=true&actor_id=me',
    expect.objectContaining({ method: 'GET' }))
})

it.each([[409, 'document_scope_conflict'], [422, 'intent_required'], [503, 'internal_server_error']] as const)(
  'does not replace the captured direct write after %s', async (status, code) => {
    const fetcher = respond({ code }, status)
    const input: PublishNowContentUpdate = { scope: 'native', scope_binding_id: 'live', base_revision_id: 'H',
      intent: 'publish_now', expected_mode: 'direct', title: '', block_ops: [
        { op: 'insert_after', client_ref: 'x', after_block_id: 'a', content: 'X' },
        { op: 'insert_after', client_ref: 'y', after_client_ref: 'x', content: 'Y' },
      ] }
    await expect(writeDocumentContent('d', input)).rejects.toMatchObject({ status, code })
    expect(fetcher).toHaveBeenCalledExactlyOnceWith('/api/v1/documents/d/content',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify(input) }))
  },
)

it('sends flat single publication requests and one atomic batch confirmation with a single match value', async () => {
  const fetcher = respond({})
  const entry: PublicationEntry = { scope: 'native', scope_binding_id: 'B', base_revision_id: 'H', expected_mode: 'manual', proposal_ids: ['P'] }
  const expected_selection: ExpectedSelection[] = [{ proposal_id: 'P', actor_id: 'a', working_copy_id: 'W', working_copy_version: 3,
    diff: { operation: 'title', anchor: null, before: '', after: 'New' } }]
  const confirm = { ...entry, expected_selection }
  await previewPublication('d/1', entry)
  await publishPreview('d/1', { ...confirm, preview_match: 'S' })
  await publishPreviewBatch('S2', [{ ...confirm, document_id: 'd/1' }, { ...confirm, document_id: 'd/2' }])
  expect(fetcher.mock.calls.map(([path, init]) => [path, JSON.parse(String(init.body))])).toEqual([
    ['/api/v1/documents/d%2F1/commit', { ...entry, action: 'preview' }],
    ['/api/v1/documents/d%2F1/commit', { ...confirm, preview_match: 'S', action: 'publish' }],
    ['/api/v1/commits', { action: 'publish', preview_match: 'S2', commits: [{ ...confirm, document_id: 'd/1' }, { ...confirm, document_id: 'd/2' }] }],
  ])
})
