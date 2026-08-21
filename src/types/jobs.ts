/**
 * Oban job 的前端视图。队列八个状态压成三个：
 * 没跑完一律 `running`，`completed` → `succeeded`，`discarded` / `cancelled` → `failed`。
 *
 * GET /jobs/{id} 查不到（404）等于早就结束了，不是错误。
 */
export type JobStatus = 'running' | 'succeeded' | 'failed'

export interface Job {
  id: number
  worker: string
  status: JobStatus
  error: string | null
  inserted_at: string | null
}
