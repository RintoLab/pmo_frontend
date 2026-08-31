/**
 * 整体评审的本地把手：`documentId → { 作业 id, 评审前的批注 id 快照 }`。
 *
 * 后端不记「谁点过通读」，`document_review` 事件也不回放。通读可能跑几十秒，
 * 中途刷新页面的话，内存里的 job id 和差分快照就都没了 —— 转圈消失、终态提示
 * 不补、「本次评审的 N 条」分组也拼不出来。所以这两样都得落到 localStorage，
 * 进页时拿 job id 去 GET /jobs/{id} 补查，拿快照去和最新批注列表做差集。
 *
 * 与 [estimationJobCache] 同一套路数；终态到达即清。
 */

const STORAGE_KEY = 'pmo-review-jobs'

/**
 * 快照条数上限。超了就只存 job id，牺牲分组保住转圈与终态提示 ——
 * 写爆 quota 会让整条记录都写不进去，那才是更糟的结果。
 */
const MAX_SNAPSHOT = 1000

export type CachedReviewJob = {
  jobId: number
  /** 发起评审时本篇已有的批注 id；差集即这批新增 */
  before: string[]
}

export function getCachedReviewJob(documentId: string): CachedReviewJob | null {
  return readCache()[documentId] ?? null
}

export function setCachedReviewJob(
  documentId: string,
  jobId: number,
  before: readonly string[],
): void {
  if (!documentId || !Number.isInteger(jobId) || jobId <= 0) return
  const cache = readCache()
  cache[documentId] = {
    jobId,
    before: before.length > MAX_SNAPSHOT ? [] : [...before],
  }
  writeCache(cache)
}

export function clearCachedReviewJob(documentId: string): void {
  const cache = readCache()
  if (!(documentId in cache)) return
  delete cache[documentId]
  writeCache(cache)
}

function readCache(): Record<string, CachedReviewJob> {
  if (!canUseStorage()) return {}
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, CachedReviewJob> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!key) continue
      const entry = parseEntry(value)
      if (entry) out[key] = entry
    }
    return out
  } catch {
    return {}
  }
}

function parseEntry(value: unknown): CachedReviewJob | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const rec = value as Record<string, unknown>
  const jobId = rec.jobId
  if (typeof jobId !== 'number' || !Number.isInteger(jobId) || jobId <= 0) {
    return null
  }
  // 快照坏了不至于丢掉整条：job id 还在，转圈与终态提示照常，只是没有分组
  const before = Array.isArray(rec.before)
    ? rec.before.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : []
  return { jobId, before }
}

function writeCache(cache: Record<string, CachedReviewJob>): void {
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

function canUseStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined'
  } catch {
    return false
  }
}
