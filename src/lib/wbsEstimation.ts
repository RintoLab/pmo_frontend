import type { EstimationKind } from '@/types/tasks'
import type { WbsNode } from '@/types/wbs'

export interface WbsEstimationJob {
  taskId: string
  kind: EstimationKind
  jobId: number | null
  running: boolean
  error: string | null
}

/** Batch sibling work at their parent; recurse through higher summaries. */
export function wbsEstimationTargets(node: WbsNode, kind: EstimationKind): WbsNode[] {
  if (!node.isContainer) {
    const missing = kind === 'time' ? !node.hasEstimate : node.difficulty == null
    return missing ? [node] : []
  }
  const children = node.children.flatMap((child) => wbsEstimationTargets(child, kind))
  if (children.length === 0) return []
  return node.children.some((child) => child.isContainer) ? children : [node]
}

export function wbsEstimationOverlaps(left: WbsNode, right: WbsNode): boolean {
  return contains(left, right.id) || contains(right, left.id)
}

function contains(node: WbsNode, id: string): boolean {
  return node.id === id || node.children.some((child) => contains(child, id))
}
