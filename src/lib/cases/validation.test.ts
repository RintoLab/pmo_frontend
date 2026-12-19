import { describe, expect, it } from 'vitest'
import type { CaseEditablePayload } from '@/api/cases'
import {
  CASE_PAYLOAD_MAX_BYTES,
  canonicalEditablePayload,
  diffCasePatch,
  measureEditablePayloadBytes,
  removeSourceAt,
  reorderSources,
  utf8ByteLength,
  validateCaseCorrection,
  validateCasePayload,
  validateCorrectionNote,
  validateSearchQuery,
} from './validation'

const actorHuman = '01a28e00-0000-7000-8000-000000000010'
const actorAgent = '01a28e00-0000-7000-8000-000000000011'
const revId = '01a28e00-0000-7000-8000-000000000012'

function basePayload(): CaseEditablePayload {
  return {
    title: 'Keep v1 API during migration',
    conditions: 'Old clients still rely on v1 responses',
    options: ['Drop v1 immediately', 'Keep v1 for one release'],
    decision: 'Keep v1 for one release',
    rationale: 'Prevents breaking active integrations',
    decided_by: {
      mode: 'human',
      people: [{ kind: 'human', label: 'Kenton', actor_id: null }],
      basis: { source_index: 1, note: 'Approved in thread' },
    },
    sources: [{ kind: 'chat', locator: 'chat:room-1#msg-1', version: 'msg-1' }],
  }
}

