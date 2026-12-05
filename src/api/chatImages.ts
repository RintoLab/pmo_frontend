import { api } from '@/api/client'
import { asRecord } from '@/api/phoenixSocket'

/** Keep the signed URL and headers within this operation. Only the durable key
 * may escape into composer state, message refs or a retry payload. */
export async function uploadChatImage(file: File, signal: AbortSignal): Promise<string> {
  const result = await api.post<unknown>('/chat/attachments/uploads', {
    filename: file.name,
    content_type: file.type,
  }, signal)
  const data = asRecord(asRecord(result)?.data)
  const grant = asRecord(data?.upload)
  const headers = asRecord(grant?.headers)
  if (!data || typeof data.res_key !== 'string' || !/^[\w.-]+$/.test(data.res_key) ||
    data.uri !== `rinto://attachment/${data.res_key}` || grant?.method !== 'PUT' ||
    typeof grant.url !== 'string' || !/^https?:\/\//i.test(grant.url) || !headers || Array.isArray(headers)) {
    throw new Error('Invalid chat image upload grant')
  }
  const signedHeaders = new Headers()
  for (const [name, value] of Object.entries(headers)) {
    if (typeof value !== 'string') throw new Error('Invalid chat image upload header')
    signedHeaders.set(name, value)
  }
  // Never use the authenticated PMO client for a storage-origin request.
  const response = await fetch(grant.url, {
    method: 'PUT', headers: signedHeaders, body: file, signal,
    credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
  })
  if (!response.ok) throw new Error('Chat image upload failed')
  return data.res_key
}
