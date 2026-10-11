import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { I18nContext } from '@/i18n/context'
import { translate } from '@/i18n'
import type { Document } from '@/types/docs'
import type { RequirementDetail } from '@/types/requirements'
import type { PromptShortcut } from '@/types/promptShortcuts'
import { RequirementWorkflow } from './RequirementWorkflow'

function render(documents: Document[], child_count = 0, actions: {
  shortcuts?: PromptShortcut[]
  disabled?: boolean
  onLaunch?: (prompt: string) => void
  actionsError?: boolean
  onRetry?: () => void
} = {}) {
  return renderToStaticMarkup(<MemoryRouter><I18nContext value={{ locale: 'en-US', setLocale: () => undefined, t: (key, params) => translate('en-US', key, params) }}>
    <RequirementWorkflow requirement={{ documents, child_count } as RequirementDetail} onOpenDocument={() => undefined} {...actions} />
  </I18nContext></MemoryRouter>)
}
const doc = (id: string, status: Document['status'], archived_at: string | null = null) => ({
  id, kind: 'spec', status, archived_at, latest_revision: { title: id },
}) as Document

it('shows missing stages without claiming they are ready or complete', () => {
  const html = render([])
  expect(html.match(/role="img" aria-label="Not created" title="Not created"/g)).toHaveLength(3)
  expect(html).not.toContain('Reviewed')
})

