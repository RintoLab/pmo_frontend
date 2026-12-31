import { afterEach, expect, it, vi } from 'vitest'
import { deleteCase, getCase, getCaseEdit, getCaseRevision, listCases, listCasePage, markCase, registerCase, setCaseLink, updateCase } from './cases'
import { acceptsDeleteSuffix, loadCompleteImpact, validCaseBody, validCaseTitle } from '@/pages/cases/caseCommands'
import { safeCaseReturn } from '@/pages/cases/casePresentation'
import { scopedBlockOperations } from '@/lib/documentReview'

const uuid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
const id = uuid(17)
const rev = uuid(9)
const docId = uuid(50)
const summary = { id, revision_id: rev, title: 'Decision', pending_delete: false }
const physical = { content_document_id: docId, document_revision_id: rev }
const caseDetail = { ...summary, ...physical, markdown: '**Text**', labels: [], creator_id: null, inserted_at: '2026-12-21T10:00:00Z' }
const json = (body: unknown, status = 200) => Response.json(body, { status })
function fake(...responses: (() => Response)[]) {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => responses.shift()!())
  vi.stubGlobal('fetch', fetch)
  return fetch
}
afterEach(() => vi.unstubAllGlobals())

it('keeps missing projections and authorized empty projections distinct and reads arbitrarily large Unicode text', async () => {
  const markdown = '决定🙂'.repeat(260_000) + '\n最后一段'
  const fetch = fake(() => json({ ...caseDetail, facts: [], markdown }))
  const actual = await getCase(id)
  expect(actual.markdown).toBe(markdown)
  expect(actual.contentRef).toEqual({ documentId: docId, revisionId: rev })
  expect(actual).toHaveProperty('facts', [])
  expect(actual).not.toHaveProperty('habits')
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch.mock.calls[0][0]).toMatch(`/cases/${id}`)
  expect(fetch.mock.calls[0][1]?.cache).toBe('no-store')
})

it('discards malformed combined reads and never falls back to editing input', async () => {
  const fetch = fake(() => json({ ...caseDetail, facts: [{ id: uuid(3), statement: 'partial' }] }),
    () => new Response('{"id":', { headers: { 'content-type': 'application/json' } }),
    () => json({ ...caseDetail, id: uuid(22) }))
  for (let i = 0; i < 3; i++) await expect(getCase(id)).rejects.toMatchObject({ code: 'invalid_response' })
  expect(fetch.mock.calls.every(([url]) => !url.includes('scope='))).toBe(true)
})

it('list/search filters intersect, use separate paths, and do not return extra fields', async () => {
  const fetch = fake(() => json({ items: [summary], next_cursor: 'next' }), () => json({ items: [], next_cursor: null }))
  expect(await listCases({ q: '  ', pending: false, ids: [id, id], match: 'all' })).toEqual({ items: [summary], next_cursor: 'next' })
  expect(fetch.mock.calls[0][0]).toContain('/cases?')
  expect(Object.fromEntries(new URL(fetch.mock.calls[0][0], 'https://fixture.invalid').searchParams)).toEqual({ label_ids: id, label_match: 'all', pending_delete: 'false' })
  await listCases({ q: ' word_% ', cursor: 'opaque+=' })
  const search = new URL(fetch.mock.calls[1][0], 'https://fixture.invalid')
  expect(search.pathname.endsWith('/cases/search')).toBe(true)
  expect(Object.fromEntries(search.searchParams)).toEqual({ q: 'word_%', cursor: 'opaque+=' })
  fake(() => json({ items: [{ ...summary, ...physical }], next_cursor: null }))
  await expect(listCases({})).rejects.toMatchObject({ code: 'invalid_response' })
})

