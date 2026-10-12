import type { TaskEstimateInput } from '@/types/tasks'

export function minutesToHours(minutes: number | null | undefined): number {
  if (minutes == null) return 0
  return minutes / 60
}

export function hoursToMinutes(hours: number): number {
  return Math.round(hours * 60)
}

export function parseHourInput(raw: string): number | null {
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const n = Number(trimmed)
  if (!Number.isFinite(n) || n < 0) return null
  return n
}

/** 实际耗时按分钟输入，保存为整数分钟，不做小时换算。 */
export function parseActualMinutesInput(raw: string): number | null {
  const minutes = parseHourInput(raw)
  return minutes == null ? null : Math.round(minutes)
}

export function pertHours(
  optimistic: number,
  likely: number,
  pessimistic: number,
): number {
  return (optimistic + pessimistic + 4 * likely) / 6
}

export function hourInputFromHours(hours: number, hasEstimate: boolean): string {
  if (!hasEstimate) return ''
  const rounded = Math.round(hours * 1000) / 1000
  return String(rounded)
}

const TASK_SPLIT_THRESHOLD_MINUTES = 480

/** Size guidance never prevents saving an estimate. */
export function estimateSizeHint(
  expected: number,
  pessimistic: number,
): 'split' | 'risk' | null {
  if (expected > TASK_SPLIT_THRESHOLD_MINUTES) return 'split'
  if (pessimistic > TASK_SPLIT_THRESHOLD_MINUTES) return 'risk'
  return null
}

export type EstimateHoursParse =
  | { ok: true; estimate: TaskEstimateInput }
  | { ok: false; reason: 'incomplete' | 'invalid' }

/** 三点估时按分钟填写，保存为整数分钟。 */
export function estimateInputFromMinutes(
  optimistic: string,
  likely: string,
  pessimistic: string,
): EstimateHoursParse {
  const o = parseHourInput(optimistic)
  const m = parseHourInput(likely)
  const p = parseHourInput(pessimistic)
  if (o == null || m == null || p == null) {
    return { ok: false, reason: 'incomplete' }
  }
  if (o > m || m > p) return { ok: false, reason: 'invalid' }
  const estimate = {
    optimistic: Math.round(o),
    likely: Math.round(m),
    pessimistic: Math.round(p),
  }
  if (
    estimate.optimistic > estimate.likely ||
    estimate.likely > estimate.pessimistic
  ) {
    return { ok: false, reason: 'invalid' }
  }
  return { ok: true, estimate }
}
