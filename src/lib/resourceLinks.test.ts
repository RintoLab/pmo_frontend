import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { loadRuntimeConfig } from '@/config'

beforeEach(async () => {
  await loadRuntimeConfig(async () => Response.json({
    resourceLinkAllowedHosts: ['pmo.kenton.wang', 'localhost', '127.0.0.1', '[::1]'],
  }))
  vi.stubGlobal('location', undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('internal resource link origins', () => {
  it.each([
    'https://pmo.kenton.wang/documents/example',
    'https://PMO.KENTON.WANG.:8443/requirements/example',
    'http://localhost:5173/documents/example',
    'http://127.0.0.1:5173/documents/example',
    'http://[::1]:5173/documents/example',
    '/documents/example?block=one',
    '/requirements/example',
    'rinto://document/example',
    'rinto://requirement/example',
  ])('allows explicitly configured hosts and internal links: %s', async (value) => {
    const { parseInternalResourceLink } = await import('@/lib/resourceLinks')
    expect(parseInternalResourceLink(value)).not.toBeNull()
  })

  it.each([
    'https://example.com/documents/example',
    'https://pmo.kenton.wang.evil.example/documents/example',
    'https://dev.pmo.kenton.wang/documents/example',
    'https://fake-pmo.kenton.wang/documents/example',
    'https://pmo.kenton.wang@evil.example/documents/example',
    'https://user:password@pmo.kenton.wang/documents/example',
    'https://evil.example/?next=https://pmo.kenton.wang/documents/example',
    '//evil.example/documents/example',
    '/\\evil.example/documents/example',
    '/\t/evil.example/documents/example',
    '/\n\\evil.example/documents/example',
    'https://internal.invalid/documents/example',
    'ftp://pmo.kenton.wang/documents/example',
    'javascript:/documents/example',
  ])('does not trust unrelated hosts or ambiguous URLs: %s', async (value) => {
    const { parseInternalResourceLink } = await import('@/lib/resourceLinks')
    expect(parseInternalResourceLink(value)).toBeNull()
  })

  it.each([undefined, {}, { resourceLinkAllowedHosts: [] }])('requires configuration even for production, localhost and the current host: %j', async (runtimeConfig) => {
    const loading = loadRuntimeConfig(async () => Response.json(runtimeConfig ?? null))
    if (runtimeConfig && 'resourceLinkAllowedHosts' in runtimeConfig) await loading
    else await expect(loading).rejects.toThrow()
    vi.stubGlobal('location', { hostname: 'pmo.kenton.wang' })
    const { parseInternalResourceLink } = await import('@/lib/resourceLinks')
    expect(parseInternalResourceLink('https://pmo.kenton.wang/documents/example')).toBeNull()
    expect(parseInternalResourceLink('http://localhost:5173/documents/example')).toBeNull()
    expect(parseInternalResourceLink('http://127.0.0.1:5173/documents/example')).toBeNull()
    expect(parseInternalResourceLink('http://[::1]:5173/documents/example')).toBeNull()
    expect(parseInternalResourceLink('/documents/example')).not.toBeNull()
    expect(parseInternalResourceLink('rinto://document/example')).not.toBeNull()
  })

  it('uses only runtime hosts and applies the policy to document parsing', async () => {
    await loadRuntimeConfig(async () => Response.json({
      resourceLinkAllowedHosts: [' DEV-TOOLS.EXAMPLE.COM ', 'stage.example.com'],
    }))
    const { documentIdFromLink } = await import('@/lib/documentLinks')
    const id = '01a023db-4af3-7823-aeb7-0eff223473cf'
    expect(documentIdFromLink(`https://dev-tools.example.com/documents/${id}`)).toBe(id)
    expect(documentIdFromLink(`http://stage.example.com:5173/documents/${id}`)).toBe(id)
    expect(documentIdFromLink(`https://pmo.kenton.wang/documents/${id}`)).toBeNull()
    expect(documentIdFromLink(`https://other.example.com/documents/${id}`)).toBeNull()
  })

  it('does not interpret runtime entries as suffixes, URLs or wildcard patterns', async () => {
    await expect(loadRuntimeConfig(async () => Response.json({
      resourceLinkAllowedHosts: ['*.example.com', 'https://other.example.org', 'example.net:5173'],
    }))).rejects.toThrow()
    const { parseInternalResourceLink } = await import('@/lib/resourceLinks')
    expect(parseInternalResourceLink('https://dev.example.com/documents/example')).toBeNull()
    expect(parseInternalResourceLink('https://other.example.org/documents/example')).toBeNull()
    expect(parseInternalResourceLink('http://example.net:5173/documents/example')).toBeNull()
  })
})