describe('Case UTF-8 validation and 12,288 B budget', () => {
  it('enforces 240 B UTF-8 title limit (80 CJK chars pass, 81 CJK chars fail)', () => {
    const ok = validateCasePayload({ ...basePayload(), title: '汉'.repeat(80) })
    expect(ok.ok).toBe(true)
    expect(utf8ByteLength('汉'.repeat(80))).toBe(240)

    const tooLong = validateCasePayload({ ...basePayload(), title: '汉'.repeat(81) })
    expect(tooLong.ok).toBe(false)
    expect(tooLong.errors.title).toContain('too_long')
  })

  it('matches exact 7-key canonical JSON with explicit actor_id: null at 12,288 B boundary', () => {
    const template = basePayload()
    const baseBytes = measureEditablePayloadBytes({ ...template, rationale: 'a' })
    expect(JSON.stringify(canonicalEditablePayload(template))).toContain('"actor_id":null')

    const exactDelta = CASE_PAYLOAD_MAX_BYTES - baseBytes
    const exactPayload = { ...template, rationale: 'a'.repeat(1 + exactDelta) }
    expect(measureEditablePayloadBytes(exactPayload)).toBe(CASE_PAYLOAD_MAX_BYTES)
    expect(validateCasePayload(exactPayload).ok).toBe(true)

    const overByOne = { ...template, rationale: 'a'.repeat(2 + exactDelta) }
    expect(measureEditablePayloadBytes(overByOne)).toBe(CASE_PAYLOAD_MAX_BYTES + 1)
    const overResult = validateCasePayload(overByOne)
    expect(overResult.ok).toBe(false)
    expect(overResult.errors.base).toContain('case_payload_too_large')
    // Never truncates the user's rationale
    expect(overResult.canonical.rationale.length).toBe(2 + exactDelta)
  })

  it('enforces 300 B UTF-8 correction note limit (100 CJK pass, 101 CJK fail)', () => {
    expect(validateCorrectionNote('汉'.repeat(100))).toBeNull()
    expect(validateCorrectionNote('汉'.repeat(101))).toBe('too_long')
    expect(validateCorrectionNote('   ')).toBe('required')
    expect(validateSearchQuery('汉'.repeat(85))).toBeNull()
    expect(validateSearchQuery('汉'.repeat(86))).toBe('too_long')
  })

  it('rejects invalid decided_by mode/people combinations and basis.source_index out of range', () => {
    const humanWithAgent = validateCasePayload({
      ...basePayload(),
      decided_by: {
        mode: 'human',
        people: [
          { kind: 'human', label: 'Kenton', actor_id: actorHuman },
          { kind: 'agent', label: 'YuanYao', actor_id: actorAgent },
        ],
        basis: { source_index: 1, note: 'Mixed' },
      },
    })
    expect(humanWithAgent.ok).toBe(false)
    expect(humanWithAgent.errors['decided_by.people']).toContain('human_mode_mismatch')

    const jointHumanOnly = validateCasePayload({
      ...basePayload(),
      decided_by: {
        mode: 'joint',
        people: [{ kind: 'human', label: 'Kenton', actor_id: actorHuman }],
        basis: { source_index: 1, note: 'Missing agent' },
      },
    })
    expect(jointHumanOnly.ok).toBe(false)
    expect(jointHumanOnly.errors['decided_by.people']).toContain('joint_mode_requires_both')

    const jointOk = validateCasePayload({
      ...basePayload(),
      decided_by: {
        mode: 'joint',
        people: [
          { kind: 'human', label: 'Kenton', actor_id: actorHuman },
          { kind: 'agent', label: 'YuanYao', actor_id: actorAgent },
        ],
        basis: { source_index: 1, note: 'Both agreed on API split' },
      },
    })
    expect(jointOk.ok).toBe(true)

    const badBasis = validateCasePayload({
      ...basePayload(),
      decided_by: {
        ...basePayload().decided_by,
        basis: { source_index: 2, note: 'Out of range' },
      },
    })
    expect(badBasis.ok).toBe(false)
    expect(badBasis.errors['decided_by.basis.source_index']).toContain('out_of_range')
  })

  it('rejects mutable source version placeholders and validates per-kind versions', () => {
    for (const bad of ['latest', 'MAIN', 'master', '最新', '最新版', 'https://example.com/doc']) {
      const res = validateCasePayload({
        ...basePayload(),
        sources: [{ kind: 'chat', locator: 'chat:1', version: bad }],
      })
      expect(res.ok).toBe(false)
      expect(res.errors['sources.0.version']?.length).toBeGreaterThan(0)
    }

    expect(validateCasePayload({
      ...basePayload(),
      sources: [{ kind: 'document', locator: 'doc-1', version: revId }],
    }).ok).toBe(true)
    expect(validateCasePayload({
      ...basePayload(),
      sources: [{ kind: 'document', locator: 'doc-1', version: 'not-a-uuid' }],
    }).ok).toBe(false)
    expect(validateCasePayload({
      ...basePayload(),
      sources: [{ kind: 'draft', locator: 'book/doc', version: '2' }],
    }).ok).toBe(true)
    expect(validateCasePayload({
      ...basePayload(),
      sources: [{ kind: 'code', locator: 'pmo_frontend', version: 'bea276d1f61d3b42549917eddcb1dfe340dc7cba' }],
    }).ok).toBe(true)
    expect(validateCasePayload({
      ...basePayload(),
      sources: [{ kind: 'code', locator: 'pmo_frontend', version: 'bea276d' }],
    }).ok).toBe(false)
  })

  it('keeps basis.source_index accurate when deleting or reordering sources', () => {
    const sources = [
      { kind: 'chat' as const, locator: 'a', version: '1' },
      { kind: 'chat' as const, locator: 'b', version: '2' },
      { kind: 'chat' as const, locator: 'c', version: '3' },
    ]
    // Deleting the referenced source clears index to 0 (forces re-selection)
    const deletedRef = removeSourceAt(sources, { source_index: 2, note: 'from b' }, 1)
    expect(deletedRef.sources.map((s) => s.locator)).toEqual(['a', 'c'])
    expect(deletedRef.basis.source_index).toBe(0)

    // Deleting an earlier source shifts index down
    const deletedBefore = removeSourceAt(sources, { source_index: 3, note: 'from c' }, 0)
    expect(deletedBefore.basis.source_index).toBe(2)

    // Reordering keeps pointing at the same source
    const reordered = reorderSources(sources, { source_index: 2, note: 'from b' }, 1, 2)
    expect(reordered.sources.map((s) => s.locator)).toEqual(['a', 'c', 'b'])
    expect(reordered.basis.source_index).toBe(3)
  })

  it('builds minimal correction patches and rejects empty corrections', () => {
    const initial = basePayload()
    const noChange = validateCaseCorrection(initial, { ...initial, title: `  ${initial.title}  ` }, 'No-op')
    expect(noChange.ok).toBe(false)
    expect(noChange.errors.fields).toContain('no_changes')

    const updated = { ...initial, options: ['Option A', 'Option B', 'Option C'] }
    expect(diffCasePatch(initial, updated)).toEqual({ options: ['Option A', 'Option B', 'Option C'] })
    const valid = validateCaseCorrection(initial, updated, 'Add missing third option')
    expect(valid.ok).toBe(true)
    expect(valid.patch).toEqual({ options: ['Option A', 'Option B', 'Option C'] })
  })
})
