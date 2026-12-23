// Independent allowlist for r8.7. Validate the server's cells before displaying
// their meaning; never infer membership from a protocol name or description.
export const mappingVersion = 'r8.7'
export const resources = ['document', 'document_category', 'document_history', 'document_search', 'annotation', 'requirement', 'requirement_history', 'requirement_annotation', 'draft_book', 'draft_book_history', 'draft_book_annotation', 'fact', 'fact_annotation', 'habit', 'habit_annotation', 'business_search', 'case', 'skill', 'label', 'property', 'attachment', 'reference', 'planning'] as const
export const operations = ['read', 'write', 'bind', 'special'] as const
export type Resource = typeof resources[number]
export type Operation = typeof operations[number]
export interface Cell {
  resource: Resource
  operation: Operation
  capability_keys: readonly string[]
}

export const approved = [
  { resource: 'document', operation: 'read', capability_keys: ['tool:document-list', 'tool:document-show', 'tool:document-get_content', 'tool:document-list_proposals', 'tool:document-get_proposal', 'tool:document-list_backlinks', 'resource_template:rinto://document/{id}', 'resource_template:rinto://block/{id}', 'resource_template:rinto://proposal/{id}'] },
  { resource: 'document', operation: 'write', capability_keys: ['tool:document-create', 'tool:document-update_content'] },
  { resource: 'document', operation: 'bind', capability_keys: ['tool:document-bind_label', 'tool:document-unbind_label'] },
  { resource: 'document', operation: 'special', capability_keys: ['tool:document-classify', 'tool:document-pin_proposal'] },
  { resource: 'document_category', operation: 'read', capability_keys: ['tool:document-list_categories'] },
  { resource: 'document_category', operation: 'bind', capability_keys: ['tool:document-set_category'] },
  { resource: 'document_history', operation: 'read', capability_keys: ['tool:document-list_revisions'] },
  { resource: 'document_search', operation: 'read', capability_keys: ['tool:document-search'] },
  { resource: 'annotation', operation: 'read', capability_keys: ['tool:document-list_annotations', 'tool:document-get_annotation', 'resource_template:rinto://annotation/{id}'] },
  { resource: 'annotation', operation: 'write', capability_keys: ['tool:document-create_annotation', 'tool:document-reply_annotation'] },
  { resource: 'requirement', operation: 'read', capability_keys: ['tool:requirement_list', 'resource_template:rinto://requirement/{id}'] },
  { resource: 'requirement', operation: 'write', capability_keys: ['tool:requirement_create', 'tool:requirement_update'] },
  { resource: 'requirement', operation: 'special', capability_keys: ['tool:requirement_transition', 'tool:requirement_set_estimate', 'tool:requirement-schedule', 'tool:bind_requirement_issue'] },
  { resource: 'requirement_history', operation: 'read', capability_keys: ['tool:requirement-list_revisions', 'tool:requirement-get_revision'] },
  { resource: 'requirement_annotation', operation: 'read', capability_keys: ['tool:requirement-list_annotations'] },
  { resource: 'requirement_annotation', operation: 'write', capability_keys: ['tool:requirement-create_annotation', 'tool:requirement-reply_annotation'] },
  { resource: 'draft_book', operation: 'read', capability_keys: ['tool:draft_book-list', 'resource_template:rinto://draft_book/{id}', 'tool:draft_book-show_document'] },
  { resource: 'draft_book', operation: 'write', capability_keys: ['tool:draft_book-create', 'tool:draft_book-update', 'tool:draft_book-document_create', 'tool:draft_book-document_update', 'tool:draft_book-prototype_create', 'tool:draft_book-prototype_append_files'] },
  { resource: 'draft_book', operation: 'special', capability_keys: ['tool:draft_book-archive', 'tool:draft_book-restore'] },
  { resource: 'draft_book_history', operation: 'read', capability_keys: ['tool:draft_book-list_revisions', 'tool:draft_book-get_revision'] },
  { resource: 'draft_book_annotation', operation: 'read', capability_keys: ['tool:draft_book-list_annotations'] },
  { resource: 'draft_book_annotation', operation: 'write', capability_keys: ['tool:draft_book-create_annotation', 'tool:draft_book-reply_annotation'] },
  { resource: 'fact', operation: 'read', capability_keys: ['tool:fact-list', 'tool:fact-show', 'resource_template:rinto://fact/{id}'] },
  { resource: 'fact', operation: 'write', capability_keys: ['tool:fact-register', 'tool:fact-propose_correction'] },
  { resource: 'fact', operation: 'bind', capability_keys: ['tool:fact-bind_label', 'tool:fact-unbind_label'] },
  { resource: 'fact', operation: 'special', capability_keys: ['tool:fact-confirm', 'tool:fact-reject'] },
  { resource: 'fact_annotation', operation: 'read', capability_keys: ['tool:fact-list_annotations'] },
  { resource: 'fact_annotation', operation: 'write', capability_keys: ['tool:fact-create_annotation', 'tool:fact-reply_annotation'] },
  { resource: 'habit', operation: 'read', capability_keys: ['tool:habit-list', 'tool:habit-show', 'resource_template:rinto://habit/{id}'] },
  { resource: 'habit', operation: 'write', capability_keys: ['tool:habit-register', 'tool:habit-propose_correction'] },
  { resource: 'habit', operation: 'bind', capability_keys: ['tool:habit-bind_label', 'tool:habit-unbind_label'] },
  { resource: 'habit', operation: 'special', capability_keys: ['tool:habit-confirm', 'tool:habit-reject'] },
  { resource: 'habit_annotation', operation: 'read', capability_keys: ['tool:habit-list_annotations'] },
  { resource: 'habit_annotation', operation: 'write', capability_keys: ['tool:habit-create_annotation', 'tool:habit-reply_annotation'] },
  { resource: 'business_search', operation: 'read', capability_keys: ['tool:business-search'] },
  { resource: 'case', operation: 'read', capability_keys: ['tool:case-list', 'tool:case-search', 'tool:case-show', 'tool:case-list_revisions', 'tool:case-get_revision', 'resource_template:rinto://case/{id}'] },
  { resource: 'case', operation: 'write', capability_keys: ['tool:case-register', 'tool:case-update', 'tool:case-link_fact', 'tool:case-unlink_fact', 'tool:case-link_habit', 'tool:case-unlink_habit'] },
  { resource: 'case', operation: 'bind', capability_keys: ['tool:case-bind_label', 'tool:case-unbind_label'] },
  { resource: 'case', operation: 'special', capability_keys: ['tool:case-void', 'tool:case-unvoid'] },
  { resource: 'skill', operation: 'read', capability_keys: ['tool:skill-list', 'tool:skill-show', 'resource_template:rinto://skill/{id}', 'prompt:prepare_skill'] },
  { resource: 'skill', operation: 'write', capability_keys: ['tool:skill-create'] },
  { resource: 'skill', operation: 'bind', capability_keys: ['tool:skill-bind_label', 'tool:skill-unbind_label'] },
  { resource: 'skill', operation: 'special', capability_keys: ['tool:skill-export'] },
  { resource: 'label', operation: 'read', capability_keys: ['tool:label-list'] },
  { resource: 'property', operation: 'read', capability_keys: ['tool:property-list'] },
  { resource: 'property', operation: 'write', capability_keys: ['tool:property-write'] },
  { resource: 'attachment', operation: 'read', capability_keys: ['tool:attachment_download_url'] },
  { resource: 'attachment', operation: 'write', capability_keys: ['tool:attachment-prepare_upload'] },
  { resource: 'reference', operation: 'special', capability_keys: ['tool:link-convert'] },
  { resource: 'planning', operation: 'read', capability_keys: ['tool:planning-calibration', 'prompt:planning-estimate_requirement'] },
] as const satisfies readonly Cell[]

