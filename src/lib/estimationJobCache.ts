/**
 * 估算作业的本地把手：`(taskId, kind) → job id`。
 * 后端不记「谁点过估算」，刷新之后只能靠这个去 GET /jobs/{id}。
 */
import type { EstimationKind } from '@/types/tasks'

const STORAGE_KEY = 'pmo-estimation-jobs'
const KINDS = new Set<EstimationKind>(['difficulty', 'time'])

export function estimationJobCacheKey(taskId: string, kind: EstimationKind): string {
  return `${taskId}:${kind}`
}

export function getCachedEstimationJobId(
  taskId: string,
  kind: EstimationKind,
): number | null {
  return readCache()[estimationJobCacheKey(taskId, kind)] ?? null
}

export function setCachedEstimationJobId(
  taskId: string,
  kind: EstimationKind,
  jobId: number,
): void {
  if (!Number.isInteger(jobId) || jobId <= 0) return
  const cache = readCache()
  cache[estimationJobCacheKey(taskId, kind)] = jobId
  writeCache(cache)
}

export function clearCachedEstimationJobId(taskId: string, kind: EstimationKind): void {
  const cache = readCache()
  const key = estimationJobCacheKey(taskId, kind)
  if (!(key in cache)) return
  delete cache[key]
  writeCache(cache)
}

function readCache(): Record<string, number> {
  if (!canUseStorage()) return {}
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, number> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!isCacheKey(key)) continue
      if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) continue
      out[key] = value
    }
    return out
  } catch {
    return {}
  }
}

function writeCache(cache: Record<string, number>): void {
  if (!canUseStorage()) return
  try {
    if (Object.keys(cache).length === 0) {
      localStorage.removeItem(STORAGE_KEY)
      return
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache))
  } catch {
    /* quota / private mode */
  }
}

function isCacheKey(key: string): boolean {
  const sep = key.lastIndexOf(':')
  if (sep <= 0) return false
  return KINDS.has(key.slice(sep + 1) as EstimationKind)
}

function canUseStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined'
  } catch {
    return false
  }
}
