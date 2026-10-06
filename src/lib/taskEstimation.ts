export function canEstimateDifficulty(task: { difficulty: number | null }): boolean {
  return task.difficulty == null
}

export function canEstimateTime(task: { hasEstimate: boolean }): boolean {
  return !task.hasEstimate
}

export const boardCanEstimateDifficulty = canEstimateDifficulty

export function boardCanEstimateTime(card: { estimateConfirmed: boolean }): boolean {
  return !card.estimateConfirmed
}
