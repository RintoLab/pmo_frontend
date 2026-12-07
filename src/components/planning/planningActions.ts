import { createContext } from 'react'
import type { Task } from '@/types/tasks'

export type DateTarget = { kind: 'requirement' | 'task'; id: string; title: string }
export const PlanningActions = createContext<{
  busy: boolean
  autoPlace: (target: DateTarget) => void
  chooseDate: (target: DateTarget) => void
  remove: (task: Task) => void
} | null>(null)

/** Scope crosses board weeks, never the clicked task's direct owner. */
export function removalScope(clicked: Task, scheduled: Task[]) {
  return scheduled.filter(task => task.requirement_id === clicked.requirement_id &&
    task.project_id === clicked.project_id && task.planned_start_on !== null &&
    (task.status === 'open' || task.status === 'in_progress'))
}
