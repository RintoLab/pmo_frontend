/**
 * AI 估算。写回任务字段，不落 attempt。
 *
 *   POST /tasks/{id}/estimate  {kind}  → 202 job
 *   在线：task:{id} 频道推 "estimation"
 *   断线：GET /jobs/{job_id}
 */
import { api } from '@/api/client'
import { ApiError } from '@/api/errors'
import { parseJob } from '@/api/jobs'
import { getActiveLocale, translate } from '@/i18n'
import type { DataResponse } from '@/types/api'
import type { Job } from '@/types/jobs'
import type { EstimationKind } from '@/types/tasks'

function taskPath(id: string): string {
  return `/tasks/${encodeURIComponent(id)}`
}

export function estimateTask(
  taskId: string,
  kind: EstimationKind,
  signal?: AbortSignal,
): Promise<DataResponse<Job>> {
  return postJob(`${taskPath(taskId)}/estimate`, { kind }, signal)
}

async function postJob(
  path: string,
  body: { kind: EstimationKind },
  signal?: AbortSignal,
): Promise<DataResponse<Job>> {
  const res = await api.post<DataResponse<unknown>>(path, body, signal)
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
