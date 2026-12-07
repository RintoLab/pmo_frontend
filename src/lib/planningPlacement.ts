import { listAllocatedRequirements } from '@/api/requirementSchedule'
import { addDays, daysBetween, mondayOf } from '@/lib/date'

export type PlanningPlacement = { requirementId: string; day: string }

/** Locate a newly written leaf using the persisted allocations, not the requested start. */
export async function findFirstPlacement(from: string, writtenIds: readonly string[]): Promise<PlanningPlacement | null> {
  if (!writtenIds.length) return null
  const wanted = new Set(writtenIds)
  const searchDays = 52 * 7 - 1
  const lastDate = '9999-12-31'
  const last = addDays(from, Math.min(searchDays, daysBetween(from, lastDate)))
  const firstWeek = mondayOf(from)
  const firstEnd = addDays(firstWeek, Math.min(27, daysBetween(firstWeek, lastDate)))
  const windows = firstEnd < last ? [{ from, to: firstEnd }, { from: addDays(firstEnd, 1), to: last }] : [{ from, to: last }]
  // Start with four weeks to keep normal writes cheap. The remaining window
  // also fits the list API's 52-calendar-week limit, even from a Friday.
  for (const window of windows) {
    const { data } = await listAllocatedRequirements(window)
    const first = new Map<string, string>()
    for (const row of data) {
      if (!wanted.has(row.id)) continue
      for (const { day } of row.allocations) {
        const known = first.get(row.id)
        if (!known || day < known) first.set(row.id, day)
      }
    }
    let placement: PlanningPlacement | null = null
    for (const requirementId of writtenIds) {
      const day = first.get(requirementId)
      if (day && (!placement || day < placement.day)) placement = { requirementId, day }
    }
    if (placement) return placement
  }
  return null
}
