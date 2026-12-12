import { afterEach, expect, it, vi } from 'vitest'
import type { RequirementStatusEntry } from '@/types/requirementLifecycle'
import { matchesReceipt, replacePending, type PendingTransition } from './pendingRequirementTransition'

const sending: PendingTransition = {
  kind: 'sending', from: 'in_design',
  command: { command_id: '00000000-0000-4000-8000-000000000002', expected_sequence: 2, to_status: 'todo', minutes: 0 },
}
const row: RequirementStatusEntry = {
  id: 'entry', requirement_id: 'a', command_id: sending.command.command_id, actor_id: null, sequence: 3,
  from_status: 'in_design', to_status: 'todo', reported_minutes: 0, occurred_at: '2026-12-11T10:00:00Z',
  source: 'rest', leaf_at_transition: true,
}

afterEach(() => vi.unstubAllGlobals())

it('locks only the submitted requirement, even without storage; stale callbacks cannot clear a retry', () => {
  const unavailable = () => { throw new Error('Storage disabled') }
  vi.stubGlobal('sessionStorage', { getItem: unavailable, setItem: unavailable, removeItem: unavailable })
  expect(replacePending('a', null, sending)).toBe(true)
  expect(replacePending('a', null, sending)).toBe(false)
  const other = { ...sending, command: { ...sending.command, command_id: crypto.randomUUID() } }
  expect(replacePending('b', null, other)).toBe(true)
  const unknown: PendingTransition = { ...sending, kind: 'unknown' }
  expect(replacePending('a', sending, unknown)).toBe(true)
  const retry = { ...sending }
  expect(replacePending('a', unknown, retry)).toBe(true)
  expect(replacePending('a', sending, null)).toBe(false)
  expect(replacePending('a', unknown, null)).toBe(false)
  expect(replacePending('a', retry, null)).toBe(true)
  expect(replacePending('b', other, null)).toBe(true)
})

it('saves an in-flight write as uncertain before delivery, without error details', () => {
  const values = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => values.get(key), setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
  const pending = { ...sending, message: 'not part of the submission' }
  expect(replacePending('a', null, pending)).toBe(true)
  expect(JSON.parse([...values.values()][0])).toEqual({ ...sending, kind: 'unknown' })
  expect(replacePending('a', pending, null)).toBe(true)
  expect(values.size).toBe(0)
})

it.each([
  { requirement_id: 'b' }, { command_id: null }, { command_id: 'another' }, { sequence: 5 },
  { from_status: 'in_progress' }, { to_status: 'done' }, { reported_minutes: null }, { reported_minutes: 25 },
] as const)('does not accept an unrelated receipt: %j', difference => {
  expect(matchesReceipt('a', sending, { ...row, ...difference })).toBe(false)
})

it('matches explicit zero and omitted minutes separately', () => {
  expect(matchesReceipt('a', sending, row)).toBe(true)
  const omitted = { ...sending, command: { ...sending.command, minutes: undefined } }
  expect(matchesReceipt('a', omitted, row)).toBe(false)
  expect(matchesReceipt('a', omitted, { ...row, reported_minutes: null })).toBe(true)
})
