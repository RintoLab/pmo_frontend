import { isTimedRequirement, maxReportedMinutes, type RequirementStatusLog } from '@/types/requirementLifecycle'

type MinutesInput = { valid: true; minutes?: number } | { valid: false }

export function parseReportedMinutes(input: string): MinutesInput {
  const value = input.trim()
  if (!value) return { valid: true }
  const minutes = Number(value)
  return /^\d+$/.test(value) && Number.isInteger(minutes) && minutes <= maxReportedMinutes
    ? { valid: true, minutes }
    : { valid: false }
}

export function requirementTimeline(log: RequirementStatusLog) {
  const entries = [...log.entries].sort((a, b) => a.sequence - b.sequence)
  const last = entries.at(-1)
  const asOf = Date.parse(log.as_of)
  if (!last || entries.length !== log.status_sequence || last.to_status !== log.status || !Number.isFinite(asOf)) return null
  let previous = null
  const rows = []
  for (const entry of entries) {
    const end = Date.parse(entry.occurred_at)
    const start = previous ? Date.parse(previous.occurred_at) : end
    if (!Number.isFinite(end) || end < start || end > asOf || entry.requirement_id !== log.requirement_id ||
      entry.sequence !== rows.length + 1 || entry.from_status !== (previous?.to_status ?? null) ||
      (!previous && entry.to_status !== 'backlog') || entry.from_status === entry.to_status ||
      (!isTimedRequirement(entry.from_status) && entry.reported_minutes !== null)) return null
    rows.push({ entry, startedAt: previous?.occurred_at ?? null, elapsed: (end - start) / 60_000 })
    previous = entry
  }
  return { rows, last, provisional: isTimedRequirement(log.status) ? (asOf - Date.parse(last.occurred_at)) / 60_000 : null }
}
