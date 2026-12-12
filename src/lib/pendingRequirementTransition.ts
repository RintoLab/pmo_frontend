import { useSyncExternalStore } from 'react'
import { isTimedRequirement, maxReportedMinutes, requirementStatuses, type RequirementStatus, type RequirementStatusEntry, type RequirementTransitionInput } from '@/types/requirementLifecycle'

export type PendingTransition = {
  kind: 'sending' | 'unknown' | 'idConflict'
  from: RequirementStatus
  command: Readonly<RequirementTransitionInput>
  message?: string
}

// Cards and the workbench management section unmount independently. The owner is
// the tab, not either control. Persist only the wire intent, never credentials.
const pending = new Map<string, PendingTransition>()
const listeners = new Set<() => void>()
const key = (id: string) => `pmo:requirement-transition:v1:${id}`

function restore(id: string): PendingTransition | null {
  try {
    const raw = sessionStorage.getItem(key(id))
    if (!raw) return null
    const { kind, from, command } = JSON.parse(raw)
    const { command_id, expected_sequence, to_status, minutes } = command
    if ((kind !== 'unknown' && kind !== 'idConflict') || !requirementStatuses.includes(from) ||
      !requirementStatuses.includes(to_status) || from === to_status ||
      typeof command_id !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(command_id) ||
      !Number.isSafeInteger(expected_sequence) || expected_sequence < 1 ||
      (minutes !== undefined && (!isTimedRequirement(from) || !Number.isInteger(minutes) || minutes < 0 || minutes > maxReportedMinutes))) return null
    return { kind, from, command: Object.freeze({ command_id, expected_sequence, to_status,
      ...(minutes === undefined ? {} : { minutes }) }) }
  } catch { return null }
}

function current(id: string) {
  const value = pending.get(id) ?? restore(id)
  if (value) pending.set(id, value)
  return value
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function usePendingTransition(id: string) {
  return useSyncExternalStore(subscribe, () => current(id), () => null)
}

// Claim synchronously before POST. A stale read or response cannot release a
// different attempt, including a retry of the same command in another control.
export function replacePending(id: string, expected: PendingTransition | null, next: PendingTransition | null) {
  if (current(id) !== expected) return false
  if (next) pending.set(id, next)
  else pending.delete(id)
  try {
    if (next) sessionStorage.setItem(key(id), JSON.stringify({
      kind: next.kind === 'idConflict' ? 'idConflict' : 'unknown', from: next.from, command: next.command,
    }))
    else sessionStorage.removeItem(key(id))
  } catch { /* Storage may be disabled; the in-memory lock still survives navigation. */ }
  listeners.forEach(notify => notify())
  return true
}

export function matchesReceipt(id: string, { from, command }: PendingTransition, row: RequirementStatusEntry) {
  return row.requirement_id === id && row.command_id === command.command_id && row.sequence === command.expected_sequence + 1 &&
    row.from_status === from && row.to_status === command.to_status && row.reported_minutes === (command.minutes ?? null)
}
