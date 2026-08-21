import type { TaskKind } from '@/types/tasks'

export function canEstimateDifficulty(task: {
  kind: TaskKind
  difficulty: number | null
  unrated_tasks: number | null
}): boolean {
  if (task.kind === 'work') return task.difficulty == null
  return (task.unrated_tasks ?? 0) > 0
}

export function canEstimateTime(task: {
  kind: TaskKind
  hasEstimate: boolean
  unestimated_tasks: number | null
}): boolean {
  if (task.kind === 'work') return !task.hasEstimate
  return (task.unestimated_tasks ?? 0) > 0
}

export function boardCanEstimateDifficulty(card: {
  kind?: TaskKind
  difficulty: number | null
  unratedTasks: number | null
}): boolean {
  return canEstimateDifficulty({
    kind: card.kind ?? 'work',
    difficulty: card.difficulty,
    unrated_tasks: card.unratedTasks,
  })
}

export function boardCanEstimateTime(card: {
  kind?: TaskKind
  estimateConfirmed: boolean
  unestimatedTasks: number | null
}): boolean {
  return canEstimateTime({
    kind: card.kind ?? 'work',
    hasEstimate: card.estimateConfirmed,
    unestimated_tasks: card.unestimatedTasks,
  })
}