describe('vertical workflow steps', () => {
  it('renders exactly three ordered steps with numbered empty indicators and two connectors', () => {
    const html = render([])
    const list = html.match(/<ol\b[^>]*>([\s\S]*?)<\/ol>/)?.[1] ?? ''
    expect(html.match(/<ol\b/g)).toHaveLength(1)
    expect(list.match(/<li\b/g)).toHaveLength(3)
    expect(list.match(/grid-cols-\[20px_minmax\(0,1fr\)\]/g)).toHaveLength(3)
    expect(list.match(/aria-hidden="true" class="absolute top-7 bottom-0/g)).toHaveLength(2)
    expect(list.match(/<span aria-hidden="true">[123]<\/span>/g)).toEqual([
      '<span aria-hidden="true">1</span>', '<span aria-hidden="true">2</span>', '<span aria-hidden="true">3</span>',
    ])
    expect(list.indexOf('>Specification<')).toBeLessThan(list.indexOf('>Plan<'))
    expect(list.indexOf('>Plan<')).toBeLessThan(list.indexOf('>Tasks<'))
  })

  it.each([
    { documents: [], status: 'Not created', color: 'empty' },
    { documents: [doc('draft', 'draft')], status: 'Needs review', color: 'review' },
    { documents: [doc('formal', 'formal'), doc('applied', 'applied')], status: 'Reviewed', color: 'reviewed' },
  ])('exposes $status through an accessible icon without visible status or count rows', ({ documents, status, color }) => {
    const html = render(documents)
    const indicator = html.match(/<span role="img"[^>]*>/)?.[0]
    expect(indicator).toContain(`aria-label="${status}"`)
    expect(indicator).toContain(`title="${status}"`)
    expect(indicator).toMatch(new RegExp(`text-workflow-${color}(?: |")`))
    const visibleText = html.replace(/<[^>]*>/g, '')
    expect(visibleText).not.toMatch(/Not created|Needs review|Reviewed|\d+ documents?/i)
  })
})

describe('clarification and task synchronization', () => {
  const shortcuts = [
    { id: 'clarify', key: 'c6m2q8v7pk4r9xan', resource_type: 'requirement', label: 'Clarify custom spec', prompt: 'Clarify current specification' },
    { id: 'sync', key: 's9pr4m6v2k8x5nca', resource_type: 'requirement', label: 'Sync custom tasks', prompt: 'Sync adopted task list' },
  ] as PromptShortcut[]
  const actions = { shortcuts, onLaunch: () => undefined }
  const taskDoc = (status: Document['status'], archived_at: string | null = null) => ({ ...doc('tasks', status, archived_at), kind: 'task' }) as Document
  const button = (html: string, label: string) => {
    const tag = html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0]
    expect(tag).toBeDefined()
    return tag!
  }

  it('hides follow-up actions and their prerequisites when empty', () => {
    const html = render([], 0, actions)
    expect(html).not.toContain('<button ')
    expect(html).not.toContain('Create or link a specification first.')
    expect(html).not.toContain('Adopt a task list before syncing tasks.')
  })

  it.each(['draft', 'formal', 'applied'] as const)('allows clarification with a non-archived %s specification', (status) => {
    const html = render([doc('spec', status)], 0, actions)
    expect(button(html, 'Specification: Clarify custom spec')).not.toContain('disabled=""')
    expect(html).toContain('/documents/spec')
  })

  it('does not allow clarification based on an archived specification or a plan', () => {
    const html = render([doc('archived', 'formal', '2026-10-01'), { ...doc('plan', 'formal'), kind: 'plan' }], 0, actions)
    expect(html).not.toContain('Specification: Clarify custom spec')
  })

  it('does not allow task sync while the task document is still a draft', () => {
    const html = render([taskDoc('draft')], 0, actions)
    expect(button(html, 'Tasks: Sync custom tasks')).toContain('disabled=""')
    expect(html).toContain('Adopt a task list before syncing tasks.')
    expect(html).toMatch(/<a\b[^>]*href="\/documents\/tasks"[^>]*>Tasks<\/a>/)
    const hint = 'Adopt a task list before syncing tasks.'
    const action = button(html, 'Tasks: Sync custom tasks')
    const hintId = action.match(/aria-describedby="([^"]+)"/)?.[1]
    expect(hintId).toBeDefined()
    expect(action).toContain(`title="${hint}"`)
    expect(html).toContain(`<span class="relative z-10 inline-flex shrink-0" title="${hint}"><button`)
    expect(html).toContain(`<span id="${hintId}" class="sr-only">${hint}</span>`)
  })

  it('keeps Plan as a document entry without follow-up actions', () => {
    const html = render([{ ...doc('plan', 'draft'), kind: 'plan' }], 0, actions)
    expect(html).toMatch(/<a\b[^>]*href="\/documents\/plan"[^>]*>Plan<\/a>/)
    expect(html).not.toContain('<button ')
  })

  it.each(['formal', 'applied'] as const)('allows task sync for an adopted %s task document', (status) => {
    const html = render([taskDoc(status)], 0, actions)
    expect(button(html, 'Tasks: Sync custom tasks')).not.toContain('disabled=""')
    expect(html).toContain('/documents/tasks')
  })

  it('does not allow task sync based on archived tasks or an adopted specification', () => {
    const html = render([taskDoc('formal', '2026-10-01'), doc('spec', 'formal')], 0, actions)
    expect(html).not.toContain('Tasks: Sync custom tasks')
  })

  it('keeps adopted task sync available while showing other candidates needing review', () => {
    const html = render([taskDoc('formal'), { ...taskDoc('draft'), id: 'candidate' }], 0, actions)
    expect(button(html, 'Tasks: Sync custom tasks')).not.toContain('disabled=""')
    expect(html).toContain('Needs review')
    expect(button(html, 'Tasks: Sync custom tasks')).toContain('title="Sync custom tasks"')
    expect(html).not.toContain('Adopt a task list before syncing tasks.')
    expect(html).not.toContain('after:inset-0')
    expect(html.match(/<a\b/g)).toHaveLength(2)
  })

  it('disables eligible follow-up actions while busy and hides them without a launcher', () => {
    const documents = [doc('spec', 'draft'), taskDoc('formal')]
    const html = render(documents, 0, { ...actions, disabled: true })
    expect(html.match(/disabled=""/g)).toHaveLength(2)
    const ids: string[] = []
    for (const label of ['Specification: Clarify custom spec', 'Tasks: Sync custom tasks']) {
      const action = button(html, label)
      const hintId = action.match(/aria-describedby="([^"]+)"/)?.[1]
      expect(hintId).toBeDefined()
      ids.push(hintId!)
      expect(action).toContain('title="Finish the current action or edit first."')
      expect(html).toContain(`<span id="${hintId}" class="sr-only">Finish the current action or edit first.</span>`)
    }
    expect(new Set(ids).size).toBe(2)
    expect(html.match(/<span class="relative z-10 inline-flex shrink-0" title="Finish the current action or edit first\."/g)).toHaveLength(2)
    expect(render(documents, 0, { shortcuts })).not.toContain('<button ')
  })

  it('keeps icon-only follow-up actions accessible and separate from document links', () => {
    const html = render([doc('spec', 'draft'), taskDoc('formal')], 0, actions)
    expect(button(html, 'Specification: Clarify custom spec')).toContain('title="Clarify custom spec"')
    expect(button(html, 'Tasks: Sync custom tasks')).toContain('title="Sync custom tasks"')
    for (const action of html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []) {
      const content = action.slice(action.indexOf('>') + 1)
      expect(content).not.toContain('Clarify custom spec')
      expect(content).not.toContain('Sync custom tasks')
      expect(content).toContain('<svg')
      expect(content).not.toContain('role="img"')
    }
    for (const link of html.match(/<a\b[^>]*>[\s\S]*?<\/a>/g) ?? []) {
      expect(link).not.toContain('<button ')
    }
  })

  it('does not fall back to labels or unrelated resource shortcuts', () => {
    const html = render([], 0, { ...actions, shortcuts: [
      { ...shortcuts[0], key: 'other' }, { ...shortcuts[1], resource_type: 'document' },
    ] })
    expect(html).not.toContain('<button ')
  })

  it('keeps shortcut loading errors recoverable inside the workflow', () => {
    const html = render([], 0, { onLaunch: actions.onLaunch, actionsError: true, onRetry: () => undefined })
    expect(html).toContain('role="alert"')
    expect(html).toContain('Could not load workflow actions.')
    expect(html).toContain('Reload requirement actions')
    expect(html).not.toContain('AI actions above')
  })
})

