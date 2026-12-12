import { isOpenRequirement, type RequirementStatus } from '@/types/requirementLifecycle'

type Node = { id: string; parent_id: string | null; archived_at: string | null; status: RequirementStatus }

export function requirementAncestry(node: Node, nodes: ReadonlyMap<string, Node>): 'open' | 'closed' | 'unknown' {
  const seen = new Set<string>()
  let current: Node | undefined = node
  while (current && !seen.has(current.id)) {
    if (current.archived_at || !isOpenRequirement(current.status)) return 'closed'
    if (!current.parent_id) return 'open'
    seen.add(current.id)
    current = nodes.get(current.parent_id)
  }
  return 'unknown'
}
