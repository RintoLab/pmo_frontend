import { afterEach, describe, expect, it, vi } from 'vitest'
import { getMyEditingBaseline, getDocumentWorkingCopies, getPublishedContent, writeDocumentContent } from '@/api/documentContent'
import { setDocumentPublishLock } from '@/api/documents'
import { confirmPendingResolution, listPendingResolutions, previewPendingResolution } from '@/api/pendingResolutions'
import { ApiError } from '@/api/errors'
import { isUnpublishedChanges, pendingRequestFailure, unpublishedChanges } from '@/lib/documentPolicy'
import { createPendingRequestScope } from '@/lib/pendingRequestScope'
import { nativeActionPermissions, pendingRecoveryObservation, pendingResolutionTarget } from '@/lib/pendingResolutions'
import type { PendingResolutionDecision } from '@/types/pendingResolutions'
import type { ProposalOnlyContentUpdate } from '@/types/documentPolicy'
import fixture from './fixtures/pendingResolutions.v3.json'

const documentId = fixture.detail.response.data.document_id
const operatorId = fixture.detail.response.data.creator_id
const location = { working_copy_id: fixture.merge_preview.request.working_copy_id,
  working_copy_version: fixture.merge_preview.request.working_copy_version, pending_id: fixture.merge_preview.response.data.pending_id }
const decision: PendingResolutionDecision = {
  decision: 'merge_publish', resolution: { ...fixture.merge_preview.request.resolution, operation: 'insert_block' },
}
const discard = { decision: 'discard' } as const
const unlock = { ...fixture.unlock_blocked.request, scope: 'native' } as const
const ownIds = fixture.own_save.request.resolve_pending_ids
const ownInput = { ...fixture.own_save.request, scope: 'native', intent: 'proposal_only', expected_mode: 'manual',
  resolve_pending_ids: [ownIds[0], ...ownIds.slice(1)] } satisfies ProposalOnlyContentUpdate

