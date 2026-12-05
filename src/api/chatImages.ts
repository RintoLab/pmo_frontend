import { api } from '@/api/client'
import { asRecord } from '@/api/phoenixSocket'

const CHAT_RESOURCE_KEY = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** Keep the signed URL and headers within this operation. Only the durable key
 * may escape into composer state, message refs or a retry payload. */
export async function uploadChatImage(file: File, signal: AbortSignal): Promise<string> {
  const result = await api.post<unknown>('/chat/attachments/uploads', {
    filename: file.name || undefined,
    content_type: file.type || undefined,
  }, signal)
  const data = asRecord(asRecord(result)?.data)
  const grant = asRecord(data?.upload)
  const headers = asRecord(grant?.headers)
  if (!data || typeof data.res_key !== 'string' || !CHAT_RESOURCE_KEY.test(data.res_key) ||
    data.uri !== `rinto://attachment/${data.res_key}` || grant?.method !== 'PUT' ||
    typeof grant.url !== 'string' || !/^https?:\/\//i.test(grant.url) || !headers || Array.isArray(headers)) {
    throw new Error('Invalid chat image upload grant')
  }
  const signedHeaders = new Headers()
  for (const [name, value] of Object.entries(headers)) {
    if (typeof value !== 'string') throw new Error('Invalid chat image upload header')
    signedHeaders.set(name, value)
  }
  // The grant (not the declaration above) determines the header signed for PUT.
  if (!signedHeaders.get('content-type')) {
    throw new Error('Missing signed chat image content type')
  }
  // Never use the authenticated PMO client for a storage-origin request.
  const response = await fetch(grant.url, {
    method: 'PUT', headers: signedHeaders, body: file, signal,
    credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
  })
  if (!response.ok) throw new Error('Chat image upload failed')
  return data.res_key
}
