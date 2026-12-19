import { afterEach, describe, expect, it, vi } from 'vitest'
import { boundLabels, setBound, type Label } from '@/api/labels'
import { verifyLabelTargetAccess } from './useLabelBindings'

const caseId = '01a28e00-0000-7000-8000-0000000000c1'
const actorId = '01a28e00-0000-7000-8000-0000000000c2'
const propId = '01a28e00-0000-7000-8000-0000000000c3'
const labelId = '01a28e00-0000-7000-8000-0000000000c4'

const labelFixture: Label = {
  id: labelId,
  property_id: propId,
  name: 'project',
  value: 'pmo',
  position: 0,
}

const caseDetailFixture = {
  id: caseId,
  title: 'Case title',
  conditions: 'Cond',
  options: ['Opt 1'],
  decision: 'Dec',
  rationale: 'Rat',
  decided_by: {
    mode: 'human',
    people: [{ kind: 'human', label: 'Kenton', actor_id: actorId }],
    basis: { source_index: 1, note: 'Chat' },
  },
  sources: [{ kind: 'chat', locator: 'chat:1', version: 'msg-1' }],
  seq: 2,
  created_at: '2026-12-19T12:00:00Z',
  created_by: actorId,
  channel: 'web',
  pending_delete: { actor_id: actorId, channel: 'mcp', at: '2026-12-19T13:00:00Z' },
  last_edit: null,
  label_ids: [labelId],
  has_more_labels: false,
}

afterEach(() => vi.unstubAllGlobals())

describe('Case label target bindings', () => {
  it('routes cases target to /api/v1/cases/:id/labels for GET/PUT/DELETE', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ data: [labelFixture] }))
      .mockResolvedValueOnce(Response.json({ data: labelFixture }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)

    const target = { kind: 'cases' as const, id: caseId }
    const signal = new AbortController().signal
    expect(await boundLabels(target, signal)).toEqual([labelFixture])
    expect(await setBound(target, labelFixture, true, signal)).toEqual(labelFixture)
    expect(await setBound(target, labelFixture, false, signal)).toBeNull()

    expect(fetchMock.mock.calls.map(([url, init]) => [url, (init as RequestInit).method])).toEqual([
      [`/api/v1/cases/${caseId}/labels`, 'GET'],
      [`/api/v1/cases/${caseId}/labels/${labelId}`, 'PUT'],
      [`/api/v1/cases/${caseId}/labels/${labelId}`, 'DELETE'],
    ])
  })

  it('verifies cases access via GET /api/v1/cases/:id (never requirements) even when pending_delete', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(caseDetailFixture))
    vi.stubGlobal('fetch', fetchMock)

    const result = await verifyLabelTargetAccess(
      { kind: 'cases', id: caseId },
      new AbortController().signal,
    )
    expect(result).toBe('editable')
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      `/api/v1/cases/${caseId}`,
      expect.objectContaining({ method: 'GET', cache: 'no-store' }),
    )
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('/requirements/')
  })

  it('propagates 404 when verifying a deleted case target', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ error: 'not_found' }, { status: 404 })))
    await expect(
      verifyLabelTargetAccess({ kind: 'cases', id: caseId }, new AbortController().signal),
    ).rejects.toMatchObject({ status: 404, code: 'not_found' })
  })
})
