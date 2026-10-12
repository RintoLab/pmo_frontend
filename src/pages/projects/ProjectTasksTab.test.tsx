import type { ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/errors'
import type { TaskCardDetail } from '@/components/board/TaskCardDetail'
import type { AsyncState } from '@/hooks/useAsync'
import { translate, type LocaleId } from '@/i18n'
import { I18nContext } from '@/i18n/context'
import type { Project } from '@/types/api'
import type { Requirement } from '@/types/requirements'
import type { Task } from '@/types/tasks'
import { ProjectTasksTab } from './ProjectTasksTab'

const mocks = vi.hoisted(() => ({
  useAsync: vi.fn(),
  detail: vi.fn(),
  openRequirement: vi.fn(),
  changed: vi.fn(),
  reload: vi.fn(),
}))

vi.mock('@/hooks/useAsync', () => ({ useAsync: mocks.useAsync }))
vi.mock('@/hooks/RequirementCardsContext', () => ({
  useRequirementCards: () => ({ open: mocks.openRequirement, changed: mocks.changed, revision: 0 }),
}))
vi.mock('@/components/board/TaskCardDetail', () => ({
  TaskCardDetail: (props: ComponentProps<typeof TaskCardDetail>) => {
    mocks.detail(props)
    return null
  },
}))

const project: Project = {
  id: 'p1', name: 'Project Atlas', slug: 'atlas', description: '', status: 'active',
  inserted_at: null, updated_at: null,
  repos: [{ id: 'repo-1', project_id: 'p1', name: 'Frontend repository', git_url: '',
    credential_id: null, last_synced_at: null, last_sync_error: null, inserted_at: null, updated_at: null }],
}

function requirement(id: string, overrides: Partial<Requirement> = {}): Requirement {
  return {
    id, project_id: 'p1', parent_id: null, child_count: 0, priority: 3,
    title: `Requirement ${id}`, description: '', status: 'active', stage: null, archived_at: null,
    inserted_at: '', updated_at: '',
    workload: { task_count: 0, remaining_task_count: 0, unplanned_requirement_count: 1,
      estimate: { total: null, remaining: null, unestimated_tasks: 0, unestimated_tasks_remaining: 0 } },
    ...overrides,
  }
}

function task(id: string, requirement_id: string, overrides: Partial<Task> = {}): Task {
  return {
    id, requirement_id, project_id: 'p1', repo_id: 'repo-1', document_id: null,
    title: `Task ${id}`, description: null, status: 'open', assignee_id: null,
    estimate: null, difficulty: null, actual_minutes: null, planned_start_on: null,
    first_planned_on: null, priority: 3, due_on: null, started_at: null,
    completed_at: null, assigned_at: null, inserted_at: null, updated_at: null,
    ...overrides,
  }
}

function nestedData() {
  return {
    requirements: [
      requirement('root', { child_count: 2, status: 'completed', priority: 1, archived_at: '2026-10-01' }),
      requirement('child', { parent_id: 'root', child_count: 1, status: 'draft', priority: 2 }),
      requirement('leaf', { parent_id: 'child', priority: 4 }),
      requirement('sibling', { parent_id: 'root', status: 'cancelled', priority: 5 }),
      requirement('empty'),
    ],
    tasks: [task('first', 'leaf'), task('second', 'leaf'), task('third', 'sibling')],
  }
}

type TaskData = ReturnType<typeof nestedData>

function preload(state: AsyncState<TaskData>) {
  mocks.useAsync.mockReturnValue({ ...state, reload: mocks.reload })
}

function render(locale: LocaleId = 'en-US', entry = '/projects/atlas', currentProject = project) {
  return renderToStaticMarkup(
    <I18nContext.Provider value={{ locale, setLocale: () => undefined, t: (key, params) => translate(locale, key, params) }}>
      <MemoryRouter initialEntries={[entry]}><ProjectTasksTab project={currentProject} /></MemoryRouter>
    </I18nContext.Provider>,
  )
}

function buttons(html: string) {
  return html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []
}

function listDepth(html: string, title: string) {
  const index = html.indexOf(`>${title}<`)
  expect(index).toBeGreaterThan(-1)
  return (html.slice(0, index).match(/<\/?li\b[^>]*>/g) ?? [])
    .reduce((depth, tag) => depth + (tag.startsWith('</') ? -1 : 1), 0)
}

beforeEach(() => {
  vi.clearAllMocks()
  preload({ status: 'success', data: nestedData(), error: null })
})

describe.each(['en-US', 'zh-CN'] as const)('ProjectTasksTab (%s)', (locale) => {
  it('keeps the requirement hierarchy, metadata and recursive task counts', () => {
    const html = render(locale)
    expect(html).toContain(`aria-label="${translate(locale, 'project.tab.tasks')}"`)
    expect(html).toContain(translate(locale, 'project.tasks.subtitle'))
    const expected = [
      ['root', 1, 3], ['child', 2, 2], ['leaf', 3, 2], ['sibling', 2, 1], ['empty', 1, 0],
    ] as const
    for (const [id, depth, count] of expected) {
      const owner = nestedData().requirements.find((item) => item.id === id)!
      expect(listDepth(html, owner.title)).toBe(depth)
      const header = buttons(html).find((button) => button.includes('aria-haspopup="dialog"') && button.includes(`>${owner.title}<`))
      expect(header).toBeDefined()
      expect(header).toContain(translate(locale, owner.status === 'draft' ? `requirements.stage.${owner.stage ?? 'none'}` : `requirements.status.${owner.status}`))
      expect(header).toContain(`P${owner.priority - 1}<`)
      expect(header).toContain(translate(locale, 'project.tasks.count', { count }))
      expect(header!.includes(translate(locale, 'status.archived'))).toBe(!!owner.archived_at)
    }
    expect(listDepth(html, 'Task first')).toBe(4)
    expect(listDepth(html, 'Task second')).toBe(4)
    expect(listDepth(html, 'Task third')).toBe(3)
    expect(html.split(translate(locale, 'project.tasks.noTasks'))).toHaveLength(2)
    expect(html).not.toContain(translate(locale, 'project.tasks.empty'))
  })

  it('exposes separate expansion and detail buttons without nesting interactive controls', () => {
    const html = render(locale)
    const allButtons = buttons(html)
    const disclosures = allButtons.filter((button) => button.includes('aria-expanded='))
    const details = allButtons.filter((button) => button.includes('aria-haspopup="dialog"'))
    expect(disclosures).toHaveLength(5)
    expect(details).toHaveLength(8)
    expect(allButtons).toHaveLength(14)
    expect(html).not.toContain(translate(locale, 'common.expandAll'))
    expect(html).toContain(translate(locale, 'common.collapseAll'))
    for (const owner of nestedData().requirements) {
      const disclosure = disclosures.find((button) => button.includes(
        `aria-label="${translate(locale, 'project.tasks.collapse', { title: owner.title })}"`,
      ))
      expect(disclosure).toContain('aria-expanded="true"')
      expect(disclosure).not.toContain('aria-haspopup')
      const controlledId = disclosure?.match(/aria-controls="([^"]+)"/)?.[1]
      expect(controlledId).toBeDefined()
      expect(html).toContain(`id="${controlledId}"`)
      expect(details.some((button) => button.includes(`>${owner.title}<`))).toBe(true)
    }
    for (const button of details) expect(button).not.toContain('aria-expanded')
    for (const button of allButtons) expect(button.match(/<button\b/g)).toHaveLength(1)
    expect(html).not.toMatch(/\bborder-l(?:\s|\b-)/)
  })

  it('preserves task statuses, repository name fallback and expected or missing estimates', () => {
    const tasks = [
      task('backlog', 'owner', { estimate: { optimistic: 30, likely: 60, pessimistic: 150, expected: 70 } }),
      task('scheduled', 'owner', { planned_start_on: '2026-10-12' }),
      task('working', 'owner', { status: 'in_progress', repo_id: 'missing-repo-id' }),
      task('finished', 'owner', { status: 'done', estimate: { optimistic: 0, likely: 0, pessimistic: 0, expected: 0 } }),
      task('cancelled', 'owner', { status: 'cancelled' }),
    ]
    preload({ status: 'success', data: { requirements: [requirement('owner')], tasks }, error: null })
    const rows = buttons(render(locale)).filter((button) => tasks.some((item) => button.includes(`>${item.title}<`)))
    expect(rows).toHaveLength(5)
    const statuses = ['backlog', 'todo', 'in_progress', 'done', 'cancelled'] as const
    rows.forEach((row, index) => {
      expect(row).toContain(translate(locale, `board.column.${statuses[index]}`))
      expect(row).toContain(index === 2 ? 'missing-repo-id' : 'Frontend repository')
      expect(row).toContain(index === 0 ? '70m' : index === 3 ? '0m' : translate(locale, 'requirements.workload.unestimated'))
      expect(row).toContain('aria-haspopup="dialog"')
    })
  })

  it('renders a project with no requirements as empty, without task rows', () => {
    preload({ status: 'success', data: { requirements: [], tasks: [] }, error: null })
    const html = render(locale)
    expect(html).toContain(translate(locale, 'project.tasks.empty'))
    expect(html).not.toContain('<li')
    expect(html).not.toContain('role="status"')
    expect(html).not.toContain(translate(locale, 'project.tasks.noTasks'))
  })

  it('shows loading rather than an empty state before data arrives', () => {
    preload({ status: 'loading', data: null, error: null })
    const html = render(locale)
    expect(html).toContain('role="status"')
    expect(html).toContain(translate(locale, 'common.loading'))
    expect(html).not.toContain(translate(locale, 'project.tasks.empty'))
    expect(html).not.toContain('<li')
  })

  it('shows the load error and retry action without claiming the project is empty', () => {
    preload({ status: 'error', data: null, error: new ApiError({ status: 500, code: 'test', message: 'Task service unavailable' }) })
    const html = render(locale)
    expect(html).toContain(translate(locale, 'common.loadFailed'))
    expect(html).toContain('Task service unavailable')
    expect(buttons(html).some((button) => button.includes(translate(locale, 'common.retry')))).toBe(true)
    expect(html).not.toContain(translate(locale, 'project.tasks.empty'))
    expect(html).not.toContain('role="status"')
  })

  it.each(['loading', 'error'] as const)('keeps existing task groups during a refresh in %s state', (status) => {
    preload(status === 'loading'
      ? { status, data: nestedData(), error: null }
      : { status, data: nestedData(), error: new ApiError({ status: 500, code: 'test', message: 'Refresh failed' }) })
    const html = render(locale)
    expect(html).toContain('Task first')
    expect(html).not.toContain('role="status"')
    expect(html.includes('Refresh failed')).toBe(status === 'error')
  })
})

