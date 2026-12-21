import { expect, it } from 'vitest'
import type { CurrentRequirementBody } from '@/api/requirementBody'
import { bodyMergeFields, bodyPatch, bodyRebaseInput, startBodyDraft } from './requirementBodyDraft'

const body = (rid: string, title: string, description: string): CurrentRequirementBody => ({
  format: 'dedicated', revision: { source: 'requirement_body', requirementId: 'req', revisionId: rid },
  blocks: [], input: { title, description }, insertedAt: '', current: true, creatorId: null,
})

it('uses a frozen opaque base when only title changes and explicitly clears a description', () => {
  const draft = startBodyDraft(body('first', 'Title', 'Content'))
  expect(bodyPatch({ ...draft, input: { ...draft.input, title: ' New ' } })).toEqual({ base_body_revision_id: 'first', title: 'New' })
  expect(bodyPatch({ ...draft, input: { ...draft.input, description: '' } })).toEqual({ base_body_revision_id: 'first', description: '' })
  expect(bodyPatch(draft)).toBeNull()
})

it('keeps untouched title bytes and the exact two-field original pair for legacy writes', () => {
  const draft = startBodyDraft({ format: 'legacy', input: { title: ' Title ', description: '\r\n' } })
  expect(bodyPatch({ ...draft, input: { ...draft.input, description: '' } })).toEqual({
    expected_legacy_body: { title: ' Title ', description: '\r\n' }, description: '',
  })
})

it('preserves the user edit while accepting a concurrent change to the untouched field only', () => {
  const draft = startBodyDraft(body('r1', 'Base', 'Old'))
  const changed = { ...draft, input: { ...draft.input, title: 'Mine' } }
  const latest = body('r2', 'Base', 'Other content')
  expect(bodyPatch({ ...changed, stage: 'conflict', latest })).toBeNull()
  expect(bodyPatch({ ...changed, stage: 'unknown' })).toBeNull()
  expect(bodyMergeFields(changed, latest)).toEqual([])
  expect(bodyPatch({ stage: 'editing', base: latest, input: bodyRebaseInput(changed, latest) })).toEqual({ base_body_revision_id: 'r2', title: 'Mine' })
  expect(bodyMergeFields(changed, body('r3', 'Theirs', 'Other content'))).toEqual(['title'])
})