export type Action = typeof approved[number]['capability_keys'][number]
export const retired = ['tool:document-list_labels', 'tool:document-list_label_candidates', 'tool:reference-resolve', 'tool:fact-list_candidates', 'tool:habit-list_candidates'] as const
export const knownKeys = new Set<string>(approved.flatMap(c => [...c.capability_keys]))

const protocolNames: Partial<Record<Action, string>> = {
  'tool:attachment_download_url': 'attachment-get_download_url',
  'tool:bind_requirement_issue': 'requirement-bind_multica_issue',
  'tool:requirement_list': 'requirement-list',
  'tool:requirement_create': 'requirement-create',
  'tool:requirement_update': 'requirement-update',
  'tool:requirement_transition': 'requirement-transition',
  'tool:requirement_set_estimate': 'requirement-set_estimate',
  // The URI identifies the template key, not its published MCP name.
  'resource_template:rinto://requirement/{id}': 'Requirement',
  'resource_template:rinto://draft_book/{id}': 'Draft book',
  'resource_template:rinto://document/{id}': 'Document',
  'resource_template:rinto://block/{id}': 'Block',
  'resource_template:rinto://annotation/{id}': 'Annotation',
  'resource_template:rinto://proposal/{id}': 'Proposal',
  'resource_template:rinto://fact/{id}': 'Fact',
  'resource_template:rinto://habit/{id}': 'Habit',
  'resource_template:rinto://case/{id}': 'Case',
  'resource_template:rinto://skill/{id}': 'Skill',
  'prompt:prepare_skill': 'skill-prepare',
  'prompt:planning-estimate_requirement': 'requirement-estimate',
}

