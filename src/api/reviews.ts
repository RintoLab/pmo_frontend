/**
 * 整体评审（「让 AI 通读」）。
 *
 *   POST /reviews  { document_ids }  → 202 + Job
 *
 * 评审产出的是批注，不是提案：结果通过 `document:{id}` 频道的
 * `document_review` 事件回来（只有终态与条数，没有正文），前端收到后
 * 重新拉批注列表。同一组文档在飞时重复 POST 原样返回同一个 job。
 */
import { api } from '@/api/client'
import { ApiError } from '@/api/errors'
import { parseJob } from '@/api/jobs'
import { getActiveLocale, translate } from '@/i18n'
import type { DataResponse } from '@/types/api'
import type { Job } from '@/types/jobs'

/**
 * 排队一次整体评审。调用方负责保证 document_ids 非空且不超上限；
 * 服务端仍会拒绝（422 no_documents / too_many_documents / 404）。
 */
export async function requestReview(
  documentIds: readonly string[],
  signal?: AbortSignal,
): Promise<DataResponse<Job>> {
  if (documentIds.length === 0) {
    throw new ApiError({
      status: 422,
      code: 'no_documents',
      message: translate(getActiveLocale(), 'error.code.no_documents'),
    })
  }
  const res = await api.post<DataResponse<unknown>>(
    '/reviews',
    { document_ids: documentIds },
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
