import { describe, expect, it } from 'vitest'
import { approved, cellId, complete, hasIndependentActions, knownKeys, operations, project, protocolName, retired, sameKeys, selection } from './permissions'

describe('r8.8 permission sets', () => {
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
    expect(knownKeys.size).toBe(114)
    expect(approved.flatMap(c => [...c.capability_keys])).toHaveLength(114)
    expect(approved).toHaveLength(53)
    expect(operations.map(op => approved.filter(c => c.operation === op).length)).toEqual([23, 13, 10, 7])
    expect(operations.map(op => approved.filter(c => c.operation === op).flatMap(c => [...c.capability_keys]).length)).toEqual([48, 32, 19, 15])
    const retiredSkillKeys = [
      'tool:skill-list',
      'tool:skill-show',
      'tool:skill-create',
      'tool:skill-export',
      'tool:skill-bind_label',
      'tool:skill-unbind_label',
      'resource_template:rinto://skill/{id}',
      'prompt:prepare_skill',
    ]
    expect(retired).toEqual([
      'tool:document-list_labels',
      'tool:document-list_label_candidates',
      'tool:reference-resolve',
      'tool:fact-list_candidates',
      'tool:habit-list_candidates',
      ...retiredSkillKeys,
    ])
    for (const key of retiredSkillKeys) expect(knownKeys.has(key)).toBe(false)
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
    for (const cell of approved.filter(c => !hasIndependentActions(c))) {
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
    expect([total, partial]).toEqual([870, 776])
  })

  it('preserves grants across old completion and grants each new action by its exact key', () => {
    const old = ['tool:document-bind_label', 'tool:draft_book-show_document', 'tool:case-bind_label']
    const newKeys = approved.filter(cell => cell.resource === 'document_label' || cell.resource === 'draft_book_directory' ||
      cell.resource.endsWith('_document_label')).flatMap(cell => [...cell.capability_keys])
    expect(newKeys).toHaveLength(12)
    expect(complete(old, approved).some(key => newKeys.includes(key as typeof newKeys[number]))).toBe(false)
    const bind = 'permission:case-document_label_bind'
    const unbind = 'permission:case-document_label_unbind'
    expect(selection(old, approved, new Set(['case_document_label:bind']))).toEqual(old)
    expect(selection(old, approved, new Set([bind]))).toEqual([...old, bind])
    expect(selection([...old, bind], approved, new Set([bind, unbind]))).toEqual([...old, unbind])
    expect(complete([bind], approved)).toEqual([bind, unbind])
    expect(project([...old, bind], [...old, unbind], approved).rows.find(row => row.id === 'case_document_label:bind'))
      .toMatchObject({ current: [unbind], removed: [bind], added: [unbind] })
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

  it('retains exact mixed-family grants without preselecting or filling either family', () => {
    const held = ['tool:draft_book-show_document', 'tool:case-void']
    const unedited = selection(held, approved, new Set())
    expect(unedited).toEqual(held)
    const shown = project(held, unedited, approved)
    expect(shown.changed).toBe(false)
    expect(shown.rows.flatMap(row => row.current)).toEqual(held)
    expect(selection(held, approved, new Set(['draft_book_history:read']))).toEqual([
      ...held, 'tool:draft_book-list_revisions', 'tool:draft_book-get_revision',
    ])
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