describe.each([
  { kind: 'spec', label: 'Specification' },
  { kind: 'plan', label: 'Plan' },
  { kind: 'task', label: 'Tasks' },
] as const)('$label document cards', ({ kind, label }) => {
  it.each(['draft', 'formal', 'applied'] as const)('uses the stage title for a single %s document without repeating its title', (status) => {
    const html = render([{ ...doc('A long document title', status), kind }])
    expect(html).toContain('href="/documents/A%20long%20document%20title"')
    expect(html).toContain('title="A long document title"')
    expect(html).toMatch(new RegExp(`<a\\b[^>]*>${label}</a>`))
    expect(html).not.toContain('<ul')
    expect(html).not.toContain('>A long document title<')
    expect(html.match(/after:inset-0/g)).toHaveLength(1)
    expect(html).toContain(status === 'draft' ? 'Needs review' : 'Reviewed')
    const link = html.match(/<a\b[^>]*>/)?.[0]
    expect(link).toContain('after:absolute after:inset-0')
    expect(html).toMatch(/<div class="relative flex[^>]*><span[^>]*><a\b/)
  })

  it('shows every candidate and does not let an adopted document hide a draft', () => {
    const html = render([doc('original', 'formal'), doc('candidate', 'draft'), doc('archived', 'formal', '2026-10-01')].map((document) => ({ ...document, kind })))
    expect(html).toContain('/documents/original')
    expect(html).toContain('/documents/candidate')
    expect(html).not.toContain('/documents/archived')
    expect(html).toContain('Needs review')
    expect(html).not.toContain('Reviewed')
    expect(html).not.toContain('after:inset-0')
    const links = html.match(/<a\b[^>]*>[\s\S]*?<\/a>/g) ?? []
    expect(links).toHaveLength(2)
    for (const [index, title] of ['original', 'candidate'].entries()) {
      expect(links[index]).toContain(`href="/documents/${title}"`)
      expect(links[index]).toContain(`>${title}</span>`)
      expect(links[index]).not.toMatch(/after:|absolute/)
    }
  })
})

it.each([0, 2])('shows adoption without footer instructions with %s child requirements', (childCount) => {
  const html = render([doc('accepted', 'formal')], childCount)
  expect(html).toContain('Reviewed')
  expect(html).not.toContain('detailed plans and tasks in child requirements')
  expect(html).not.toContain('Use the actions in each stage')
  expect(html).not.toMatch(/<p\b/)
  expect(html).not.toContain('Completed')
})

describe('analyze action', () => {
  const shortcut = { id: 'analyze', key: 'a4nv7c2m9q5k8xpr', resource_type: 'requirement', label: 'Custom check', prompt: 'Current backend analysis prompt' } as PromptShortcut
  const actions = { shortcuts: [shortcut], onLaunch: () => undefined }

  it.each([true, false])('keeps Analyze standalone, unnumbered, and its description in a title (action: %s)', (withAction) => {
    const html = render([], 0, withAction ? actions : {})
    const list = html.match(/<ol\b[^>]*>[\s\S]*?<\/ol>/)?.[0]
    expect(list).toBeDefined()
    expect(list).not.toContain('Analyze')
    const standalone = html.slice(html.indexOf('</ol>') + '</ol>'.length)
    expect(standalone).toContain('>Analyze</')
    expect(standalone).toContain('title="Check document consistency with AI"')
    expect(standalone).not.toMatch(/<li\b|role="img"|>[1-4]</)
    expect(standalone.replace(/<[^>]*>/g, '')).toBe('Analyze')
  })

  it.each(['draft', 'formal', 'applied'] as const)('offers a repeatable action with %s documents, without an output status', (status) => {
    const html = render([doc('spec', status)], 0, actions)
    const button = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/)?.[0]
    expect(button).toContain('aria-label="Analyze: Custom check"')
    expect(button).toContain('Check document consistency with AI')
    expect(button).not.toMatch(/Not created|Reviewed|Needs review|href=|disabled=/)
  })

  it('does not require all document stages or adopted documents', () => {
    expect(render([], 0, actions)).toContain('aria-label="Analyze: Custom check"')
  })

  it('disables analysis while busy or editing', () => {
    expect(render([], 0, { ...actions, disabled: true })).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Analyze: Custom check"[^>]*title="Finish the current action or edit first\."/)
  })

  it('does not guess presets or expose an action without a launcher', () => {
    expect(render([], 0, { shortcuts: [shortcut] })).not.toContain('<button ')
    for (const other of [{ ...shortcut, key: 'other' }, { ...shortcut, resource_type: 'document' } as PromptShortcut]) {
      expect(render([], 0, { ...actions, shortcuts: [other] })).not.toContain('<button ')
    }
  })
})

