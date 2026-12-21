import { afterEach, expect, it, vi } from 'vitest'
import { uploadDraftBookFile } from './draftBookUpload'

vi.mock('./apiToken', () => ({ getApiToken: () => 'isolated-web-token' }))
const key = '01936f2a-1c4e-7c3a-9f1b-2d4e6a8b0c1d.txt'
const uri = `rinto://attachment/${key}`
const url = 'https://storage.example.test/?signed=a%2Bb'
const signal = () => new AbortController().signal
const grant = (upload: unknown) => Response.json({ data: { res_key: key, uri, upload,
  upload_expires_at: '2026-12-21T17:55:00Z', bind_expires_at: '2026-12-22T00:00:00Z' } }, { status: 201 })
function stub(first: Response, status = 204) {
  const fetch = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(new Response(null, { status }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}
afterEach(() => vi.unstubAllGlobals())

it('signs via Web auth and sends the original PUT file and headers without browser credentials', async () => {
  const headers = { 'content-type': 'text/plain', 'if-none-match': '*' }
  const fetch = stub(grant({ method: 'PUT', url, headers }))
  const file = new File(['甲🙂'], 'note.txt', { type: 'text/plain' })
  const target = { document_id: 'doc', base_version: 2 }
  expect(await uploadDraftBookFile('book', target, file, signal())).toBe(uri)
  expect(fetch.mock.calls[0][0]).toBe('/api/v1/worksets/book/attachments/uploads')
  expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer isolated-web-token')
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ target, filename: 'note.txt', content_type: 'text/plain' })
  expect(fetch.mock.calls[1][0]).toBe(url)
  expect(fetch.mock.calls[1][1]).toMatchObject({ method: 'PUT', body: file, headers: Object.entries(headers), credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' })
})

it('preserves POST fields in order, appends file last, and falls back to binary MIME', async () => {
  const fields = { key: `stage/${key}`, policy: 'unchanged+policy=' }
  const fetch = stub(grant({ method: 'POST', url, fields }))
  const file = new File(['bytes'], 'raw')
  const target = { document_id: 'doc', revision_id: 'rev', annotation_id: 'root' }
  expect(await uploadDraftBookFile('book', target, file, signal())).toBe(uri)
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ target, filename: 'raw', content_type: 'application/octet-stream' })
  expect(fetch.mock.calls[1][1]).toMatchObject({ method: 'POST', credentials: 'omit', headers: undefined })
  expect([...fetch.mock.calls[1][1].body.entries()]).toEqual([...Object.entries(fields), ['file', file]])
})

it('does not return a reference on staging failure or start storage after denied signing', async () => {
  const upload = { method: 'PUT', url, headers: {} }
  const file = new File(['bytes'], 'note.txt')
  const fetch = stub(grant(upload), 503)
  await expect(uploadDraftBookFile('book', {}, file, signal())).rejects.toThrow('Storage upload failed')
  expect(fetch).toHaveBeenCalledTimes(2)
  const denied = stub(Response.json({ error: 'unauthorized' }, { status: 401 }))
  await expect(uploadDraftBookFile('book', {}, file, signal())).rejects.toMatchObject({ status: 401 })
  expect(denied).toHaveBeenCalledTimes(1)
})

it('fails closed on invalid grants and cancellation before the storage request', async () => {
  const file = new File(['bytes'], 'note.txt')
  for (const upload of [{ method: 'PUT', url, headers: { Authorization: 'unexpected' } },
    { method: 'PUT', url: 'data:invalid', headers: {} }, { method: 'POST', url, fields: { file: 'unexpected' } }]) {
    const fetch = stub(grant(upload))
    await expect(uploadDraftBookFile('book', {}, file, signal())).rejects.toThrow()
    expect(fetch).toHaveBeenCalledTimes(1)
  }
  const controller = new AbortController()
  const fetch = vi.fn(async () => {
    controller.abort()
    return grant({ method: 'PUT', url, headers: {} })
  })
  vi.stubGlobal('fetch', fetch)
  await expect(uploadDraftBookFile('book', {}, file, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(fetch).toHaveBeenCalledTimes(1)
})
