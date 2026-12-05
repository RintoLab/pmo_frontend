import { api, apiBlob } from '@/api/client'
import type { Attachment, DataResponse } from '@/types/api'

export function getAttachment(id: string, signal?: AbortSignal) {
  return api.get<DataResponse<Attachment>>(
    `/attachments/${encodeURIComponent(id)}`,
    signal,
  )
}

export function getAttachmentContent(id: string, signal?: AbortSignal) {
  return apiBlob(`/attachments/${encodeURIComponent(id)}/content`, signal)
}

export function deleteAttachment(id: string, signal?: AbortSignal) {
  return api.delete(`/attachments/${encodeURIComponent(id)}`, signal)
}
