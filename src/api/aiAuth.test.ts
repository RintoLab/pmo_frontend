import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cancelCodexDeviceAuth,
  getCodexAuthStatus,
  logoutCodexAuth,
  normalizeCodexAuthResponse,
  startCodexDeviceAuth,
} from '@/api/aiAuth'

const originalConfig = globalThis.__RINTO_CONFIG__

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

afterEach(() => {
  globalThis.__RINTO_CONFIG__ = originalConfig
  vi.unstubAllGlobals()
})

describe('OpenAI Codex auth API', () => {
  it.each([
    ['GET', '/api/v1/ai_auth/openai_codex', getCodexAuthStatus],
    ['POST', '/api/v1/ai_auth/openai_codex/device', startCodexDeviceAuth],
    ['POST', '/api/v1/ai_auth/openai_codex/cancel', cancelCodexDeviceAuth],
    ['DELETE', '/api/v1/ai_auth/openai_codex', logoutCodexAuth],
  ] as const)('uses %s %s with the existing actor token', async (method, path, request) => {
    globalThis.__RINTO_CONFIG__ = { apiToken: 'actor-token' }
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        provider: 'openai-codex',
        authenticated: false,
        status: 'idle',
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await request()

    expect(fetchMock).toHaveBeenCalledWith(
      path,
      expect.objectContaining({
        method,
        body: undefined,
        headers: expect.objectContaining({
          Authorization: 'Bearer actor-token',
        }),
      }),
    )
  })

  it('keeps only display-safe response fields', () => {
    const normalized = normalizeCodexAuthResponse({
      provider: 'openai-codex',
      authenticated: false,
      status: 'pending',
      verificationUrl: 'https://auth.openai.com/codex/device',
      userCode: 'ABCD-1234',
      expiresInSeconds: 900.8,
      access_token: 'must-not-survive',
      refreshToken: 'must-not-survive',
      credential: { secret: 'must-not-survive' },
    })

    expect(normalized).toEqual({
      provider: 'openai-codex',
      authenticated: false,
      status: 'pending',
      verificationUrl: 'https://auth.openai.com/codex/device',
      userCode: 'ABCD-1234',
      expiresInSeconds: 900,
    })
    expect(JSON.stringify(normalized)).not.toMatch(/token|credential|secret/i)
  })

  it('turns malformed helper output into a safe failed status', () => {
    expect(
      normalizeCodexAuthResponse({
        provider: 'openai-codex',
        authenticated: false,
        status: 'pending',
        access_token: 'not-used',
      }),
    ).toEqual({
      provider: 'openai-codex',
      authenticated: false,
      status: 'failed',
      error: 'malformed_helper_output',
    })
  })
})
