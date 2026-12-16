import { describe, expect, it } from 'vitest'
import { approved, cellId, complete, knownKeys, operations, project, sameKeys, selection } from './permissions'

describe('R8 permission sets', () => {
  it('covers the approved directory once', () => {
    expect(knownKeys.size).toBe(75)
    expect(approved.flatMap(c => [...c.capability_keys])).toHaveLength(75)
    expect(approved).toHaveLength(31)
    expect(operations.map(op => approved.filter(c => c.operation === op).flatMap(c => [...c.capability_keys]).length)).toEqual([35, 19, 8, 13])
    expect(sameKeys(['a', 'b'], ['a', 'a'])).toBe(false)
    expect(sameKeys(['a', 'b'], ['a', 'c'])).toBe(false)
  })

  it('preserves all 732 subsets on reversal and only fills occupied cells', () => {
    let total = 0
    let partial = 0
    for (const cell of approved) {
      const keys = cell.capability_keys
      const other = cell.resource === 'label' ? 'tool:property-list' : 'tool:label-list'
      for (let mask = 0; mask < 2 ** keys.length; mask++) {
        total++
        const held = keys.filter((_, i) => mask & (1 << i))
        const base = [...held, 'tool:future', other]
        const toggles = new Set([cellId(cell)])
        const next = selection(base, approved, toggles)
        expect(next).toEqual(['tool:future', other, ...(mask ? [] : keys)])
        const state = project(base, next, approved).rows.find(c => c.id === cellId(cell))!
        if (state.partial) partial++
        expect(state.original).toEqual(held)
        expect(state.missing.length).toBe(keys.length - held.length)
        toggles.add(other === 'tool:label-list' ? 'label:read' : 'property:read')
        toggles.delete(cellId(cell))
        expect(selection(base, approved, toggles)).toEqual([...held, 'tool:future'])
        const result = complete(base, approved)
        expect(new Set(result)).toEqual(new Set([...(mask ? keys : []), 'tool:future', other]))
        expect(complete(result, approved)).toEqual(result)
      }
    }
    expect([total, partial]).toEqual([732, 670])
  })

  it('derives creation warnings from final membership, not visible changes', () => {
    const edit = ['tool:requirement_update']
    const all = complete(edit, approved)
    expect(project(edit, all, approved).createRisk).toBe('added')
    expect(project(all, [...all, 'tool:label-list'], approved).createRisk).toBe('retained')
    expect(project(all, [], approved).createRisk).toBeNull()
  })
})
