import { describe, expect, it } from 'vitest'
import { approved, cellId, complete, knownKeys, operations, project, protocolName, retired, sameKeys, selection } from './permissions'

describe('r8.4 permission sets', () => {
  it('covers the approved directory once', () => {
    expect(knownKeys.size).toBe(95)
    expect(approved.flatMap(c => [...c.capability_keys])).toHaveLength(95)
    expect(approved).toHaveLength(39)
    expect(operations.map(op => approved.filter(c => c.operation === op).length)).toEqual([15, 10, 6, 8])
    expect(operations.map(op => approved.filter(c => c.operation === op).flatMap(c => [...c.capability_keys]).length)).toEqual([43, 25, 11, 16])
    expect(retired).toEqual(['tool:document-list_labels', 'tool:document-list_label_candidates', 'tool:reference-resolve'])
    expect(knownKeys.has('tool:link-convert')).toBe(true)
    expect(knownKeys.has('tool:reference-resolve')).toBe(false)
    expect(approved.find(c => c.resource === 'reference')).toEqual({
      resource: 'reference',
      operation: 'special',
      capability_keys: ['tool:link-convert'],
    })
    expect(protocolName('tool:link-convert')).toBe('link-convert')
    expect(complete(['tool:document-show'], approved)).not.toContain('tool:link-convert')
    expect(complete([], approved)).toEqual([])
    const held = ['tool:document-show', 'tool:document-update_content']
    for (const key of ['tool:document-list_categories', 'tool:document-set_category', 'tool:document-list_revisions', 'tool:document-search']) {
      expect(complete(held, approved)).not.toContain(key)
      expect(complete([key], approved)).toEqual([key])
    }
    expect(sameKeys(['a', 'b'], ['a', 'a'])).toBe(false)
    expect(sameKeys(['a', 'b'], ['a', 'c'])).toBe(false)
  })

  it('preserves all ordinary subsets on reversal and only fills occupied cells', () => {
    let total = 0
    let partial = 0
    for (const cell of approved.filter(c => cellId(c) !== 'case:special')) {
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
    expect([total, partial]).toEqual([872, 796])
  })

  it('selects Case marks independently without deriving a permanent delete grant', () => {
    const mark = 'tool:case-void'
    const clear = 'tool:case-unvoid'
    expect(protocolName('resource_template:rinto://case/{id}')).toBe('Case')
    expect(knownKeys.has('tool:case-delete')).toBe(false)
    expect(selection([], approved, new Set(['case:special']))).toEqual([])
    expect(selection([], approved, new Set([mark]))).toEqual([mark])
    expect(selection([mark], approved, new Set([mark, clear]))).toEqual([clear])
    expect(selection([mark, clear], approved, new Set([mark]))).toEqual([clear])
    const row = project([mark], [clear], approved).rows.find(row => row.id === 'case:special')
    expect(row).toMatchObject({ added: [clear], removed: [mark], current: [clear] })
    expect(complete([mark], approved)).toEqual([mark, clear])
    expect(complete(['tool:fact-show'], approved)).not.toContain(mark)
  })

  it('derives creation warnings from final membership, not visible changes', () => {
    const edit = ['tool:requirement_update']
    const all = complete(edit, approved)
    expect(project(edit, all, approved).createRisk).toBe('added')
    expect(project(all, [...all, 'tool:label-list'], approved).createRisk).toBe('retained')
    expect(project(all, [], approved).createRisk).toBeNull()
  })
})
