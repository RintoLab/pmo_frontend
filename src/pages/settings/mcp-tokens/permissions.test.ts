import { describe, expect, it } from 'vitest'
import { approved, cellId, complete, knownKeys, operations, project, protocolName, retired, sameKeys, selection } from './permissions'

describe('r8.6 permission sets', () => {
  it('keeps requirement body history and discussion grants independent of existing keys', () => {
    const original = ['tool:requirement_update', 'resource_template:rinto://requirement/{id}']
    expect(selection(original, approved, new Set())).toEqual(original)
    expect(selection(original, approved, new Set(['requirement_annotation:write']))).toEqual([
      ...original, 'tool:requirement-create_annotation', 'tool:requirement-reply_annotation',
    ])
    expect(selection(original, approved, new Set(['requirement_history:read']))).toEqual([
      ...original, 'tool:requirement-list_revisions', 'tool:requirement-get_revision',
    ])
  })
  it('keeps draft book history, discussion read, and discussion write in distinct cells', () => {
    expect(approved.filter(c => c.resource === 'draft_book_history' || c.resource === 'draft_book_annotation')).toEqual([
      { resource: 'draft_book_history', operation: 'read', capability_keys: ['tool:draft_book-list_revisions', 'tool:draft_book-get_revision'] },
      { resource: 'draft_book_annotation', operation: 'read', capability_keys: ['tool:draft_book-list_annotations'] },
      { resource: 'draft_book_annotation', operation: 'write', capability_keys: ['tool:draft_book-create_annotation', 'tool:draft_book-reply_annotation'] },
    ])
    const ordinary = ['tool:draft_book-show_document']
    const oldRow = project(ordinary, complete(ordinary, approved), approved).rows
    expect(oldRow.filter(c => c.resource === 'draft_book_history' || c.resource === 'draft_book_annotation').every(c => !c.original.length && !c.current.length)).toBe(true)
    expect(selection(['tool:draft_book-list_revisions'], approved, new Set(['draft_book_annotation:write']))).toEqual([
      'tool:draft_book-list_revisions', 'tool:draft_book-create_annotation', 'tool:draft_book-reply_annotation',
    ])
    expect(complete(ordinary, approved)).not.toContain('tool:business-search')
  })

  it('covers the approved directory once', () => {
    expect(knownKeys.size).toBe(94)
    expect(approved.flatMap(c => [...c.capability_keys])).toHaveLength(94)
    expect(approved).toHaveLength(46)
    expect(operations.map(op => approved.filter(c => c.operation === op).length)).toEqual([21, 13, 5, 7])
    expect(operations.map(op => approved.filter(c => c.operation === op).flatMap(c => [...c.capability_keys]).length)).toEqual([44, 27, 9, 14])
    expect(retired).toEqual(['tool:document-list_labels', 'tool:document-list_label_candidates', 'tool:reference-resolve', 'tool:fact-list_candidates', 'tool:habit-list_candidates'])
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

  it('preserves all 758 subsets on reversal and only fills occupied cells', () => {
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
    expect([total, partial]).toEqual([758, 666])
  })

  it('separates typed discussion and unified search from other grant cells', () => {
    expect(selection(['tool:fact-show'], approved, new Set(['habit_annotation:write', 'business_search:read']))).toEqual([
      'tool:fact-show', 'tool:habit-create_annotation', 'tool:habit-reply_annotation', 'tool:business-search',
    ])
    expect(complete(['tool:business-search'], approved)).toEqual(['tool:business-search'])
    expect(knownKeys.has('tool:fact-list_candidates')).toBe(false)
    expect(knownKeys.has('tool:habit-list_candidates')).toBe(false)
  })

  it('derives creation warnings from final membership, not visible changes', () => {
    const edit = ['tool:requirement_update']
    const all = complete(edit, approved)
    expect(project(edit, all, approved).createRisk).toBe('added')
    expect(project(all, [...all, 'tool:label-list'], approved).createRisk).toBe('retained')
    expect(project(all, [], approved).createRisk).toBeNull()
  })
})
