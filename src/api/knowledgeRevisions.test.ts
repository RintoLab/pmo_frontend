import { afterEach, describe, expect, it, vi } from 'vitest'
import { decideKnowledge, knowledgeRevisionPath, previewKnowledge, readFixedHabit,
  readKnowledgeApproval, readKnowledgeEffective, readKnowledgeExact, readManagementRecord, readPendingFacts, submitKnowledge } from './knowledgeRevisions'
import { readBusinessSearch } from './businessSearch'

const F = { source: 'fact', id: 'F' } as const
const B = { ...F, revisionId: 'B' }
const H = { source: 'habit', id: 'H' } as const
const signal = () => new AbortController().signal
const data = (payload: unknown, status = 200) => Response.json({ data: payload }, { status })
const error = (status: number, code: string, details = {}) => Response.json({ error: code, message: code, details }, { status })
const stub = (...replies: Response[]) => {
  const fetch = vi.fn<(url: string, opts: RequestInit) => Promise<Response>>()
  for (const reply of replies) fetch.mockResolvedValueOnce(reply)
  vi.stubGlobal('fetch', fetch)
  return fetch
}
afterEach(() => vi.unstubAllGlobals())
const exact = {
  type: 'fact', id: 'F', content_source: 'dedicated', revision_id: 'B', base_revision_id: 'A', classification: 'current_pending',
  content_document_id: '00000000-0000-4000-8000-000000000101', document_revision_id: '00000000-0000-4000-8000-000000000102',
}
const title = { position: 0, role: 'title', block_id: 'T', start_byte: 0, end_byte: 0, text: '' }
const body = { position: 1, role: 'body', block_id: 'L', start_byte: 0, end_byte: 7, text: '甲🙂' }
const management = { type: 'fact', id: 'F', content_source: 'dedicated', title: '', current_revision_id: null, pending_revision_id: null, can_resubmit: true }

it('reads effective without accepting a leaked pending value or falling through to management', async () => {
  const detail = { type: 'fact', id: 'F', revision_id: 'A', content_source: 'dedicated', title: '有效' }
  const wrap = (r: object) => Response.json({ tab: 'fact', detail: r, labels: [], changes: [] })
  const fetch = stub(wrap(detail), wrap({ ...detail, pending_revision_id: null }), error(404, 'not_found'))
  await expect(readKnowledgeEffective(F, signal())).resolves.toMatchObject({ detail: { revision: { revisionId: 'A' } } })
  await expect(readKnowledgeEffective(F, signal())).rejects.toMatchObject({ code: 'invalid_response' })
  await expect(readKnowledgeEffective(F, signal())).rejects.toMatchObject({ status: 404 })
  expect(fetch.mock.calls.map(([path]) => path.split('?')[1])).toEqual(Array(3).fill('tab=fact&id=F'))
})

it('distinguishes explicitly empty pointers from an omitted pointer and a live first draft', async () => {
  const { pending_revision_id: _missing, ...rest } = management
  const wrap = (r: object) => Response.json({ tab: 'fact', projection: 'management', detail: r })
  stub(wrap(management), wrap(rest), wrap({ ...management, pending_revision_id: 'first' }))
  await expect(readManagementRecord(F, signal())).resolves.toMatchObject({ current: null, pending: null, canResubmit: true })
  await expect(readManagementRecord(F, signal())).rejects.toMatchObject({ code: 'invalid_response' })
  await expect(readManagementRecord(F, signal())).rejects.toMatchObject({ code: 'invalid_response' })
})

