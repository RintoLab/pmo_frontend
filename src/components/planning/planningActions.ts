import { createContext } from 'react'

export type DateTarget = { kind: 'requirement' | 'task'; id: string; title: string }
export const PlanningActions = createContext<{
  busy: boolean
  autoPlace: (target: DateTarget) => void
  chooseDate: (target: DateTarget) => void
  remove: (taskId: string) => void
} | null>(null)
