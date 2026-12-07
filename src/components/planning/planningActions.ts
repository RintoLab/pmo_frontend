import { createContext } from 'react'

export type DateTarget = { kind: 'add' | 'move'; id: string; title: string; currentDay?: string }

export const PlanningActions = createContext<{
  busy: boolean
  movingId: string | null
  autoPlace: (id: string) => void
  chooseDate: (target: DateTarget) => void
  remove: (id: string) => void
} | null>(null)
