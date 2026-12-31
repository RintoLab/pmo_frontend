import { labelCatalogue } from '@/api/labels'
import { afterEach, expect, it, vi } from 'vitest'
import { searchRequirements } from './requirements'

afterEach(() => vi.unstubAllGlobals())

it('queries the global all-level collection with ordinary conditions independent of label mode', async () => {
  const fetch = vi.fn(async () => Response.json({ data: [] }))
  vi.stubGlobal('fetch', fetch)
  for (const match of ['any', 'all'] as const) {
    await searchRequirements({ name: ' literal% ', priority: 3, status: 'backlog', labelIds: ['a', 'b'], match }, 'updated')
    expect(fetch).toHaveBeenLastCalledWith(`/api/v1/requirements?parent_id=all&sort=updated&name=literal%25&priority=3&status=backlog&label_ids=a%2Cb&label_match=${match}`, expect.objectContaining({ method: 'GET' }))
  }
  fetch.mockResolvedValueOnce(Response.json([]))
  await labelCatalogue()
  expect(fetch).toHaveBeenLastCalledWith('/api/v1/labels', expect.objectContaining({ method: 'GET' }))
})

it('does not interpret an unauthorized query or malformed candidates as an empty backlog', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'unauthorized' }, { status: 401 })))
  await expect(searchRequirements({ name: 'x', labelIds: [], match: 'any' }, 'created')).rejects.toMatchObject({ status: 401 })
  vi.stubGlobal('fetch', vi.fn(async () => Response.json([{ id: 'x', name: 'area' }])))
  await expect(labelCatalogue()).rejects.toMatchObject({ code: 'invalid_response' })
})
