import { afterEach, describe, expect, it, vi } from 'vitest'
import { archiveFact, confirmFact, getConfirmationConfigured, getFact, listHabits, startConfirmationSession } from '@/api/knowledge'

const secureLocation = new URL('https://pmo.example.test/habits')

function stubFetch(body: unknown) {
  const fetchMock = vi.fn(async (_path: string, _init?: RequestInit) => Response.json(body))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => vi.unstubAllGlobals())

describe('knowledge API', () => {
  it('keeps the habit confirmation and archive filters independent', async () => {
    const fetchMock = stubFetch([])
    await listHabits({ confirmed: false })
    await listHabits({ confirmed: false, archived: true })

    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
      '/api/v1/habits?confirmed=false',
      '/api/v1/habits?confirmed=false&archived=true',
    ])
  })

  it.each([null, 'seen-current'])('submits only the seen revision and the expected current %j', async (expected) => {
    vi.stubGlobal('location', secureLocation)
    const fetchMock = stubFetch({})
    await confirmFact('project', 'fact', 'seen-candidate', expected, 'csrf')

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      '/api/v1/projects/project/facts/fact/revisions/seen-candidate/confirm',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        redirect: 'error',
        headers: expect.objectContaining({ 'X-CSRF-Token': 'csrf' }),
        body: JSON.stringify({ expected_current_revision_id: expected }),
      }),
    )
  })

  it('uses the human session and sends just the selected fact for archive', async () => {
    vi.stubGlobal('location', secureLocation)
    const fetchMock = stubFetch({})
    await archiveFact('project', 'fact', 'csrf')

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      '/api/v1/projects/project/facts/archive',
      expect.objectContaining({
        method: 'POST', body: '{"ids":["fact"]}',
        headers: expect.objectContaining({ 'X-CSRF-Token': 'csrf' }),
      }),
    )
  })

  it.each([true, false])('reads configured=%s without exchanging a credential', async (configured) => {
    vi.stubGlobal('__RINTO_CONFIG__', { apiToken: 'shared-test-token' })
    const fetchMock = stubFetch({ configured })
    const { signal } = new AbortController()
    await expect(getConfirmationConfigured(signal)).resolves.toBe(configured)
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      '/api/v1/confirmation-session',
      expect.objectContaining({
        method: 'GET', credentials: 'omit', signal, body: undefined,
        headers: { Accept: 'application/json', Authorization: 'Bearer shared-test-token' },
      }),
    )
    expect(fetchMock.mock.calls[0]?.[1]?.headers).not.toHaveProperty('X-CSRF-Token')
  })

  it.each([null, {}, { configured: 'false' }])('rejects invalid status data %j instead of inferring unconfigured', async (body) => {
    stubFetch(body)
    await expect(getConfirmationConfigured()).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('keeps a status request error distinct from configured=false', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'unauthorized' }, { status: 401 })))
    await expect(getConfirmationConfigured()).rejects.toMatchObject({ status: 401, code: 'unauthorized' })
  })

  it('exchanges the credential using the Phoenix session request and expiry in seconds', async () => {
    vi.stubGlobal('location', secureLocation)
    const startedAt = vi.spyOn(Date, 'now').mockReturnValue(1_000)
    try {
      const fetchMock = stubFetch({ csrf_token: 'csrf', expires_in: 900 })
      await expect(startConfirmationSession('test credential')).resolves.toEqual({
        csrf_token: 'csrf', expiresAt: 901_000,
      })
      expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
        '/api/v1/confirmation-session',
        expect.objectContaining({
          method: 'POST', credentials: 'same-origin', redirect: 'error',
          body: JSON.stringify({ confirmation_token: 'test credential' }),
        }),
      )
    } finally {
      startedAt.mockRestore()
    }
  })

  it('does not send the independent credential over HTTP', async () => {
    vi.stubGlobal('location', new URL('http://pmo.example.test/habits'))
    const fetchMock = stubFetch({})
    await expect(startConfirmationSession('test credential')).rejects.toMatchObject({
      code: 'confirmation_https_required',
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses to enable confirmation for an inconsistent fact snapshot', async () => {
    stubFetch({
      id: 'fact', project_id: 'project', current_revision_id: 'current', archived_at: null,
      current: { id: 'old' }, pending: [], history: [],
    })
    await expect(getFact('project', 'fact')).rejects.toMatchObject({ code: 'invalid_response' })
  })
})
