import { describe, expect, it } from 'vitest'
import type { RequirementStatusEntry, RequirementStatusLog } from '@/types/requirementLifecycle'
import { parseReportedMinutes, requirementTimeline } from './requirementTimeline'

const initial: RequirementStatusEntry = { id: '1', requirement_id: 'r', actor_id: null, sequence: 1,
  from_status: null, to_status: 'backlog', occurred_at: '2026-12-11T09:00:00Z', command_id: null,
  source: 'internal', reported_minutes: null, leaf_at_transition: true }
const design: RequirementStatusEntry = { ...initial, id: '2', sequence: 2, from_status: 'backlog', to_status: 'in_design' }
const closing: RequirementStatusEntry = { ...initial, id: '3', sequence: 3, from_status: 'in_design', to_status: 'in_progress', occurred_at: '2026-12-11T10:00:00Z' }
const log: RequirementStatusLog = { requirement_id: 'r', status: 'in_progress', status_sequence: 3, as_of: '2026-12-11T10:10:00Z', effective_minutes: 35, entries: [] }

describe('seven-state display timeline', () => {
  it.each([null, 0, 25])('keeps elapsed and explicit %s separate on the closing row', reported_minutes => {
    const timeline = requirementTimeline({ ...log, entries: [{ ...closing, reported_minutes }, initial, design] })
    expect(timeline?.rows[2]).toMatchObject({ elapsed: 60, entry: { reported_minutes } })
    expect(timeline?.provisional).toBe(10)
  })

  it('does not show false zero for a missing row, wrong version or a bad clock', () => {
    expect(requirementTimeline({ ...log, entries: [initial, closing] })).toBeNull()
    expect(requirementTimeline({ ...log, entries: [initial, design, closing], status: 'done' })).toBeNull()
    expect(requirementTimeline({ ...log, entries: [initial, design, closing], as_of: initial.occurred_at })).toBeNull()
  })
})

it('distinguishes omission and zero and rejects out-of-range or fractional input', () => {
  expect(parseReportedMinutes(' ')).toEqual({ valid: true })
  expect(parseReportedMinutes('0')).toEqual({ valid: true, minutes: 0 })
  expect(parseReportedMinutes('2147483647')).toEqual({ valid: true, minutes: 2147483647 })
  for (const value of ['2147483648', '0.5', '-1', '1e2', 'NaN']) expect(parseReportedMinutes(value)).toEqual({ valid: false })
})
