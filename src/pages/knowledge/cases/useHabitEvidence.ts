import type { Relation } from '@/api/caseContract'
import { habitCases } from '@/api/cases'
import type { RevisionSnapshot } from '@/api/knowledge'
import { useAsync } from '@/hooks/useAsync'

export function changedCases(left: Relation[], right: Relation[]) {
  const changed = new Set<string>()
  const byId = new Map(right.map((item) => [item.case_id, item]))
  for (const item of left) {
    const other = byId.get(item.case_id)
    if (
      !other ||
      item.case_revision_id !== other.case_revision_id ||
      item.impact_note !== other.impact_note ||
      item.change_kind !== other.change_kind ||
      item.effect !== other.effect
    )
      changed.add(item.case_id)
    byId.delete(item.case_id)
  }
  for (const id of byId.keys()) changed.add(id)
  return changed
}

export function useHabitEvidence(id: string | undefined, revision: RevisionSnapshot, base?: RevisionSnapshot | null) {
  const { revision_id: rid, base_revision_id: parent } = revision
  const current = useAsync(
    (signal) => (id ? habitCases(id, rid, parent, signal) : Promise.resolve([])),
    [id, rid, parent]
  )
  const previous = useAsync(
    (signal) => (id && parent ? habitCases(id, parent, base?.base_revision_id, signal) : Promise.resolve([])),
    [id, parent, base?.base_revision_id]
  )
  const changed =
    id && parent && current.status === 'success' && previous.status === 'success'
      ? changedCases(current.data, previous.data)
      : null
  // A missing capability applies to this direction, not just the failed page.
  // Do not retain a successful sibling's rows after a later request lost access.
  const forbidden = current.error?.status === 403 || previous.error?.status === 403
  return { current, previous, changed, parent, rid, forbidden }
}
