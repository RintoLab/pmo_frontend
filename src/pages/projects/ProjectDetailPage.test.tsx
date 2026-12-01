import type { ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/errors'
import type { Tabs } from '@/components/ui/tabs'
import type { AsyncState } from '@/hooks/useAsync'
import { translate, type LocaleId } from '@/i18n'
import { I18nContext } from '@/i18n/context'
import type { Project } from '@/types/api'
import { ProjectDetailPage } from './ProjectDetailPage'

const mocks = vi.hoisted(() => ({
  useAsync: vi.fn(), reload: vi.fn(), tabs: vi.fn(), setSearchParams: vi.fn(),
  tasks: vi.fn(), requirements: vi.fn(), facts: vi.fn(), settings: vi.fn(),
}))

vi.mock('@/hooks/useAsync', () => ({ useAsync: mocks.useAsync }))
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return {
    ...actual,
    useSearchParams: (...args: Parameters<typeof actual.useSearchParams>) => {
      const [params] = actual.useSearchParams(...args)
      return [params, mocks.setSearchParams]
    },
  }
})
vi.mock('@/components/ui/tabs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui/tabs')>()
  return {
    ...actual,
    Tabs: (props: ComponentProps<typeof Tabs>) => {
      mocks.tabs(props)
      return <actual.Tabs {...props} />
    },
  }
})
vi.mock('./ProjectTasksTab', () => ({
  ProjectTasksTab: (props: { project: Project }) => {
    mocks.tasks(props)
    return <div data-testid="tasks-body">Tasks content</div>
  },
}))
vi.mock('@/pages/requirements/RequirementsTab', () => ({
  RequirementsTab: (props: { project: Project }) => {
    mocks.requirements(props)
    return <div data-testid="requirements-body">Requirements content</div>
  },
}))
vi.mock('@/pages/knowledge/ProjectFactsTab', () => ({
  ProjectFactsTab: (props: { project: Project }) => {
    mocks.facts(props)
    return <div data-testid="facts-body">Facts content</div>
  },
}))
vi.mock('@/pages/projects/ProjectSettingsTab', () => ({
  ProjectSettingsTab: (props: { project: Project; onProjectReload: () => Promise<void> }) => {
    mocks.settings(props)
    return <div data-testid="settings-body">Settings content</div>
  },
}))

const project: Project = {
  id: 'p1', name: 'Project Atlas', slug: 'atlas', description: '  A shared project description  ',
  status: 'active', inserted_at: null, updated_at: null, repos: [],
}
const tabNames = ['tasks', 'requirements', 'facts', 'settings'] as const
const tabLabels = { tasks: 'project.tab.tasks', requirements: 'requirements.title', facts: 'knowledge.facts', settings: 'project.tab.settings' } as const

function preload(state: AsyncState<Project>) {
  mocks.useAsync.mockReturnValue({ ...state, reload: mocks.reload })
}

function render(locale: LocaleId = 'en-US', query = '') {
  return renderToStaticMarkup(
    <I18nContext.Provider value={{ locale, setLocale: () => undefined, t: (key, params) => translate(locale, key, params) }}>
      <MemoryRouter initialEntries={[`/projects/atlas${query}`]}>
        <Routes><Route path="/projects/:slug" element={<ProjectDetailPage />} /></Routes>
      </MemoryRouter>
    </I18nContext.Provider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  preload({ status: 'success', data: project, error: null })
})

