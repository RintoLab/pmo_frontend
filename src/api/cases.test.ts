import { afterEach, expect, it, vi } from 'vitest'
import { caseHabits, habitCases, listCases, readCase, saveCase, type CaseCommand } from './cases'
import { relation, snapshot } from './caseContract'

const id = (n: number) => '00000000-0000-7000-8000-' + String(n).padStart(12, '0')
const [c, rid, h, hr, a] = [1, 2, 3, 4, 5].map(id)
const filter = { label_ids: [a], label_match: 'all' as const, q: '', workspace_id: '', issue_id: '' }
const ref = {
  case_id: c,
  case_revision_id: rid,
  case_version: 1,
  case_current_revision_id: rid,
  case_subject: 'S',
  conditions: 'when',
  selected_key: 'a',
  selected_summary: 'A',
  decision: 'use A',
  habit_subject: null,
  habit_id: h,
  habit_revision_id: hr,
  content_seq: 2,
  base_revision_id: null,
  classification: 'current_pending',
  archived_at: null,
  impact_note: 'add exception',
  change_kind: 'condition',
  effect: null,
}
function mock(...replies: unknown[]) {
  const fn = vi.fn(async (_url: string, _init: RequestInit) => {
    const reply = replies.shift()
    return reply instanceof Response ? reply : Response.json(reply)
  })
  vi.stubGlobal('fetch', fn)
  return fn
}
afterEach(() => vi.unstubAllGlobals())

it('requires a scope and complete Issue pair; never sends a broadened query', async () => {
  const fn = mock({ items: [], next_cursor: null })
  for (const bad of [{ label_ids: [] }, { label_ids: [a, 'bad'] }, { workspace_id: h }, { q: '文'.repeat(43) }]) {
    await expect(listCases({ ...filter, ...bad }, null)).rejects.toThrow()
  }
  await listCases({ ...filter, q: '% _' }, null)
  expect(fn).toHaveBeenCalledExactlyOnceWith(
    '/api/v1/cases?label_ids=' + a + '&label_match=all&q=%25+_',
    expect.objectContaining({ cache: 'no-store' })
  )
})

it('reads every exact forward page and rejects cycles, duplicate cases and wrong owners', async () => {
  const first = { habit_id: h, habit_revision_id: hr, base_revision_id: null, items: [ref], next_cursor: 'more' }
  const last = { ...first, items: [{ ...ref, case_id: a }], next_cursor: null }
  const fn = mock(first, last)
  expect(await habitCases(h, hr, null)).toHaveLength(2)
  expect(fn.mock.calls[1][0]).toBe('/api/v1/habits/' + h + '/revisions/' + hr + '/cases?cursor=more')
  for (const bad of [
    { ...last, next_cursor: 'more' },
    { ...last, items: [ref] },
    { ...last, habit_revision_id: a },
    { ...last, base_revision_id: c },
  ]) {
    mock(first, bad)
    await expect(habitCases(h, hr, null)).rejects.toThrow()
  }
  mock({
    case_id: c,
    case_revision_id: rid,
    all_versions: false,
    items: [{ ...ref, case_revision_id: a }],
    next_cursor: null,
  })
  await expect(caseHabits(c, rid, null)).rejects.toThrow()
})

it('accepts a null inline heading, never a missing or truncated field', () => {
  expect(relation(ref).habit_subject).toBeNull()
  expect(relation({ ...ref, habit_subject: 'é'.repeat(256) }).habit_subject).toHaveLength(256)
  for (const habit_subject of [undefined, 'é'.repeat(256) + 'x'])
    expect(() => relation({ ...ref, habit_subject })).toThrow()
})

it('does not expose arbitrary backend messages or field values', async () => {
  const details = { 'snapshot.sources.1.version': ['invalid'], secret: ['unavailable'], snapshot: ['secret'] }
  mock(Response.json({ error: 'validation_error', message: 'secret', details }, { status: 422 }))
  const error = await readCase(c).catch((e) => e)
  expect(error.fieldErrors).toEqual({ 'snapshot.sources.1.version': ['invalid'] })
  expect(JSON.stringify(error)).not.toContain('secret')
})

const input: CaseCommand = {
  request_id: 'k',
  revision: null,
  snapshot: {
    label_ids: [a],
    subject: 'x',
    background: 'b',
    conditions: 'c',
    decision: 'd',
    decided_at: null,
    decision_kind: 'human',
    attribution_basis: 'yes',
    decider_ids: [a],
    options: [{ key: 'a', summary: 'x', tradeoff: 'y' }],
    selected_key: 'a',
    sources: [{ key: 's', kind: 'discussion', summary: 'discussion', purpose: 'decision' }],
    reasons: [{ key: 'r', kind: 'unknown' }],
  },
}

it('distinguishes a replayed receipt from an invalid write response', async () => {
  const target = { case_id: c, revision_id: rid, version: 2 }
  const fn = mock(
    { ...target, status: 'created' },
    { ...target, status: 'unchanged' },
    { ...target, case_id: h, status: 'unchanged' }
  )
  await expect(saveCase(input)).rejects.toThrow()
  const revision = { target, note: 'fix' }
  expect((await saveCase({ ...input, revision })).unchanged).toBe(true)
  expect(JSON.parse(String(fn.mock.calls[1][1].body))).toEqual({
    request_id: 'k',
    expected_revision_id: rid,
    change_note: 'fix',
    participation_confirmed: true,
    sharing_confirmed: true,
    snapshot: input.snapshot,
  })
  await expect(saveCase({ ...input, revision })).rejects.toThrow()
})

it.each(['description_revision', 'comment_revision'])('requires safe numeric %s', (field) => {
  const issue = {
    key: 's',
    kind: 'issue',
    purpose: 'decision',
    summary: 'shared',
    workspace_id: h,
    issue_id: c,
    ...(field === 'comment_revision' && { comment_id: rid }),
  }
  const read = (value: unknown) =>
    snapshot({
      ...input.snapshot,
      labels: [{ id: a, property_id: h, name: 'x', value: 'y' }],
      deciders: [{ id: a, kind: 'human', name: 'H' }],
      sources: [{ ...issue, [field]: value }],
    })
  expect(read(Number.MAX_SAFE_INTEGER).sources[0]).toMatchObject({ [field]: Number.MAX_SAFE_INTEGER })
  for (const raw of ['9007199254740992', '9007199254740993', '0', '1.5', '"1"'])
    expect(() => read(JSON.parse(raw))).toThrow()
})