it('uses the current business editor, preserves duplicate block identities, and does not read a historical version to write', async () => {
  const blocks = [1, 2].map(i => ({ block_id: uuid(i), content: 'same\n' }))
  const fetch = fake(() => json({ ...summary, ...physical, blocks }), () => json({ id, changed: true, revision_id: uuid(20) }),
    () => json({ error: 'not_found' }, 404))
  const input = await getCaseEdit(id)
  expect(input.contentRef).toEqual({ documentId: docId, revisionId: rev })
  const ops = scopedBlockOperations(input.blocks, [blocks[0], { ...blocks[1], content: '更正🙂\n' }])
  expect(ops).toEqual([{ op: 'update', block_id: uuid(2), content: '更正🙂\n' }])
  await updateCase(id, { base_revision_id: input.revision_id, block_ops: ops })
  expect(fetch.mock.calls[0][0]).toContain('?scope=content')
  expect(JSON.parse(fetch.mock.calls[1][1]?.body as string)).toEqual({ base_revision_id: rev, block_ops: ops })
  await expect(getCaseRevision(id, uuid(1))).rejects.toMatchObject({ status: 404 })
})

it('checks independent title/body constraints without trimming the saved value or capping response size', async () => {
  expect(validCaseTitle('甲'.repeat(80))).toBe(true)
  expect(validCaseTitle('甲'.repeat(81))).toBe(false)
  expect(validCaseTitle('\nX')).toBe(false)
  expect(validCaseTitle(' \t ')).toBe(false)
  expect(validCaseBody('\n \t ')).toBe(false)
  expect(validCaseBody('😀\0')).toBe(false)
  expect(validCaseBody('\uD800')).toBe(false)
  expect(validCaseBody('😀')).toBe(true)
  const body = { request_id: uuid(8), title: ' 标题 ', markdown: '  文😀\n' }
  const fetch = fake(() => json({ id, revision_id: rev, replayed: false }, 201))
  await registerCase(body)
  expect(JSON.parse(fetch.mock.calls[0][1]?.body as string)).toEqual(body)
})

it('distinguishes label receipts, idempotent mark receipts and strict 204 deletion', async () => {
  const fetch = fake(() => json({ id, changed: false }), () => json({ id, changed: false, replayed: true }),
    () => new Response('<html>proxy</html>', { status: 200 }), () => new Response(null, { status: 204 }))
  await expect(setCaseLink(id, 'labels', uuid(1), false)).resolves.toEqual({ id, changed: false })
  await expect(markCase(id, false, uuid(4))).resolves.toMatchObject({ replayed: true })
  expect(fetch.mock.calls[1]).toMatchObject([expect.stringContaining('/pending-delete'), { method: 'DELETE', headers: { 'Idempotency-Key': uuid(4) } }])
  await expect(deleteCase(id, 'opaque&suffix=not-an-input')).rejects.toMatchObject({ code: 'invalid_response' })
  await expect(deleteCase(id, 'opaque')).resolves.toBeUndefined()
  expect(fetch.mock.calls[3][0]).toContain('?expected_impact=opaque')
  expect(fetch.mock.calls[3][1]?.body).toBeUndefined()
})

it('checks impact group, case, revision token, cursor progress, distinct members, and exact count', async () => {
  const row = { id: uuid(1), subject: 'Title', status: 'pending' }
  const nil = { items: [], next_cursor: null }
  const first = { ...summary, revision_count: 2, impact_version: 'v1',
    counts: { facts: 2, habits: 0, labels: 0, annotations: 3, annotation_replies: 4, attachment_references: 1 },
    groups: { facts: { items: [row], next_cursor: 'more' }, habits: nil, labels: nil } }
  const next = { id, group: 'facts', impact_version: 'v1', items: [{ ...row, id: uuid(2) }], next_cursor: null }
  const signal = new AbortController().signal
  const fetch = fake(() => json(first), () => json(next))
  const impact = await loadCompleteImpact(id, signal)
  expect(impact.groups.facts.items.map(r => r.id)).toEqual([uuid(1), uuid(2)])
  expect(impact.counts).toMatchObject({ annotations: 3, annotation_replies: 4, attachment_references: 1 })
  expect(fetch.mock.calls[1][0]).toContain('group=facts&cursor=more&expected_impact=v1')
  for (const invalid of [{ group: 'habits' }, { impact_version: 'v2' }, { id: uuid(13) }, { items: [row] }, { items: [] }, { next_cursor: 'more' }]) {
    fake(() => json(first), () => json({ ...next, ...invalid }))
    await expect(loadCompleteImpact(id, signal)).rejects.toMatchObject({ code: 'invalid_response' })
  }
  expect(acceptsDeleteSuffix(summary, ' 00000017 ')).toBe(true)
  expect(acceptsDeleteSuffix(summary, '00000000')).toBe(false)
  expect(acceptsDeleteSuffix(summary, '17')).toBe(false)
  expect(acceptsDeleteSuffix({ ...summary, pending_delete: true }, '')).toBe(true)
})

