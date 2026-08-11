import { api, apiBlob } from '@/api/client'
import type { Attachment, DataResponse } from '@/types/api'

/** Uploads one model-compatible image as multipart/form-data. */
export function uploadAttachment(
  actorId: string,
  file: File,
  signal?: AbortSignal,
) {
  const body = new FormData()
  body.append('actor_id', actorId)
  const extension =
    file.type === 'image/jpeg' ? 'jpg' : file.type.split('/')[1] || 'png'
  body.append('file', file, file.name || `pasted-image.${extension}`)
  return api.postForm<DataResponse<Attachment>>('/attachments', body, signal)
}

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