it('assembles exact UTF-8 fragments; after a chain change uses the same B without reusing bytes', async () => {
  const full = (text: string) => data({ ...exact, blocks: [
    { position: 0, role: 'title', block_id: 'T', content: '' }, { position: 1, role: 'body', block_id: 'L', content: text },
  ] })
  const fetch = stub(error(422, 'content_result_too_large'), data({ ...exact, fragments: [title, body], next_cursor: 'opaque+/=' }),
    error(409, 'knowledge_read_changed'), full('重新读取 B'))
  await expect(readKnowledgeExact(B, signal())).resolves.toMatchObject({ content: { markdown: '重新读取 B' } })
  expect(fetch.mock.calls.map(([path]) => path.slice(path.indexOf('/facts')))).toEqual([
    '/facts/F/revisions/B', '/facts/F/revisions/B?page=content', '/facts/F/revisions/B?page=content&cursor=opaque%2B%2F%3D', '/facts/F/revisions/B',
  ])
  stub(error(422, 'content_result_too_large'), data({ ...exact, fragments: [title, body], next_cursor: 'p' }),
    data({ ...exact, fragments: [{ ...body, start_byte: 7, end_byte: 16, text: '甲🙂\r\n' }], next_cursor: null }))
  await expect(readKnowledgeExact(B, signal())).resolves.toMatchObject({
    content: { markdown: '甲🙂甲🙂\r\n' },
    contentRef: { documentId: exact.content_document_id, revisionId: exact.document_revision_id },
  })
  stub(error(422, 'content_result_too_large'), data({ ...exact, fragments: [title, body], next_cursor: 'p' }),
    data({ ...exact, document_revision_id: '00000000-0000-4000-8000-000000000999', fragments: [{ ...body, start_byte: 7, end_byte: 16, text: '甲🙂\r\n' }], next_cursor: null }))
  await expect(readKnowledgeExact(B, signal())).rejects.toMatchObject({ code: 'invalid_response' })
})

it('never consumes a cross-type/version fragment or restarts after read access is denied', async () => {
  const fetch = stub(error(422, 'content_result_too_large'), data({ ...exact, fragments: [title, body], next_cursor: 'p' }), error(403, 'forbidden'))
  await expect(readKnowledgeExact(B, signal())).rejects.toMatchObject({ status: 403 })
  expect(fetch).toHaveBeenCalledTimes(3)
  stub(data({ ...exact, revision_id: 'C', blocks: [] }))
  await expect(readKnowledgeExact(B, signal())).rejects.toMatchObject({ code: 'invalid_response' })
})

it('resolves fixed confirmed Habit H1 without borrowing a later current or pending version', async () => {
  const row = { revision_id: 'H1', content_seq: 1, classification: 'historical_confirmed', base_revision_id: null }
  const directory = (item: object) => data({ type: 'habit', id: 'H', revisions: [item], next_cursor: null })
  const fetch = stub(
    directory(row),
    data({
      type: 'habit', id: 'H', content_source: 'dedicated',
      content_document_id: '00000000-0000-4000-8000-000000000201',
      document_revision_id: '00000000-0000-4000-8000-000000000202',
      blocks: [
        { position: 0, role: 'title', block_id: 'HT', content: '习惯标题' },
        { position: 1, role: 'body', block_id: 'HB', content: '习惯正文' },
      ],
      ...row,
    }),
    directory({ ...row, revision_id: 'H2', content_seq: 2 }),
  )
  await expect(readFixedHabit('H', 1, signal())).resolves.toMatchObject({
    revision: { revisionId: 'H1', contentSeq: 1 },
    contentRef: { documentId: '00000000-0000-4000-8000-000000000201', revisionId: '00000000-0000-4000-8000-000000000202' },
    content: { title: '习惯标题', markdown: '习惯正文' },
  })
  await expect(readFixedHabit('H', 1, signal())).rejects.toMatchObject({ code: 'invalid_response' })
  expect(fetch.mock.calls.map(([path]) => path.slice(path.indexOf('/habits')))).toEqual([
    '/habits/H/revisions?content_seq=1', '/habits/H/revisions/H1', '/habits/H/revisions?content_seq=1',
  ])
})

const input = { title: '', markdown: '10 天\n', request_id: 'req-C', base_revision_id: 'A', expected_pending_revision_id: 'B' }
const sides = { current: { title: '', markdown: '7 天\n' }, pending: { title: '', markdown: '14 天\n[法定例外](/original)\n' } }
const mkDiff = (revision_id: string, before: string) => ({ revision_id, title_diff: [],
  markdown_diff: [{ op: 'remove', text: before }, { op: 'add', text: input.markdown }] })
const preview = { type: 'fact', id: 'F', base_revision_id: 'A', expected_pending_revision_id: 'B',
  canonical: { title: '', markdown: input.markdown }, from_current: mkDiff('A', sides.current.markdown), from_pending: mkDiff('B', sides.pending.markdown) }