it('decodes dedicated reverse-lookup rows and rejects legacy shapes or physical field leaks', async () => {
  const dedicatedFact = {
    id: uuid(30), type: 'fact', revision_id: uuid(31), status: 'confirmed',
    content_source: 'dedicated', title: '', markdown: 'Dedicated **body**🙂',
  }
  const legacyFact = {
    id: uuid(32), type: 'fact', revision_id: uuid(33), status: 'pending',
    content_source: 'legacy', subject: null, applies_to: null, statement: 'Legacy body', evidence: 'Ev',
  }
  const dedicatedHabit = {
    id: uuid(34), type: 'habit', revision_id: uuid(35), status: 'confirmed', content_seq: 2,
    content_source: 'dedicated', title: 'Habit title', markdown: 'Habit body',
  }
  const fetch = fake(
    () => json({ ...caseDetail, facts: [dedicatedFact], habits: [dedicatedHabit] }),
    () => json({ ...caseDetail, facts: [legacyFact] }),
    () => json({ ...caseDetail, facts: [{ ...dedicatedFact, document_id: uuid(99) }] }),
    () => json({ ...caseDetail, facts: [{ ...dedicatedFact, content_document_id: uuid(99) }] }),
    () => json({ ...caseDetail, facts: [{ ...dedicatedFact, document_revision_id: uuid(99) }] }),
    () => json({ ...caseDetail, facts: [{ ...dedicatedFact, statement: 'mixed' }] }),
    () => json({ ...caseDetail, facts: [dedicatedFact, dedicatedFact] }),
    () => json({ ...caseDetail, facts: [{ ...dedicatedFact, content_source: 'unknown' }] }),
    () => json({ ...caseDetail, habits: [{ ...dedicatedHabit, content_seq: 0 }] }),
    () => json({ ...caseDetail, document_id: uuid(99) }),
  )
  const actual = await getCase(id)
  expect(actual.facts).toEqual([dedicatedFact])
  expect(actual.habits).toEqual([dedicatedHabit])
  for (let i = 0; i < 9; i++) await expect(getCase(id)).rejects.toMatchObject({ code: 'invalid_response' })
  expect(fetch).toHaveBeenCalledTimes(10)
})

it('validates safe in-app return paths for case navigation', () => {
  expect(safeCaseReturn({ caseReturn: `/facts?fact=${id}&revision=${rev}` }, '/cases')).toContain('/facts?')
  expect(safeCaseReturn({ caseReturn: '//external.invalid' }, '/cases')).toBe('/cases')
  expect(safeCaseReturn({ caseReturn: '/cases/../docs' }, '/cases')).toBe('/cases')
})

it('requests only the sorted case page and keeps the API order', async () => {
  const edited = { ...summary, id: uuid(42), updated_at: '2027-01-01T08:00:00Z' }
  const fetch = fake(() => json({ items: [edited, { ...edited, id }], total: 22 }))
  const result = await listCasePage({ q: 'test' }, new URLSearchParams('page=2&limit=10'), new AbortController().signal)
  expect(result.records.map(row => row.id)).toEqual([edited.id, id])
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch.mock.calls[0][0]).toContain('/cases/search?q=test&sort=revision_desc&limit=10&offset=10')
})
