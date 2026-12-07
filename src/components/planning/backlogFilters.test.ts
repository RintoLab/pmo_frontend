import { afterEach, expect, it, vi } from 'vitest'
import { backlogFilters, loadBacklogFilters } from './backlogFilters'

afterEach(() => vi.unstubAllGlobals())

it('migrates a legacy tab without clearing other conditions, label order or sort', () => {
  const saved = new Map([['rinto.planning.backlog.v1', 'name=Release&status=waiting_analysis&priority=3&label=a&label=b&match=all&sort=created']])
  vi.stubGlobal('sessionStorage', { getItem: saved.get.bind(saved), setItem: saved.set.bind(saved) })
  const params = loadBacklogFilters()
  expect(saved.get('rinto.planning.backlog.v1')).toBe('name=Release&priority=3&label=a&label=b&match=all&sort=created')
  expect(backlogFilters(params)).toEqual({ filters: { name: 'Release', priority: 3, labelIds: ['a', 'b'], match: 'all' }, sort: 'created', filtered: true })
})

it('never treats status or sort alone as a Planning search', () => {
  const { filtered, filters } = backlogFilters(new URLSearchParams('status=waiting_analysis&sort=created'))
  expect(filters).not.toHaveProperty('status')
  expect(filtered).toBe(false)
})