describe('empty stage AI actions', () => {
  const shortcuts = Object.entries({ spec: 'q3xv5na2kh7up4zd', plan: 'd7kw3n5p2r8v6xac', task: 't8vn4c6x2m5q7pka' }).map(([kind, key]) => ({
    id: key, key, resource_type: 'requirement', label: `Custom ${kind}`, prompt: `Current ${kind} prompt`,
  }) as PromptShortcut)
  const actions = { shortcuts, onLaunch: () => undefined }

  it('binds the three empty stages by preset key, using editable labels', () => {
    const html = render([], 0, { ...actions, shortcuts: [...shortcuts].reverse() })
    expect(html.match(/<button /g)).toHaveLength(3)
    expect(html).toContain('aria-label="Specification: Custom spec"')
    expect(html).toContain('aria-label="Plan: Custom plan"')
    expect(html).toContain('aria-label="Tasks: Custom task"')
  })

  it('keeps action descriptions accessible without rendering an extra action row', () => {
    const html = render([], 0, actions)
    const buttons = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []
    expect(buttons).toHaveLength(3)
    expect(html.match(/role="img" aria-label="Not created"/g)).toHaveLength(3)
    for (const button of buttons) {
      const content = button.slice(button.indexOf('>') + 1)
      expect(content).not.toContain('Not created')
      expect(content).not.toContain('role="img"')
      expect(content).not.toContain('Custom ')
      expect(content).not.toContain('<svg')
    }
  })

  it('keeps draft and adopted documents as links without generation actions for their stages', () => {
    const html = render([doc('spec', 'draft'), { ...doc('plan', 'formal'), kind: 'plan' }], 0, actions)
    expect(html.match(/<button /g)).toHaveLength(1)
    expect(html).not.toContain('Specification: Custom spec')
    expect(html).not.toContain('Plan: Custom plan')
    expect(html).toContain('/documents/spec')
    expect(html).toContain('/documents/plan')
  })

  it('allows generation when only archived documents exist', () => {
    expect(render([doc('archived', 'formal', '2026-10-01')], 0, actions)).toContain('Specification: Custom spec')
  })

  it('does not guess missing presets from labels or use shortcuts for other resources', () => {
    const html = render([], 0, { ...actions, shortcuts: [
      { ...shortcuts[0], key: 'unrelated', label: '明确需求' },
      { ...shortcuts[1], resource_type: 'document' },
    ] })
    expect(html).not.toContain('<button ')
  })

  it('does not offer generation without write access or a conversation launcher', () => {
    expect(render([], 0, { shortcuts })).not.toContain('<button ')
  })

  it('disables all generation actions while busy or editing', () => {
    const html = render([], 0, { ...actions, disabled: true })
    const buttons = html.match(/<button\b[^>]*>/g) ?? []
    expect(buttons).toHaveLength(3)
    for (const button of buttons) {
      expect(button).toContain('disabled=""')
      expect(button).toContain('title="Finish the current action or edit first."')
    }
  })
})