describe('dual pointer proposal', () => {
  it('passes both asserted versions and requires both sides to reconstruct the same canonical Markdown', async () => {
    const fetch = stub(data(preview), data({ ...preview, from_pending: mkDiff('C', sides.pending.markdown) }),
      data({ ...preview, from_pending: mkDiff('B', 'different baseline') }))
    const result = await previewKnowledge(F, input, sides, undefined, signal())
    expect(result.pending?.markdown[0].text).toBe(sides.pending.markdown)
    expect(result.canonical.markdown).toBe(input.markdown)
    expect(JSON.parse(String(fetch.mock.calls[0][1].body))).toEqual(input)
    await expect(previewKnowledge(F, input, sides, undefined, signal())).rejects.toMatchObject({ code: 'invalid_response' })
    await expect(previewKnowledge(F, input, sides, undefined, signal())).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('carries explicit null; recognizes a cropped commit without expecting a pending pointer', async () => {
    const first = { ...input, base_revision_id: null, expected_pending_revision_id: null }
    const fetch = stub(Response.json({ result: 'committed' }), data({ result: 'replayed' }),
      data({ result: 'unchanged', id: 'F', revision_id: 'elsewhere' }))
    await expect(submitKnowledge(F, first)).resolves.toEqual({ result: 'committed' })
    await expect(submitKnowledge(F, first)).resolves.toEqual({ result: 'replayed' })
    await expect(submitKnowledge(F, input)).rejects.toMatchObject({ code: 'invalid_response' })
    expect(JSON.parse(String(fetch.mock.calls[0][1].body))).toEqual(first)
  })
})

it('requires approval capabilities separately and pins decisions even when the same target was already processed', async () => {
  const pinned = { ...H, revisionId: 'H1' }
  const fetch = stub(Response.json({ type: 'habit', id: 'H', revision_id: 'H1', base_revision_id: null, can_confirm: true, can_reject: false }),
    Response.json({ habit_id: 'H', revision_id: 'H1', status: 'already_processed' }),
    Response.json({ result: 'committed' }),
    Response.json({ fact_id: 'F', revision_id: 'B', status: 'confirmed', current_revision_id: null }))
  await expect(readKnowledgeApproval(pinned, signal())).resolves.toEqual({ base: null, canConfirm: true, canReject: false })
  await expect(decideKnowledge(pinned, 'confirm', null)).resolves.toBe('already_processed')
  await expect(decideKnowledge(B, 'reject', 'A')).resolves.toBe('committed')
  await expect(decideKnowledge(B, 'confirm', 'A')).rejects.toMatchObject({ code: 'invalid_response' })
  expect(JSON.parse(String(fetch.mock.calls[1][1].body))).toEqual({ expected_current_revision_id: null })
  expect(JSON.parse(String(fetch.mock.calls[2][1].body))).toEqual({ revision_id: 'B' })
  expect(knowledgeRevisionPath(B, 'root')).toBe('/facts?fact=F&revision=B&discussion=root')
})

it('decodes four owned hit variants without guessing a newer Knowledge version', async () => {
  const sources = ['draft_book_item', 'requirement_body', 'fact', 'habit'] as const
  const hit = (body: object) => ({ title: '期限', excerpt: '期限', ...body })
  stub(data({ applied_sources: sources, source_counts: Object.fromEntries(sources.map(s => [s, 1])), total: 4, next_cursor: null, items: [
    hit({ source: sources[0], draft_book_id: 'S', document_id: 'Item', revision_id: 'S1', version: 1 }),
    hit({ source: sources[1], id: 'R', body_revision_id: 'R1' }), hit({ source: sources[2], id: 'F', revision_id: 'A' }),
    hit({ source: sources[3], id: 'H', revision_id: 'H1', content_seq: 1 }),
  ] }))
  const result = await readBusinessSearch({ q: '期限', sources, limit: 4 }, null, signal())
  expect(result.items.map(x => x.revision.source)).toEqual(sources)
  expect(result.items[3].revision).toEqual({ source: 'habit', id: 'H', revisionId: 'H1', contentSeq: 1 })
})

describe('readKnowledgeExact with includeCases', () => {
  const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const caseRow = { id: uuid(1), revision_id: uuid(2), title: 'Case title', markdown: '甲🙂'.repeat(50_000) + '终', pending_delete: false }
  const withPointers = {
    ...exact,
    current_revision_id: 'A',
    pending_revision_id: 'B',
    archived_at: null,
    reviewable: true,
    blocks: [
      { position: 0, role: 'title', block_id: 'T', content: '期限' },
      { position: 1, role: 'body', block_id: 'L', content: '正文🙂'.repeat(60_000) + '终' },
    ],
  }

  it('requests include_cases=true, accepts unbounded content + cases, distinguishes omitted vs empty, and rejects legacy', async () => {
    const fetch = stub(
      data({ ...withPointers, cases: [caseRow] }),
      data({ ...withPointers, cases: [] }),
      data(withPointers),
      data({ ...withPointers, content_source: 'legacy', blocks: undefined, subject: 'Legacy', statement: 'Body', applies_to: null, evidence: null, cases: [caseRow] }),
    )
    const full = await readKnowledgeExact(B, signal(), { includeCases: true })
    expect(full.cases).toEqual([caseRow])
    expect(full.currentRevisionId).toBe('A')
    expect(full.pendingRevisionId).toBe('B')
    expect(full.reviewable).toBe(true)
    expect(full.content.markdown.endsWith('终')).toBe(true)
    expect((await readKnowledgeExact(B, signal(), { includeCases: true })).cases).toEqual([])
    expect((await readKnowledgeExact(B, signal(), { includeCases: true })).cases).toBeUndefined()
    await expect(readKnowledgeExact(B, signal(), { includeCases: true })).rejects.toMatchObject({ code: 'invalid_response' })
    expect(fetch.mock.calls.every(([url]) => url.endsWith('/facts/F/revisions/B?include_cases=true'))).toBe(true)
  })

  it('never falls back to ?page=content when includeCases is true and retries at most once on head-changed', async () => {
    const fetch = stub(
      error(422, 'knowledge_result_too_large'),
      data({ ...withPointers, blocks: undefined, fragments: [title, body], next_cursor: null }),
      error(409, 'knowledge_read_changed'),
      data({ ...withPointers, cases: [caseRow] }),
    )
    await expect(readKnowledgeExact(B, signal(), { includeCases: true })).rejects.toMatchObject({ status: 422, code: 'knowledge_result_too_large' })
    await expect(readKnowledgeExact(B, signal(), { includeCases: true })).rejects.toMatchObject({ code: 'invalid_response' })
    const recovered = await readKnowledgeExact(B, signal(), { includeCases: true })
    expect(recovered.cases).toEqual([caseRow])
    expect(fetch.mock.calls.every(([url]) => url.endsWith('/facts/F/revisions/B?include_cases=true'))).toBe(true)
  })

  it('rejects duplicate cases, leaked document_id, or inconsistent snapshot headers', async () => {
    stub(
      data({ ...withPointers, cases: [caseRow, caseRow] }),
      data({ ...withPointers, cases: [{ ...caseRow, document_id: uuid(9) }] }),
      data({ ...withPointers, reviewable: false }),
      data({ ...withPointers, archived_at: '2026-12-23T00:00:00Z', reviewable: true }),
      data({ ...withPointers, pending_revision_id: 'OTHER' }),
      data({ ...withPointers, current_revision_id: undefined }),
    )
    for (let i = 0; i < 6; i++) {
      await expect(readKnowledgeExact(B, signal(), { includeCases: true })).rejects.toMatchObject({ code: 'invalid_response' })
    }
  })
})

it('keeps label filters across pending fact pages and includes revisions of confirmed facts', async () => {
  const page = (id: string, current: string | null, next: string | null) => Response.json({
    tab: 'fact', projection: 'management', next_cursor: next,
    records: [{ ...management, id, title: id, current_revision_id: current, pending_revision_id: id + 'B', can_resubmit: false }],
  })
  const fetch = stub(page('F', null, 'next'), page('G', 'A', null))
  const filters = new URLSearchParams({ label_ids: 'one,two', label_match: 'all' })
  const rows = await readPendingFacts(filters, signal())
  expect([...rows]).toEqual([
    ['F', { title: 'F', revisionId: 'FB' }],
    ['G', { title: 'G', revisionId: 'GB' }],
  ])
  expect(fetch).toHaveBeenCalledTimes(2)
  for (const [index, [url]] of fetch.mock.calls.entries()) {
    const query = new URL(url, 'https://example.org').searchParams
    expect(query.get('cursor')).toBe(index ? 'next' : null)
    expect(query.get('label_ids')).toBe('one,two')
    expect(query.get('label_match')).toBe('all')
    expect(query.get('projection')).toBe('management')
  }
})