type Example = { response: object; status: number }
function serve(...examples: Example[]) {
  const fetch = vi.fn<(path: string, init: RequestInit) => Promise<Response>>()
  for (const example of examples) fetch.mockImplementationOnce(async () => Response.json(example.response, { status: example.status }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}
function requests(fetch: ReturnType<typeof serve>) {
  return fetch.mock.calls.map(([path, init]) => [path, init.method, init.body != null ? JSON.parse(String(init.body)) : null])
}
async function readTarget() {
  const { data: head } = await getPublishedContent(documentId)
  const { data: review } = await getDocumentWorkingCopies(documentId)
  const target = pendingResolutionTarget(head, review, location, operatorId)
  if (!target) throw new Error('expected a current authorized fixture')
  return target
}

// #105 fb261311 PendingMerge/PendingResolution projections: the source has no
// block target; confirm stamps the real stable title ID, and history adds the text.
function titleMerge() {
  const copies = structuredClone(fixture.review_copies)
  const item = copies.response.data.working_copies[0].pending[0]
  const pending = { ...item, operation: 'title', block_id: null, before: '旧手册', after: '作者标题', reason: 'conflicting_publication' }
  Object.assign(item, pending)
  const { id: _id, ...source } = pending
  const head = fixture.detail.response.data
  const titleId = head.blocks[0].block_id
  const resolution = { operation: 'set_title', title: '合并标题' } as const
  const preview = { ...fixture.merge_preview.response.data, source, effect: resolution,
    before: { title: head.title, markdown: head.markdown }, after: { title: resolution.title, markdown: head.markdown } }
  const { inserted_block_ids: _ids, ...published } = fixture.merge_confirm.response.data
  const receipt = { ...published.resolution, result: { operation: 'set_title', block_id: titleId } }
  const confirmation = { ...published, resolution: receipt }
  return { copies, titleId, resolution, confirmation,
    preview: { status: 200, response: { data: preview } },
    history: { status: 200, response: { data: [{ ...receipt, source, result: { ...receipt.result, title: resolution.title } }], meta: { next_cursor: null } } },
    nextHead: { status: 200, response: { data: { ...head, current_revision_id: confirmation.current_revision_id,
      revision_id: confirmation.current_revision_id, parent_id: confirmation.previous_revision_id, title: resolution.title,
      blocks: head.blocks.map(block => block.role === 'title' ? { ...block, content: resolution.title } : block) } } } }
}

afterEach(() => vi.unstubAllGlobals())

describe('D2 v3 Appendix A wire fixtures', () => {
  it.each([
    [decision, fixture.merge_preview, fixture.merge_confirm],
    [discard, fixture.discard_preview, fixture.discard_confirm],
  ] as const)('sends only the reviewed operation and validates the exact receipt: $0.decision', async (decision, previewExample, confirmExample) => {
    const fetch = serve(fixture.detail, fixture.review_copies, previewExample, confirmExample)
    const target = await readTarget()
    const plan = await previewPendingResolution(target, decision)
    if (!plan) throw new Error('expected a valid preview')
    expect(plan.preview).toEqual(previewExample.response.data)
    expect(await confirmPendingResolution(plan, target)).toEqual(confirmExample.response.data)
    expect(requests(fetch)).toEqual([
      [`/api/v1${fixture.detail.path}`, 'GET', null], [`/api/v1${fixture.review_copies.path}`, 'GET', null],
      [`/api/v1${previewExample.path}`, 'POST', previewExample.request], [`/api/v1${confirmExample.path}`, 'POST', confirmExample.request],
    ])
  })

  it('confirms a title merge with its stable title ID and reads the new head and full history', async () => {
    const title = titleMerge()
    const fetch = serve(fixture.detail, title.copies, title.preview, { status: 201, response: { data: title.confirmation } }, title.history, title.nextHead)
    const target = await readTarget()
    const plan = await previewPendingResolution(target, { decision: 'merge_publish', resolution: title.resolution })
    if (!plan) throw new Error('expected a title preview')
    expect(plan.preview.source).toMatchObject({ operation: 'title', block_id: null })
    expect(plan.preview.effect).toEqual(title.resolution)
    expect(await confirmPendingResolution(plan, { ...target, title_block_id: null })).toBeNull()
    const confirmed = await confirmPendingResolution(plan, target)
    expect(confirmed).toEqual(title.confirmation)
    const history = await listPendingResolutions(documentId, { pending_id: location.pending_id })
    expect(history.data[0]).toMatchObject({ source: { operation: 'title', block_id: null }, result: { block_id: title.titleId },
      after_revision_id: confirmed?.current_revision_id })
    const { data: head } = await getPublishedContent(documentId)
    expect(head.revision_id).toBe(confirmed?.current_revision_id)
    expect(head.blocks.find(block => block.role === 'title')).toMatchObject({ block_id: title.titleId, content: title.resolution.title })
    expect(requests(fetch).slice(2, 4)).toEqual([
      [`/api/v1${fixture.merge_preview.path}`, 'POST', { ...fixture.merge_preview.request, resolution: title.resolution }],
      [`/api/v1${fixture.merge_confirm.path}`, 'POST', { ...fixture.merge_confirm.request, resolution: title.resolution }],
    ])
  })

  it.each([fixture.detail.response.data.blocks[1].block_id, null, undefined])('rejects a title receipt with the wrong or missing result ID: %s', async block_id => {
    const title = titleMerge()
    const confirm = { ...title.confirmation, resolution: { ...title.confirmation.resolution, result: { operation: 'set_title', block_id } } }
    serve(fixture.detail, title.copies, title.preview, { status: 201, response: { data: confirm } })
    const target = await readTarget()
    const plan = await previewPendingResolution(target, { decision: 'merge_publish', resolution: title.resolution })
    if (!plan) throw new Error('expected a title preview')
    await expect(confirmPendingResolution(plan, target)).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it.each([true, false])('requires an existing-body update to keep its exact block ID (matches: %s)', async matches => {
    const copies = structuredClone(fixture.review_copies)
    const item = copies.response.data.working_copies[0].pending[0]
    const bodyId = fixture.detail.response.data.blocks[1].block_id
    item.block_id = bodyId
    item.reason = 'conflicting_publication'
    const { id: _id, ...source } = item
    const resolution = { operation: 'update_block', content: '改后的正文' } as const
    const before = fixture.merge_preview.response.data.before
    const preview = { ...fixture.merge_preview.response.data, source, effect: { ...resolution, block_id: bodyId }, before,
      after: { ...before, markdown: resolution.content } }
    const { inserted_block_ids: _ids, ...published } = fixture.merge_confirm.response.data
    const receipt = { ...published.resolution, result: { operation: 'update_block', block_id: matches ? bodyId : item.id } }
    serve(fixture.detail, copies, { status: 200, response: { data: preview } },
      { status: 201, response: { data: { ...published, resolution: receipt } } })
    const target = await readTarget()
    const plan = await previewPendingResolution(target, { decision: 'merge_publish', resolution })
    if (!plan) throw new Error('expected a body update preview')
    const confirmation = confirmPendingResolution(plan, target)
    if (matches) await expect(confirmation).resolves.toMatchObject({ resolution: receipt })
    else await expect(confirmation).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('reads the isolated own projection and checks one receipt per submitted pending item', async () => {
    const fetch = serve(fixture.own_copy, fixture.own_save)
    const { data: read } = await getMyEditingBaseline(documentId)
    expect(await writeDocumentContent(documentId, ownInput, { read, actorId: operatorId })).toEqual(fixture.own_save.response.data)
    expect(requests(fetch)).toEqual([[`/api/v1${fixture.own_copy.path}`, 'GET', null], [`/api/v1${fixture.own_save.path}`, 'PUT', fixture.own_save.request]])
  })

  it('a point lookup proves only the item outcome even for the same actor/draft/decision', async () => {
    const fetch = serve(fixture.history_one, { status: 200, response: { data: [], meta: { next_cursor: null } } })
    const query = { pending_id: location.pending_id }
    const page = await listPendingResolutions(documentId, query)
    expect(pendingRecoveryObservation(page, documentId, location.pending_id)).toEqual({ state: 'item_resolved', record: fixture.history_one.response.data[0] })
    expect(pendingRecoveryObservation(page, documentId, fixture.detail.response.data.current_revision_id)).toEqual({ state: 'unknown' })
    expect(page.data[0].resolved_by_actor_id).toBe(operatorId)
    expect(pendingRecoveryObservation(await listPendingResolutions(documentId, query), documentId, location.pending_id)).toEqual({ state: 'unknown' })
    expect(fetch.mock.calls[0]).toEqual([`/api/v1${fixture.history_one.path}`, expect.objectContaining({ cache: 'no-store' })])
  })

  it('validates the per-item blockers for the captured unlock without retrying', async () => {
    const fetch = serve(fixture.detail, fixture.unlock_blocked)
    const { data: head } = await getPublishedContent(documentId)
    const blocked = await setDocumentPublishLock(documentId, unlock, head).catch((error: unknown) => error)
    expect(isUnpublishedChanges(blocked)).toBe(true)
    expect(unpublishedChanges(blocked, unlock)).toEqual(fixture.unlock_blocked.response.details)
    expect(unpublishedChanges(blocked, { ...unlock, scope_binding_id: null })).toBeNull()
    expect(requests(fetch).slice(1)).toEqual([[`/api/v1${fixture.unlock_blocked.path}`, 'PUT', fixture.unlock_blocked.request]])
  })
})

it.each([
  undefined,
  { ...fixture.own_copy.response.data.action_permissions, save_own_pending_with_receipt: 'yes' },
  { ...fixture.own_copy.response.data.action_permissions, save_own_pending_with_receipt: false },
])('does not send selected pending IDs without a valid same-view grant (%j)', async action_permissions => {
  const example = { status: 200, response: { data: { ...fixture.own_copy.response.data, action_permissions } } }
  const fetch = serve(example)
  const { data: read } = await getMyEditingBaseline(documentId)
  await expect(writeDocumentContent(documentId, ownInput, { read, actorId: operatorId })).rejects.toMatchObject({ code: 'pending_receipt_unavailable' })
  expect(requests(fetch)).toHaveLength(1)
})

it('never builds the action from missing or mismatched sources, old blocker locations, or preview-only data', async () => {
  serve(fixture.detail, fixture.review_copies)
  const { data: head } = await getPublishedContent(documentId)
  const { data: review } = await getDocumentWorkingCopies(documentId)
  expect(nativeActionPermissions(head)?.resolve_pending).toBe(true)
  expect(pendingResolutionTarget(head, review, { ...location, working_copy_version: 1 }, operatorId)).toBeNull()
  expect(pendingResolutionTarget({ ...head, scope_binding_id: null }, review, location, operatorId)).toBeNull()
  if (head.scope !== 'native') throw new Error('expected native fixture')
  expect(pendingResolutionTarget({ ...head, action_permissions: undefined }, review, location, operatorId)).toBeNull()
  const old = fixture.review_copies.response.data.working_copies[0]
  const { source_copy_id: _id, ...oldItem } = old.pending[0]
  expect(pendingResolutionTarget(head, { ...review, working_copies: [{ ...old, pending: [{ ...oldItem, operation: 'update' }], blocks: [] }] }, location, operatorId)).toBeNull()
})

it('does not silently retarget, reuse a changed copy or send an invalid new predecessor', async () => {
  const fetch = serve(fixture.detail, fixture.review_copies, fixture.merge_preview)
  const target = await readTarget()
  expect(await previewPendingResolution(target, { decision: 'merge_publish', resolution: { operation: 'update_block', content: 'lost' } })).toBeNull()
  expect(await previewPendingResolution(target, { decision: 'merge_publish', resolution: { operation: 'insert_block', content: 'A', after_block_id: target.pending.block_id, client_ref: 'a' } })).toBeNull()
  const plan = await previewPendingResolution(target, decision)
  if (!plan) throw new Error('expected a valid preview')
  expect(await confirmPendingResolution(plan, { ...target, preconditions: { ...target.preconditions, working_copy_version: 4 } })).toBeNull()
  expect(await confirmPendingResolution(plan, { ...target, operator_id: location.working_copy_id })).toBeNull()
  expect(await confirmPendingResolution(plan, null)).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('rejects a crossed preview without offering a confirmation', async () => {
  const crossed = structuredClone(fixture.merge_preview)
  crossed.response.data.pending_id = documentId
  serve(fixture.detail, fixture.review_copies, crossed)
  await expect(previewPendingResolution(await readTarget(), decision)).rejects.toMatchObject({ code: 'invalid_response' })
})

it.each(['outcome', 'status', 'insert', 'operator'] as const)('treats an inconsistent %s in a success response as unknown', async fault => {
  const wrong = structuredClone(fixture.merge_confirm)
  if (fault === 'outcome') wrong.response.data.resolution.outcome = 'discarded'
  if (fault === 'status') wrong.status = 200
  if (fault === 'insert') wrong.response.data.inserted_block_ids['restored-x'] = location.pending_id
  if (fault === 'operator') wrong.response.data.resolution.resolved_by_actor_id = location.working_copy_id
  const fetch = serve(fixture.detail, fixture.review_copies, fixture.merge_preview, wrong)
  const target = await readTarget()
  const plan = await previewPendingResolution(target, decision)
  if (!plan) throw new Error('expected a valid preview')
  const error = await confirmPendingResolution(plan, target).catch((error: unknown) => error)
  expect(error).toMatchObject({ code: 'invalid_response' })
  expect(pendingRequestFailure(error, 'write')).toBe('unknown')
  expect(fetch).toHaveBeenCalledTimes(4)
})

it.each(['missing', 'partial', 'wrong-key', 'wrong-successor'] as const)('marks a %s own receipt unknown without a fallback save', async fault => {
  const corrupt = structuredClone(fixture.own_save.response.data)
  const receipts = corrupt.pending_resolutions
  if (fault === 'partial') receipts.pop()
  if (fault === 'wrong-key') receipts[1].pending_id = receipts[0].pending_id
  if (fault === 'wrong-successor') Object.assign(receipts[0], { result_working_copy: { id: location.working_copy_id, version: 3 } })
  const fetch = serve(fixture.own_copy, { status: 200, response: { data: { ...corrupt, pending_resolutions: fault === 'missing' ? undefined : receipts } } })
  const { data: read } = await getMyEditingBaseline(documentId)
  const error = await writeDocumentContent(documentId, ownInput, { read, actorId: operatorId }).catch((error: unknown) => error)
  expect(error).toMatchObject({ code: 'invalid_response' })
  expect(pendingRequestFailure(error, 'write')).toBe('unknown')
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('preserves ordinary and requirement saves without requiring the native capability', async () => {
  const fetch = serve(fixture.own_save, fixture.own_save)
  const { resolve_pending_ids: _ids, ...original } = ownInput
  await writeDocumentContent(documentId, { ...original, title: 'Keep input' })
  const { working_copy_id: _copy, ...rest } = original
  const requirement = { ...rest, scope: 'requirement', expected_requirement_id: 'req', resolve_pending_ids: ownInput.resolve_pending_ids } as const
  await writeDocumentContent(documentId, requirement)
  expect(requests(fetch).map(([, , body]) => body)).toEqual([{ ...original, title: 'Keep input' }, requirement])
})

it('passes a rejection back to the caller without changing the confirmed target or replaying', async () => {
  const fetch = serve(fixture.detail, fixture.review_copies, fixture.discard_preview,
    { status: 409, response: { error: 'working_copy_conflict' } })
  const target = await readTarget()
  const plan = await previewPendingResolution(target, discard)
  if (!plan) throw new Error('expected a valid preview')
  const error = await confirmPendingResolution(plan, target).catch((error: unknown) => error)
  expect(error).toMatchObject({ status: 409, code: 'working_copy_conflict' })
  expect(pendingRequestFailure(error, 'write')).toBe('refresh')
  expect(requests(fetch).at(-1)?.[2]).toEqual(fixture.discard_confirm.request)
  expect(fetch).toHaveBeenCalledTimes(4)
})

it('treats partial or malformed 409 details as blocked but unlocatable', () => {
  const details = fixture.unlock_blocked.response.details
  for (const malformed of [
    { ...details, pending_count: 0 },
    { ...details, blockers: [{ ...details.blockers[0], pending_ids: [] }] },
    { ...details, blockers: [{ ...details.blockers[0], pending_count: 2, pending_ids: [location.pending_id, location.pending_id] }] },
    { ...details, scope_binding_id: undefined },
  ]) {
    const error = new ApiError({ status: 409, code: 'unpublished_changes', message: '', details: malformed })
    expect(isUnpublishedChanges(error)).toBe(true)
    expect(unpublishedChanges(error, unlock)).toBeNull()
  }
})

it('falls closed on unlock with an old server before sending any write', async () => {
  const fetch = serve({ status: 200, response: { data: { ...fixture.detail.response.data, action_permissions: undefined } } })
  const { data: head } = await getPublishedContent(documentId)
  await expect(setDocumentPublishLock(documentId, unlock, head)).rejects.toMatchObject({ code: 'unlock_permission_unavailable' })
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each([401, 403, 404])('clears protected access on %s and neither accepts a late read nor clears a newer scope again', async status => {
  const scope = createPendingRequestScope()
  const earlier = scope.capture()
  serve({ status, response: {} })
  const fail = await listPendingResolutions(documentId, { pending_id: location.pending_id }, earlier).catch((error: unknown) => error)
  expect(pendingRequestFailure(fail, 'read')).toBe('clear_access')
  expect(scope.clearAccess(earlier)).toBe(true)
  expect(earlier.aborted).toBe(true)
  expect(scope.isCurrent(earlier)).toBe(false)
  const next = scope.capture()
  expect(scope.clearAccess(earlier)).toBe(false)
  expect(scope.isCurrent(next)).toBe(true)
})
