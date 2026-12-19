import { describe, expect, it } from 'vitest'
import { approved, cellId, complete, knownKeys, operations, project, sameKeys, selection } from './permissions'

describe('R8.2 permission sets', () => {
  it('covers the approved directory once with 34 cells, 93 keys, and zero case delete keys', () => {
    expect(knownKeys.size).toBe(93)
    expect(approved.flatMap(c => [...c.capability_keys])).toHaveLength(93)
    expect(approved).toHaveLength(34)
    expect(operations.map(op => approved.filter(c => c.operation === op).flatMap(c => [...c.capability_keys]).length)).toEqual([41, 29, 10, 13])
    expect(approved.filter(c => c.resource === 'case').map(c => [c.operation, c.capability_keys.length])).toEqual([
      ['read', 6], ['write', 10], ['bind', 2],
    ])
    expect([...knownKeys].some(k => /case.*delete/i.test(k))).toBe(false)
    expect(sameKeys(['a', 'b'], ['a', 'a'])).toBe(false)
    expect(sameKeys(['a', 'b'], ['a', 'c'])).toBe(false)
  })

  it('preserves all 1,824 subsets on reversal and only fills occupied cells', () => {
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
    expect([total, partial]).toEqual([1824, 1756])
  })

  it('derives creation and case write/context warnings from final membership and grants zero case keys to legacy tokens', () => {
    const edit = ['tool:requirement_update']
    const all = complete(edit, approved)
    expect(project(edit, all, approved).createRisk).toBe('added')
    expect(project(all, [...all, 'tool:label-list'], approved).createRisk).toBe('retained')
    expect(project(all, [], approved).createRisk).toBeNull()
    expect(all.some(k => k.includes('case'))).toBe(false)

    const partialCaseWrite = ['tool:case-register']
    const completedCaseWrite = complete(partialCaseWrite, approved)
    expect(completedCaseWrite).toContain('tool:case-update')
    expect(completedCaseWrite).toContain('tool:case-void')
    expect(completedCaseWrite).toContain('tool:case-unvoid')
    expect(project(partialCaseWrite, completedCaseWrite, approved).caseWriteRisk).toBe('added')
    expect(project(completedCaseWrite, completedCaseWrite, approved).caseWriteRisk).toBe('retained')
    expect(project([], ['tool:case-context'], approved).caseContextRisk).toBe(true)
    expect(project([], ['tool:case-list'], approved).caseContextRisk).toBe(false)
  })
})