describe('ProjectTasksTab selected task', () => {
  it.each([
    ['active', null, true],
    ['archived', null, false],
    ['active', '2026-10-01', false],
    ['archived', '2026-10-01', false],
  ] as const)('sets live for project=%s and owner archive=%s to %s', (status, archived_at, live) => {
    preload({ status: 'success', data: {
      requirements: [requirement('owner', { archived_at })], tasks: [task('selected', 'owner')],
    }, error: null })
    render('en-US', '/projects/atlas?tab=tasks&task=selected', { ...project, status })
    const detail = mocks.detail.mock.lastCall![0] as ComponentProps<typeof TaskCardDetail>
    expect(detail.card).toMatchObject({ id: 'selected', title: 'Task selected', projectId: 'p1' })
    expect(detail.cardsById?.get('selected')).toBe(detail.card)
    expect(detail.live).toBe(live)
    expect(detail.onMutated).toBe(mocks.changed)
    expect(detail.onClose).toEqual(expect.any(Function))
    expect(detail.onOpenCard).toEqual(expect.any(Function))
  })

  it.each(['/projects/atlas', '/projects/atlas?task=unknown'])('keeps task details closed for %s', (entry) => {
    render('en-US', entry)
    expect(mocks.detail.mock.lastCall![0]).toMatchObject({ card: null, live: false })
  })
})
