import type { CaseReturnState } from '@/lib/cases/returnLocation'
import type { UseKnowledgeCaseContextResult } from './useKnowledgeCaseContext'

export interface CaseContextSlotProps {
  context: UseKnowledgeCaseContextResult
  returnState?: CaseReturnState
}

/**
 * Minimal object-level mount point inside KnowledgeRecord.
 * UI-2 replaces this body with the full CaseContextSection presentation while
 * keeping the same `context` and `returnState` contract.
 */
export function CaseContextSlot({ context }: CaseContextSlotProps) {
  return (
    <div
      data-case-context-slot=""
      data-target-key={context.targetKey}
      data-status={context.status}
      data-item-count={context.items.length}
      data-can-link={context.canLink ? 'true' : 'false'}
    />
  )
}
