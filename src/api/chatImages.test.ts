import { afterEach, describe, expect, it, vi } from 'vitest'
import { uploadChatImage } from '@/api/chatImages'

vi.mock('@/api/apiToken', () => ({ getApiToken: () => 'pmo-only' }))
afterEach(() => vi.unstubAllGlobals())

const resKey = '7987b375-b127-41e1-b8a1-d9bfd9c46d7c'
const url = 'https://storage.example.test/staging/object?signature=test'
const upload = { method: 'PUT', headers: { 'content-type': 'application/octet-stream', 'x-amz-meta-test': 'required' }, url }
const application = { res_key: resKey, uri: `rinto://attachment/${resKey}`, upload,
  upload_expires_at: '2030-01-01T00:00:00Z', bind_expires_at: '2030-01-02T00:00:00Z' }
const file = new File(['image'], 'pasted.png', { type: 'image/png' })
const { signal } = new AbortController()

describe('uploadChatImage', () => {
  it('separates authenticated JSON from the opaque file PUT; returns only a stable key', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ data: application }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetch)
    expect(await uploadChatImage(file, signal)).toBe(resKey)
    expect(fetch.mock.calls[0]).toEqual(['/api/v1/chat/attachments/uploads', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ filename: file.name }),
      headers: expect.objectContaining({ Authorization: 'Bearer pmo-only' }), signal,
    })])
    expect(fetch.mock.calls[1]).toEqual([url, expect.objectContaining({
      method: 'PUT', body: file, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal,
    })])
    expect(Object.fromEntries(new Headers(fetch.mock.calls[1]?.[1]?.headers))).toEqual(upload.headers)
  })

  it.each([
    { ...application, uri: 'rinto://attachment/different' },
    { ...application, upload: { ...upload, method: 'POST' } },
    { ...application, upload: { ...upload, headers: { invalid: 1 } } },
    { ...application, upload: { ...upload, headers: {} } },
    { ...application, res_key: `${resKey}.png`, uri: `${application.uri}.png` },
    { ...application, upload: { ...upload, url: '/relative-url' } },
  ])('stops before transferring bytes for an inconsistent grant', async (data) => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ data }))
    vi.stubGlobal('fetch', fetch)
    await expect(uploadChatImage(file, signal)).rejects.toThrow()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('does not release a sendable key or fall back to multipart after a rejected PUT', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ data: application }))
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
    vi.stubGlobal('fetch', fetch)
    await expect(uploadChatImage(file, signal)).rejects.toThrow()
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
