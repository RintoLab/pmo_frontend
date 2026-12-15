import { it, expect } from 'vitest'
import type { Snapshot, Relation } from '@/api/caseContract'
import { draft, prepare, fieldIssues, source } from './editor'
import { changedCases } from './useHabitEvidence'

const id = (i: number) => '00000000-0000-7000-8000-' + String(i).padStart(12, '0')
const human = { id: id(1), kind: 'human', name: 'A' } as const
const agent = { id: id(2), kind: 'agent', name: 'B' } as const
const labels = [{ id: id(3), property_id: id(4), name: 'scope', value: 'review' }]
const actors = [human, agent]
const original: Snapshot = {
  subject: 'Sample',
  background: 'Old',
  conditions: 'Small',
  decision: 'CSV',
  selected_key: 'a',
  decided_at: '2026-12-15T10:00:00.123456Z',
  decision_kind: 'joint',
  deciders: actors,
  labels,
  attribution_basis: 'Explicit bilateral agreement',
  options: [{ key: 'a', summary: 'CSV', tradeoff: 'Plain' }],
  sources: [
    {
      key: 'd',
      kind: 'draft_book',
      purpose: 'conditions',
      summary: 'Draft',
      draft_book_id: id(5),
      document_id: id(6),
      version: 1,
      revision_id: id(7),
    },
    {
      key: 'i',
      kind: 'issue',
      purpose: 'decision',
      summary: 'Comment',
      workspace_id: id(8),
      issue_id: id(9),
      comment_id: id(10),
      comment_revision: Number.MAX_SAFE_INTEGER,
    },
    { key: 'p', kind: 'document', purpose: 'decision', summary: 'Published', document_id: id(11), revision_id: id(12) },
  ],
  reasons: [
    { key: 'r', kind: 'stated', source_key: 'i', text: 'Agreed', actor: human },
    { key: 'q', kind: 'inferred', text: 'Style', inferred_by: agent },
    { key: 'u', kind: 'unknown' },
  ],
}
it('projects only writable fields, keeping keys, source versions and microseconds', () => {
  const value = draft(original)
  value.background = 'New'
  value.sources.reverse()
  const { snapshot, errors } = prepare(value, actors, labels, 'Edited background')
  expect(errors).toEqual({})
  expect(snapshot?.sources[0]).toEqual(original.sources[2])
  expect(snapshot?.sources[1]).toEqual(original.sources[1])
  expect(snapshot?.sources[2]).not.toHaveProperty('revision_id')
  expect(snapshot?.decided_at).toBe(original.decided_at)
  expect(snapshot?.label_ids).toEqual([id(3)])
  expect(snapshot?.decider_ids).toEqual([human.id, agent.id])
  expect(snapshot?.reasons).toEqual([
    { key: 'r', kind: 'stated', source_key: 'i', text: 'Agreed', actor_id: human.id },
    { key: 'q', kind: 'inferred', text: 'Style' },
    { key: 'u', kind: 'unknown' },
  ])
})
it('blocks stale associations, invalid scope, incomplete decisions and UTF-8 overflow', () => {
  const value = draft(original)
  value.subject = '文'.repeat(86)
  value.selected_key = 'missing'
  value.sources.splice(1, 1)
  const { errors, snapshot } = prepare(value, [human], [], ' ')
  expect(snapshot).toBeNull()
  expect(errors).toMatchObject({
    subject: 'too_long',
    decider_ids: 'invalid',
    label_ids: 'invalid',
    selected_key: 'required',
    'reasons.0.source_key': 'invalid',
    change_note: 'required',
  })
})
it('does not round or reinterpret version input', () => {
  for (const version of ['1.2', '1e3', '0', '9007199254740992', '9007199254740993', '1.00000000000000001']) {
    const value = draft(original)
    value.sources[1].comment_revision = version
    expect(prepare(value, actors, labels).errors['sources.1.comment_revision']).toBe('invalid')
  }
  expect(fieldIssues({ 'snapshot.sources.1.version': ['required'] })).toEqual({ 'sources.1.version': 'required' })
})
it('resets private context and accepts an unknown motive without a pointer', () => {
  const value = draft()
  expect(value.decision_kind).toBe('')
  expect(value.decider_ids).toEqual([])
  const independent = draft(original)
  independent.sources = [{ ...source(), summary: 'Discussion' }]
  independent.reasons = independent.reasons.slice(-1)
  expect(prepare(independent, actors, labels).snapshot?.sources).toEqual([
    { key: independent.sources[0].key, kind: 'discussion', purpose: 'decision', summary: 'Discussion' },
  ])
})
const row: Relation = {
  case_id: id(1),
  case_revision_id: id(2),
  case_current_revision_id: id(3),
  case_version: 1,
  case_subject: 'X',
  conditions: 'Small',
  selected_key: 'x',
  selected_summary: 'X',
  decision: 'X',
  habit_id: id(4),
  habit_revision_id: id(5),
  habit_subject: null,
  base_revision_id: null,
  classification: 'current_confirmed',
  content_seq: 3,
  archived_at: null,
  impact_note: 'changed',
  effect: null,
  change_kind: 'preference',
}
it('compares the explanation and pinned revision, not live metadata or order', () => {
  const another = { ...row, case_id: id(10), case_revision_id: id(11) }
  expect(
    changedCases(
      [row, another],
      [another, { ...row, case_current_revision_id: id(12), habit_subject: 'New', content_seq: 4 }]
    ).size
  ).toBe(0)
  for (const patch of [
    { impact_note: 'new' },
    { case_revision_id: id(6) },
    { change_kind: 'both' },
    { effect: 'exception' },
  ] as const)
    expect([...changedCases([row], [{ ...row, ...patch }])]).toEqual([row.case_id])
  expect(changedCases([row], [another])).toEqual(new Set([row.case_id, another.case_id]))
})
