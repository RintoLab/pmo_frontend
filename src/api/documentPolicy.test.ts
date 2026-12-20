import { afterEach, expect, it, vi } from 'vitest'
import { getMyEditingBaseline, writeDocumentContent } from '@/api/documentContent'
import { listNativeDocumentLibrary } from '@/api/documentLibrary'
import { getDocumentProjection, getRevision, listRequirementDocumentCandidates, updateRequirementDocumentKind } from '@/api/documents'
import { previewPublication, previewPublicationBatch, publishPreview, publishPreviewBatch } from '@/api/proposals'
import { confirmPublicationBatch, requirementMetadataPrecondition } from '@/lib/documentPolicy'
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
  const entry: PublicationEntry = { scope: 'native', scope_binding_id: 'B', base_revision_id: 'H', expected_mode: 'manual', proposal_ids: ['P'] }
  const expected_selection: ExpectedSelection[] = [{ proposal_id: 'P', actor_id: 'a', working_copy_id: 'W', working_copy_version: 3,
    diff: { operation: 'title', anchor: null, before: '', after: 'New' } }]
  const confirm = { ...entry, expected_selection }
  const commits = [{ ...entry, document_id: 'd/1' }, { ...entry, scope: 'requirement' as const, expected_requirement_id: 'R', document_id: 'd/2' }]
  const fetcher = respond({ preview_match: 'S2', previews: commits.map(item => ({ document_id: item.document_id, current_revision_id: 'H', expected_selection })) })
  await previewPublication('d/1', entry)
  await publishPreview('d/1', { ...confirm, preview_match: 'S' })
  const preview = await previewPublicationBatch(commits)
  const confirmation = confirmPublicationBatch(commits, commits, preview)
  expect(confirmation).not.toBeNull()
  await publishPreviewBatch(confirmation!)
  expect(fetcher.mock.calls.map(([path, init]) => [path, JSON.parse(String(init.body))])).toEqual([
    ['/api/v1/documents/d%2F1/commit', { ...entry, action: 'preview' }],
    ['/api/v1/documents/d%2F1/commit', { ...confirm, preview_match: 'S', action: 'publish' }],
    ['/api/v1/commits', { action: 'preview', commits }],
    ['/api/v1/commits', { action: 'publish', preview_match: 'S2', commits: commits.map(item => ({ ...item, expected_selection })) }],
  ])
  expect(confirmPublicationBatch(commits, [{ ...commits[0], scope_binding_id: 'new' }, commits[1]], preview)).toBeNull()
  expect(confirmPublicationBatch(commits, commits, { ...preview, previews: [...preview.previews].reverse() })).toBeNull()
})

it.each([['draft', 'direct'], ['formal', 'manual']] as const)(
  'changes requirement purpose using the observed %s projection without moving ownership', async (status, publish_mode) => {
    const fetcher = respond({ data: {} })
    const input = requirementMetadataPrecondition({ scope: 'requirement', requirement_id: 'R', scope_binding_id: null,
      latest_revision: { id: 'H' }, archived_at: null, status, publish_mode })
    expect(input).not.toBeNull()
    await updateRequirementDocumentKind('d/1', { ...input!, kind: 'task' })
    expect(fetcher).toHaveBeenCalledExactlyOnceWith('/api/v1/documents/d%2F1', expect.objectContaining({ method: 'PATCH',
      body: JSON.stringify({ scope: 'requirement', scope_binding_id: null, expected_requirement_id: 'R',
        base_revision_id: 'H', expected_status: status, expected_mode: publish_mode, kind: 'task' }) }))
  },
)

it('never rebuilds an out-of-date requirement classification against the returned mode', async () => {
  const fetcher = respond({ code: 'publish_mode_conflict', details: { status: 'formal', publish_mode: 'manual' } }, 409)
  await expect(updateRequirementDocumentKind('d', { scope: 'requirement', scope_binding_id: 'B', expected_requirement_id: 'R',
    base_revision_id: 'H', expected_status: 'draft', expected_mode: 'direct', kind: 'task' })).rejects.toMatchObject({
    status: 409, code: 'publish_mode_conflict',
  })
  expect(fetcher).toHaveBeenCalledTimes(1)
})

it('reads the scoped native summary and exact revision with distinct server creators', async () => {
  const scope = { scope: 'native', locked: false, category_id: null, scope_binding_id: 'B', publish_mode: 'direct', content_format: 'blocks_v2' }
  const revision = { document_id: 'd', id: 'H', parent_id: 'first', title: 'Latest title', creator_id: 'last-actor', blocks: [] }
  const fetcher = respond({ data: { ...scope, id: 'd', creator_id: 'first-actor', last_updated_by_id: 'last-actor', latest_revision: revision } })
  expect((await getDocumentProjection('d')).data).toMatchObject({ creator_id: 'first-actor', last_updated_by_id: 'last-actor' })
  fetcher.mockImplementation(async () => Response.json({ data: { ...scope, ...revision } }))
  expect((await getRevision('d', 'H')).data).toMatchObject({ ...scope, creator_id: 'last-actor' })
  await expect(getRevision('d', 'first')).rejects.toMatchObject({ code: 'invalid_response' })
})
