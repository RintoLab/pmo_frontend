import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  deleteCase,
  getCase,
  getDeletionImpact,
  linkCase,
  linkKnowledge,
  listCaseEdits,
  listCaseLinks,
  listCases,
  listDeletionImpactPeers,
  listKnowledgeCaseContext,
  registerCase,
  searchCases,
  unlinkCase,
  unlinkKnowledge,
  unvoidCase,
  updateCase,
  voidCase,
  type CaseDetail,
  type CaseSummary,
  type DeletionImpact,
} from './cases'

const id1 = '01a28e00-0000-7000-8000-000000000001'
const id2 = '01a28e00-0000-7000-8000-000000000002'
const edgeId = '01a28e00-0000-7000-8000-000000000003'
const actorId = '01a28e00-0000-7000-8000-000000000004'
const reqId = '01a28e00-0000-7000-8000-000000000005'
const label1 = '01a28e00-0000-7000-8000-000000000006'
const label2 = '01a28e00-0000-7000-8000-000000000007'

const summaryFixture: CaseSummary = {
  id: id1,
  title: 'Keep REST backward compatibility',
  pending_delete: false,
  conditions: 'Legacy clients still call v1',
  decision: 'Keep v1 endpoint until Q3',
  rationale: 'Avoid breaking deployed clients',
  truncated_fields: ['conditions'],
}

const detailFixture: CaseDetail = {
  id: id1,
  title: 'Keep REST backward compatibility',
  conditions: 'Legacy clients still call v1',
  options: ['Drop v1 now', 'Keep v1 until Q3'],
  decision: 'Keep v1 until Q3',
  rationale: 'Avoid breaking deployed clients',
  decided_by: {
    mode: 'human',
    people: [{ kind: 'human', label: 'Kenton', actor_id: actorId }],
    basis: { source_index: 1, note: 'Explicit decision in chat' },
  },
  sources: [{ kind: 'chat', locator: 'chat:room-1#msg-9', version: 'msg-9' }],
  seq: 3,
  created_at: '2026-12-19T12:00:00Z',
  created_by: actorId,
  channel: 'web',
  pending_delete: null,
  last_edit: null,
  label_ids: [label1],
  has_more_labels: false,
}

const impactFixture: DeletionImpact = {
  case: {
    id: id1,
    title: detailFixture.title,
    decision: detailFixture.decision,
    pending_delete: { actor_id: actorId, channel: 'mcp', at: '2026-12-19T13:00:00Z' },
    seq: 3,
  },
  counts: { facts: 1, habits: 0, outbound_cases: 1, inbound_cases: 0, labels: 2 },
  peers: {
    facts: {
      items: [{
        edge_id: edgeId,
        target_id: id2,
        target_kind: 'fact',
        display_title: 'Legacy clients use v1',
        excerpt: 'Observed in telemetry',
        archived: false,
        created_at: '2026-12-19T12:10:00Z',
      }],
      next_cursor: null,
    },
    habits: { items: [], next_cursor: null },
    outbound_cases: {
      items: [{
        edge_id: edgeId,
        target_id: id2,
        target_kind: 'case',
        direction: 'outbound',
        kind: 'replaces',
        display_title: 'Earlier API decision',
        pending_delete: true,
        created_at: '2026-12-19T12:20:00Z',
      }],
      next_cursor: 'cur-2',
    },
    inbound_cases: { items: [], next_cursor: null },
  },
}

function mockFetch(response: Response) {
  const fn = vi.fn().mockResolvedValueOnce(response)
  vi.stubGlobal('fetch', fn)
  return fn
}

afterEach(() => vi.unstubAllGlobals())

