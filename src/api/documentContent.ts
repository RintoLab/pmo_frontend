import { api } from '@/api/client'
import type { DataResponse } from '@/types/api'
import type { ContentUpdate, ContentUpdateResult, WorkingCopy } from '@/types/docs'

export async function getMyWorkingCopy(docId: string, signal?: AbortSignal) {
  const response = await api.get<DataResponse<{ working_copies: WorkingCopy[] }>>(
    `/documents/${encodeURIComponent(docId)}/content?working_copy=true&actor_id=me`, signal,
  )
  const copy = response.data.working_copies[0]
  if (!copy) throw new Error('Working copy not available')
  return copy
}

export async function updateDocumentContent(docId: string, input: ContentUpdate) {
  return (await api.put<DataResponse<ContentUpdateResult>>(
    `/documents/${encodeURIComponent(docId)}/content`, input,
  )).data
}
