import { api } from './client'

export type DraftBookUploadTarget =
  | { document_id?: never; base_version?: never }
  | { document_id: string; base_version: number }

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid attachment grant')
  return value as Record<string, unknown>
}

function entries(value: unknown): [string, string][] {
  return Object.entries(object(value)).map(([key, entry]) => {
    if (typeof entry !== 'string') throw new Error('Invalid attachment grant')
    return [key, entry]
  })
}

/** Stage bytes only. The caller still needs to save/post the returned business reference. */
export function uploadDraftBookFile(bookId: string, target: DraftBookUploadTarget, file: File, signal: AbortSignal) {
  return stageBusinessAttachment(`/worksets/${encodeURIComponent(bookId)}/attachments/uploads`, target, file, signal)
}

export async function stageBusinessAttachment(path: string, target: Readonly<Record<string, string | number | undefined>>, file: File, signal: AbortSignal) {
  return stagePresignedUpload(path, {
    target, filename: file.name, content_type: file.type || 'application/octet-stream',
  }, file, signal)
}

export async function stagePresignedUpload(path: string, payload: Readonly<Record<string, unknown>>, file: File, signal: AbortSignal) {
  const wire = await api.post<unknown>(path, payload, signal)
  signal.throwIfAborted()
  const data = object(object(wire).data)
  const { uri, res_key: key } = data
  if (typeof key !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\.[a-z0-9]+)?$/i.test(key) || uri !== `rinto://attachment/${key}`) {
    throw new Error('Invalid attachment reference')
  }
  const upload = object(data.upload)
  const { method, url } = upload
  if (typeof url !== 'string') throw new Error('Invalid attachment grant')
  const destination = new URL(url)
  if (!['https:', 'http:'].includes(destination.protocol) || destination.username || destination.password || destination.hash) {
    throw new Error('Invalid storage destination')
  }

  let body: File | FormData
  let headers: [string, string][] | undefined
  if (method === 'PUT') {
    headers = entries(upload.headers)
    if (headers.some(([name]) => /^(authorization|cookie2?|proxy-authorization)$/i.test(name.trim()))) {
      throw new Error('Unexpected storage credential header')
    }
    body = file
  } else if (method === 'POST') {
    body = new FormData()
    for (const [name, value] of entries(upload.fields)) {
      if (name === 'file') throw new Error('Invalid attachment grant')
      body.append(name, value)
    }
    body.append('file', file)
  } else {
    throw new Error('Unsupported storage upload method')
  }
  // Never use the authenticated API client, even for a same-origin storage URL.
  const response = await fetch(url, { method, headers, body, signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' })
  if (!response.ok) throw new Error('Storage upload failed')
  signal.throwIfAborted()
  return uri
}