export function isAction(key: string): key is Action {
  return knownKeys.has(key)
}

export function protocolName(key: Action) {
  return protocolNames[key] ?? key.slice(key.indexOf(':') + 1)
}

export function sameKeys(a: readonly string[], b: readonly string[]) {
  const expected = new Set(a)
  return a.length === b.length && expected.size === a.length && new Set(b).size === b.length && b.every(k => expected.has(k))
}

export function cellId(cell: Pick<Cell, 'resource' | 'operation'>) {
  return cell.resource + ':' + cell.operation
}

export function isCaseSpecial(cell: Cell) {
  return cell.resource === 'case' && cell.operation === 'special'
}

export function selection(base: readonly string[], cells: readonly Cell[], changed: ReadonlySet<string>) {
  const keys = new Set(base)
  for (const cell of cells) {
    if (isCaseSpecial(cell)) {
      for (const key of cell.capability_keys) {
        if (changed.has(key) && !keys.delete(key)) keys.add(key)
      }
      continue
    }
    if (!changed.has(cellId(cell))) continue
    const close = cell.capability_keys.some(k => keys.has(k))
    for (const k of cell.capability_keys) {
      if (close) keys.delete(k)
      else keys.add(k)
    }
  }
  return [...keys]
}

export function complete(base: readonly string[], cells: readonly Cell[]) {
  const keys = new Set(base)
  for (const { capability_keys } of cells) {
    if (capability_keys.some(k => keys.has(k))) {
      for (const k of capability_keys) keys.add(k)
    }
  }
  return [...keys]
}

export function project(base: readonly string[], target: readonly string[], cells: readonly Cell[]) {
  const held = new Set(base)
  const next = new Set(target)
  const rows = cells.map(cell => {
    const original = cell.capability_keys.filter(k => held.has(k))
    const missing = cell.capability_keys.filter(k => !held.has(k))
    const current = cell.capability_keys.filter(k => next.has(k))
    return {
      ...cell, id: cellId(cell), original, current, missing,
      partial: original.length > 0 && missing.length > 0,
      added: missing.filter(k => next.has(k)), removed: original.filter(k => !next.has(k)),
    }
  })
  const create = 'tool:requirement_create'
  return {
    rows, unclassified: base.filter(k => !knownKeys.has(k)),
    createRisk: !next.has(create) ? null : held.has(create) ? 'retained' : 'added',
    changed: !sameKeys(base, target),
  }
}
export type Projection = ReturnType<typeof project>
