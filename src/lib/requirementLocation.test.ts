import { describe, expect, it } from 'vitest'
import { requirementHomeLocation } from './requirementLocation'

describe('requirementHomeLocation', () => {
  it('redirects the old list to the homepage requirements view', () => {
    expect(requirementHomeLocation('')).toEqual({ pathname: '/', search: '?view=requirements', hash: '' })
  })

  it('preserves filters, detail links, encoded search text and hash', () => {
    const params = new URLSearchParams({ project: 'wbs-trial', status: 'draft', q: '需求 & 标签', requirement: 'r1' })
    const destination = requirementHomeLocation(`?${params}`, '#details')
    expect(destination.pathname).toBe('/')
    expect(destination.hash).toBe('#details')
    expect(Object.fromEntries(new URLSearchParams(destination.search))).toEqual({
      ...Object.fromEntries(params), view: 'requirements',
    })
  })

  it.each(['', 'board', 'gantt'])('selects requirements even with a task and legacy view %s', (view) => {
    const destination = requirementHomeLocation(`?view=${view}&task=t1`)
    const params = new URLSearchParams(destination.search)
    expect(params.get('view')).toBe('requirements')
    expect(params.get('task')).toBe('t1')
  })
})
