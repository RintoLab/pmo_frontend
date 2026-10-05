import { createContext, useContext } from 'react'
import type { useRequirementEstimation } from './useRequirementEstimation'
import type { useRequirementPrioritization } from './useRequirementPrioritization'

export interface RequirementCardTarget {
  slug: string
  id: string
  title?: string
}

export interface RequirementCards {
  open: (target: RequirementCardTarget) => void
  close: () => void
  restoreFocus: (event: Event) => void
  back: () => void
  canGoBack: boolean
  revision: number
  changed: () => void
  estimation: ReturnType<typeof useRequirementEstimation>
  prioritization: ReturnType<typeof useRequirementPrioritization>
}

export const RequirementCardsContext = createContext<RequirementCards | null>(null)

export function useRequirementCards() {
  const context = useContext(RequirementCardsContext)
  if (!context) throw new Error('RequirementCardsProvider is missing')
  return context
}