describe.each(['en-US', 'zh-CN'] as const)('ProjectDetailPage (%s)', (locale) => {
  it.each([
    ['', 'tasks'], ['?tab=unknown', 'tasks'], ['?tab=', 'tasks'], ['?tab=tasks', 'tasks'],
    ['?tab=requirements', 'requirements'], ['?tab=facts', 'facts'], ['?tab=settings', 'settings'],
  ] as const)('selects and renders only %s -> %s', (query, activeTab) => {
    const html = render(locale, query)
    expect(html).toContain(`aria-label="${translate(locale, 'project.tabsAria')}"`)
    const triggers = (html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [])
      .filter((button) => button.includes('role="tab"'))
    expect(triggers).toHaveLength(tabNames.length)
    for (const tab of tabNames) {
      const trigger = triggers.find((button) => button.includes(translate(locale, tabLabels[tab])))
      expect(trigger).toContain(`aria-selected="${tab === activeTab}"`)
      expect(html.includes(`data-testid="${tab}-body"`)).toBe(tab === activeTab)
      expect(mocks[tab]).toHaveBeenCalledTimes(tab === activeTab ? 1 : 0)
    }
    expect(mocks[activeTab].mock.lastCall![0].project).toBe(project)
    expect(mocks.useAsync.mock.lastCall![1]).toEqual(['atlas'])
  })

  it.each(['active', 'archived'] as const)('keeps the %s project header and trimmed description', (status) => {
    preload({ status: 'success', data: { ...project, status }, error: null })
    const html = render(locale)
    expect(html).toMatch(/<h1\b[^>]*>Project Atlas<\/h1>/)
    expect(html).toContain('>atlas<')
    expect(html).toContain(translate(locale, `status.${status}`))
    expect(html).toContain(`>${translate(locale, 'projects.title')}</a>`)
    expect(html).toMatch(/<a\b[^>]*href="\/"/)
    expect(html).toContain('title="A shared project description"')
    expect(html).toContain('>A shared project description</p>')
  })

  it('shows a localized loading state before the project arrives', () => {
    preload({ status: 'loading', data: null, error: null })
    const html = render(locale)
    expect(html).toContain('role="status"')
    expect(html).toContain(translate(locale, 'common.loading'))
    expect(html).not.toContain('role="tab"')
    expect(mocks.tasks).not.toHaveBeenCalled()
  })

  it('shows a localized error with retry and back-to-list actions', () => {
    preload({ status: 'error', data: null, error: new ApiError({ status: 500, code: 'test', message: 'Project service unavailable' }) })
    const html = render(locale)
    expect(html).toContain(translate(locale, 'project.loadFailed'))
    expect(html).toContain('Project service unavailable')
    const buttons = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []
    expect(buttons).toHaveLength(2)
    expect(buttons[0]).toContain(translate(locale, 'common.retry'))
    expect(buttons[1]).toContain(translate(locale, 'common.backToList'))
    expect(html).not.toContain('role="tab"')
    expect(html).not.toContain('role="status"')
  })
})

describe('ProjectDetailPage tab changes', () => {
  it.each([
    ['tasks', 'requirements', 'requirements', null],
    ['tasks', 'settings', 'settings', null],
    ['tasks', 'facts', 'facts', null],
    ['facts', 'settings', 'settings', null],
    ['requirements', 'tasks', null, 'task-1'],
    ['settings', 'tasks', null, 'task-1'],
    ['settings', 'invalid', null, 'task-1'],
  ] as const)('changes %s to %s while retaining unrelated URL parameters', (from, to, expectedTab, expectedTask) => {
    const query = `?tab=${from}&task=task-1&filter=mine&tag=one&tag=two&search=a%2Bb&fact=f1&evidence=r1`
    render('en-US', query)
    const props = mocks.tabs.mock.lastCall![0] as ComponentProps<typeof Tabs>
    expect(props.onValueChange).toEqual(expect.any(Function))
    props.onValueChange!(to)
    expect(mocks.setSearchParams).toHaveBeenCalledTimes(1)
    // SSR cannot navigate. Evaluate the captured real updater against the URL state.
    const [update, options] = mocks.setSearchParams.mock.lastCall!
    expect(update).toEqual(expect.any(Function))
    const previous = new URLSearchParams(query)
    const next = update(previous) as URLSearchParams
    expect(next).not.toBe(previous)
    expect(previous.toString()).toBe(new URLSearchParams(query).toString())
    expect(next.get('tab')).toBe(expectedTab)
    expect(next.get('task')).toBe(expectedTask)
    expect(next.get('fact')).toBe(expectedTab === 'facts' ? 'f1' : null)
    expect(next.get('evidence')).toBe(expectedTab === 'facts' ? 'r1' : null)
    expect(next.get('filter')).toBe('mine')
    expect(next.getAll('tag')).toEqual(['one', 'two'])
    expect(next.get('search')).toBe('a+b')
    expect(options?.replace).not.toBe(true)
  })

  it('passes project reload through to settings', () => {
    render('en-US', '?tab=settings')
    expect(mocks.settings.mock.lastCall![0].onProjectReload).toBe(mocks.reload)
  })
})

describe('ProjectDetailPage data boundaries', () => {
  it.each(['', '   '])('omits a blank description (%j)', (description) => {
    preload({ status: 'success', data: { ...project, description }, error: null })
    const html = render()
    const header = html.match(/<header\b[^>]*>[\s\S]*?<\/header>/)?.[0]
    expect(header).toBeDefined()
    expect(header).not.toMatch(/<p\b/)
  })

  it('renders nothing when idle without project data', () => {
    preload({ status: 'idle', data: null, error: null })
    expect(render()).toBe('')
  })

  it.each(['loading', 'error'] as const)('keeps the project and selected tab during a %s refresh', (status) => {
    preload(status === 'loading'
      ? { status, data: project, error: null }
      : { status, data: project, error: new ApiError({ status: 500, code: 'test', message: 'Refresh failed' }) })
    const html = render('en-US', '?tab=requirements')
    expect(html).toContain('Project Atlas')
    expect(html).toContain('data-testid="requirements-body"')
    expect(html).not.toContain('role="status"')
    expect(html).not.toContain('data-testid="tasks-body"')
  })
})
