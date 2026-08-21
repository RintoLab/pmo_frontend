/**
 * 通用作业查询。估算断线补查走这里；作业本身不按任务存。
 *
 *   GET /jobs/{id}  →  running / 终态 / 404
 */
import { api } from '@/api/client'
import { ApiError } from '@/api/errors'
import { asRecord } from '@/api/phoenixSocket'
import { getActiveLocale, translate } from '@/i18n'
import type { DataResponse } from '@/types/api'
import type { Job, JobStatus } from '@/types/jobs'

const STATUSES = new Set<JobStatus>(['running', 'succeeded', 'failed'])

export function parseJob(raw: unknown): Job | null {
  const rec = asRecord(raw)
  if (!rec) return null
  if (typeof rec.id !== 'number' || !Number.isInteger(rec.id) || rec.id <= 0) {
    return null
  }
  if (typeof rec.worker !== 'string') return null
  if (typeof rec.status !== 'string' || !STATUSES.has(rec.status as JobStatus)) {
    return null
  }
  return {
    id: rec.id,
    worker: rec.worker,
    status: rec.status as JobStatus,
    error: typeof rec.error === 'string' ? rec.error : null,
    inserted_at: typeof rec.inserted_at === 'string' ? rec.inserted_at : null,
  }
}

export async function getJob(
  jobId: number,
  signal?: AbortSignal,
): Promise<DataResponse<Job>> {
  const res = await api.get<DataResponse<unknown>>(
    `/jobs/${encodeURIComponent(String(jobId))}`,
    signal,
  )
  const job = parseJob(res.data)
  if (!job) {
    throw new ApiError({
      status: 0,
      code: 'invalid_response',
      message: translate(getActiveLocale(), 'error.network.invalidJson'),
    })
  }
  return { data: job }
}

/** 404 表示队列已清掉这条作业，当作结束，不是错误。 */
export async function lookupJob(
  jobId: number,
  signal?: AbortSignal,
): Promise<Job | null> {
  try {
    const res = await getJob(jobId, signal)
    return res.data
  } catch (error) {
    if (error instanceof ApiError && error.isNotFound) return null
    throw error
  }
}
