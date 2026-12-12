import { afterEach, describe, expect, it, vi } from 'vitest'
import { listRequirementLabels, listRequirementReferences, searchRequirements } from './requirements'

function reply(body: unknown, status = 200) {
  const fetcher = vi.fn(async () => Response.json(body, { status }))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}
afterEach(() => vi.unstubAllGlobals())

describe('requirement resource queries', () => {
  it('requests matches across all levels; ordinary conditions remain independent of the label group', async () => {
    const fetcher = reply({ data: [] })
    for (const match of ['any', 'all'] as const) {
      await searchRequirements({ name: ' literal% ', priority: 2, status: 'in_progress', labelIds: ['a', 'b'], match }, 'priority')
      expect(fetcher).toHaveBeenLastCalledWith(`/api/v1/requirements?parent_id=all&sort=priority&name=literal%25&priority=2&status=in_progress&label_ids=a%2Cb&label_match=${match}`, expect.objectContaining({ method: 'GET' }))
    }
    await searchRequirements({ name: '', labelIds: [], match: 'all' }, 'updated')
    expect(fetcher).toHaveBeenLastCalledWith('/api/v1/requirements?parent_id=all&sort=updated', expect.anything())
  })
  it('reads candidates from the all-level parent scope, not the writable catalogue', async () => {
    const rows = [{ id: '00000000-0000-7000-8000-000000000001', property_id: '00000000-0000-7000-8000-000000000010', position: 0, name: 'area', value: 'UI' }]
    const fetcher = reply({ data: rows })
    expect((await listRequirementLabels()).data).toEqual(rows)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith('/api/v1/requirements/label-candidates?parent_id=all', expect.objectContaining({ method: 'GET' }))
  })
  it('reads direct references by requirement ID without substituting backlinks', async () => {
    const fetcher = reply({ data: [] })
    expect((await listRequirementReferences('x/y')).data).toEqual([])
    expect(fetcher).toHaveBeenCalledExactlyOnceWith('/api/v1/requirements/x%2Fy/document-references', expect.objectContaining({ method: 'GET' }))
  })
  it('distinguishes malformed or unauthorized reads from an empty list', async () => {
    reply({ data: [{ id: 'd', title: 'Doc', kind: 'invalid' }] })
    await expect(listRequirementReferences('r')).rejects.toMatchObject({ code: 'invalid_response' })
    reply({ data: [{ id: 'k', name: 'key' }] })
    await expect(listRequirementLabels()).rejects.toMatchObject({ code: 'invalid_response' })
    reply({ error: 'unauthorized' }, 401)
    await expect(listRequirementReferences('r')).rejects.toMatchObject({ status: 401 })
  })
})