describe('cases API client', () => {
  it('lists cases with no-store, deduped labels, and rejects q on listCases', async () => {
    const fetcher = mockFetch(Response.json({ items: [summaryFixture], next_cursor: null }))
    const page = await listCases({
      pending_delete: true,
      label_ids: [label1, label1, label2],
      label_match: 'any',
      limit: 20,
    })
    expect(page).toEqual({ items: [summaryFixture], next_cursor: null })
    expect(fetcher).toHaveBeenCalledWith(
      `/api/v1/cases?pending_delete=true&label_ids=${encodeURIComponent(`${label1},${label2}`)}&label_match=any&limit=20`,
      expect.objectContaining({ method: 'GET', cache: 'no-store' }),
    )
    await expect(listCases({ q: 'bad' } as never)).rejects.toThrow(TypeError)
  })

  it('omits label_match when label_ids is empty', async () => {
    const fetcher = mockFetch(Response.json({ items: [], next_cursor: null }))
    await listCases({ label_ids: [], label_match: 'any' })
    expect(fetcher).toHaveBeenCalledWith('/api/v1/cases', expect.objectContaining({ cache: 'no-store' }))
  })

  it('validates searchCases q length in UTF-8 bytes and calls /cases/search', async () => {
    await expect(searchCases({ q: '   ' })).rejects.toThrow(TypeError)
    await expect(searchCases({ q: '汉'.repeat(86) })).rejects.toThrow(TypeError) // 258 B > 256 B
    const fetcher = mockFetch(Response.json({ items: [summaryFixture], next_cursor: 'next-1' }))
    const res = await searchCases({ q: '  legacy  ' })
    expect(res.next_cursor).toBe('next-1')
    expect(fetcher).toHaveBeenCalledWith(
      '/api/v1/cases/search?q=legacy',
      expect.objectContaining({ method: 'GET', cache: 'no-store' }),
    )
  })

  it('decodes getCase, listCaseEdits, listCaseLinks, and listKnowledgeCaseContext with identity checks', async () => {
    const f1 = mockFetch(Response.json(detailFixture))
    expect(await getCase(id1)).toEqual(detailFixture)
    expect(f1).toHaveBeenCalledWith(`/api/v1/cases/${id1}`, expect.objectContaining({ cache: 'no-store' }))

    mockFetch(Response.json({ ...detailFixture, id: id2 }))
    await expect(getCase(id1)).rejects.toMatchObject({ code: 'invalid_response' })

    mockFetch(Response.json({ items: [], next_cursor: null }))
    expect(await listCaseEdits(id1)).toEqual({ items: [], next_cursor: null })

    const fLinks = mockFetch(Response.json({ items: impactFixture.peers.outbound_cases.items, next_cursor: null }))
    const links = await listCaseLinks(id1, { target_kind: 'case' })
    expect(links.items[0].direction).toBe('outbound')
    expect(fLinks).toHaveBeenCalledWith(
      `/api/v1/cases/${id1}/links?target_kind=case`,
      expect.objectContaining({ cache: 'no-store' }),
    )

    const fCtx = mockFetch(Response.json({ items: [summaryFixture], next_cursor: null }))
    expect(await listKnowledgeCaseContext('fact', id2)).toEqual({ items: [summaryFixture], next_cursor: null })
    expect(fCtx).toHaveBeenCalledWith(
      `/api/v1/facts/${id2}/cases?limit=5`,
      expect.objectContaining({ cache: 'no-store' }),
    )
  })

  it('handles registerCase (201) and updateCase (200) minimal receipts', async () => {
    const fReg = mockFetch(Response.json({ id: id1, seq: 1 }, { status: 201 }))
    const receipt = await registerCase({
      title: detailFixture.title,
      conditions: detailFixture.conditions,
      options: detailFixture.options,
      decision: detailFixture.decision,
      rationale: detailFixture.rationale,
      decided_by: detailFixture.decided_by,
      sources: detailFixture.sources,
      request_id: reqId,
    })
    expect(receipt).toEqual({ id: id1, seq: 1 })
    expect(fReg).toHaveBeenCalledWith('/api/v1/cases', expect.objectContaining({ method: 'POST', redirect: 'error' }))

    const fPatch = mockFetch(Response.json({ id: id1, seq: 4, changed: true }))
    expect(await updateCase(id1, {
      expected_seq: 3,
      patch: { title: 'Updated' },
      correction_note: 'Fix typo',
    })).toEqual({ id: id1, seq: 4, changed: true })
    expect(fPatch).toHaveBeenCalledWith(`/api/v1/cases/${id1}`, expect.objectContaining({ method: 'PATCH', redirect: 'error' }))
  })

  it('parses voidCase and unvoidCase as 200 JSON {id, changed} and validates expected_seq', async () => {
    const fVoid = mockFetch(Response.json({ id: id1, changed: true }))
    expect(await voidCase(id1)).toEqual({ id: id1, changed: true })
    expect(fVoid).toHaveBeenCalledWith(
      `/api/v1/cases/${id1}/pending-delete`,
      expect.objectContaining({ method: 'PUT', redirect: 'error' }),
    )

    await expect(unvoidCase(id1, 0)).rejects.toThrow(TypeError)
    await expect(unvoidCase(id1, 1.5)).rejects.toThrow(TypeError)

    const fUnvoid = mockFetch(Response.json({ id: id1, changed: false }))
    expect(await unvoidCase(id1, 3)).toEqual({ id: id1, changed: false })
    expect(fUnvoid).toHaveBeenCalledWith(
      `/api/v1/cases/${id1}/pending-delete?expected_seq=3`,
      expect.objectContaining({ method: 'DELETE', redirect: 'error' }),
    )
  })

  it('handles knowledge/case link mutations and blocks self-links client-side', async () => {
    mockFetch(Response.json({ id: edgeId, changed: true }))
    expect(await linkKnowledge(id1, 'habit', id2)).toEqual({ id: edgeId, changed: true })

    mockFetch(Response.json({ changed: true }))
    expect(await unlinkKnowledge(id1, 'habit', id2)).toEqual({ changed: true })

    await expect(linkCase(id1, id1, 'replaces')).rejects.toMatchObject({ status: 422, code: 'case_self_link' })

    const fLinkCase = mockFetch(Response.json({ id: edgeId, changed: true }))
    expect(await linkCase(id1, id2, 'supplements')).toEqual({ id: edgeId, changed: true })
    expect(fLinkCase).toHaveBeenCalledWith(
      `/api/v1/cases/${id1}/links/case/${id2}/supplements`,
      expect.objectContaining({ method: 'PUT', redirect: 'error' }),
    )

    mockFetch(Response.json({ changed: false }))
    expect(await unlinkCase(id1, id2, 'supplements')).toEqual({ changed: false })
  })

  it('fetches deletion impact and paginated peers using group + expected_seq', async () => {
    const fImpact = mockFetch(Response.json(impactFixture))
    expect(await getDeletionImpact(id1)).toEqual(impactFixture)
    expect(fImpact).toHaveBeenCalledWith(
      `/api/v1/cases/${id1}/deletion-impact`,
      expect.objectContaining({ method: 'GET', cache: 'no-store' }),
    )

    const fPage = mockFetch(Response.json({
      seq: 3,
      group: 'outbound_cases',
      items: impactFixture.peers.outbound_cases.items,
      next_cursor: null,
    }))
    const page = await listDeletionImpactPeers(id1, {
      group: 'outbound_cases',
      expectedSeq: 3,
      cursor: 'cur-2',
      limit: 20,
    })
    expect(page.seq).toBe(3)
    expect(page.group).toBe('outbound_cases')
    expect(fPage).toHaveBeenCalledWith(
      `/api/v1/cases/${id1}/deletion-impact?group=outbound_cases&expected_seq=3&cursor=cur-2&limit=20`,
      expect.objectContaining({ method: 'GET', cache: 'no-store' }),
    )
  })

  it('requires strict 204 on deleteCase, rejects 200 HTML fallback, and sends no suffix or confirmation token', async () => {
    const fDel = mockFetch(new Response(null, { status: 204 }))
    await expect(deleteCase(id1, 3)).resolves.toBeUndefined()
    expect(fDel).toHaveBeenCalledWith(
      `/api/v1/cases/${id1}?expected_seq=3`,
      expect.objectContaining({ method: 'DELETE', body: undefined, redirect: 'error', cache: 'no-store' }),
    )

    mockFetch(new Response('<html>proxy fallback</html>', { status: 200 }))
    await expect(deleteCase(id1, 3)).rejects.toMatchObject({ status: 200, code: 'invalid_response' })

    await expect(deleteCase(id1, 0)).rejects.toThrow(TypeError)
  })
})
