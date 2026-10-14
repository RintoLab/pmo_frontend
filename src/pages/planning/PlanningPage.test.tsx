import type { ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Tabs } from '@/components/ui/tabs'
import { translate } from '@/i18n'
import { I18nContext } from '@/i18n/context'
import { PlanningPage } from './PlanningPage'

const mocks = vi.hoisted(() => ({ tabs: vi.fn(), setParams: vi.fn(), gantt: vi.fn() }))
vi.mock('@/hooks/useAsync', () => ({
  useAsync: () => ({ status: 'success', data: null, error: null, reload: vi.fn() }),
}))
vi.mock('@/hooks/RequirementCardsContext', () => ({ useRequirementCards: () => ({ revision: 0 }) }))
vi.mock('@/components/ui/flashContext', () => ({ useFlash: () => ({}) }))
vi.mock('@/components/board/TaskCardDetail', () => ({ TaskCardDetail: () => null }))
vi.mock('@/components/board/TaskBoard', () => ({ TaskBoard: () => <div>Task lanes content</div> }))
vi.mock('@/components/planning/ScheduleBoard', () => ({ ScheduleBoard: () => <div>Weekly schedule content</div> }))
vi.mock('@/components/planning/PlanningGanttPanel', () => ({
  PlanningGanttPanel: (props: unknown) => { mocks.gantt(props); return <div>Gantt content</div> },
}))
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useSearchParams: () => [actual.useSearchParams()[0], mocks.setParams] }
})
vi.mock('@/components/ui/tabs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui/tabs')>()
  return { ...actual, Tabs: (props: ComponentProps<typeof Tabs>) => {
    mocks.tabs(props)
    return <actual.Tabs {...props} />
  } }
})

function render(query = '') {
  return renderToStaticMarkup(
    <I18nContext.Provider value={{ locale: 'en-US', setLocale: () => undefined, t: (key, params) => translate('en-US', key, params) }}>
      <MemoryRouter initialEntries={[`/planning${query}`]}><PlanningPage /></MemoryRouter>
    </I18nContext.Provider>,
  )
}

beforeEach(() => vi.clearAllMocks())

it.each(['', '?tab=unknown', '?tab=board'])('opens task lanes by default: %s', (query) => {
  const html = render(query)
  expect(html).toContain('Task lanes content')
  expect(html).not.toContain('Gantt content')
  expect(html).not.toContain('Weekly schedule content')
  expect(mocks.tabs.mock.lastCall![0].value).toBe('board')
})

it('keeps the moved gantt weekly navigation and project filter', () => {
  const html = render('?tab=gantt&project=p1')
  expect(html).toContain('Gantt content')
  expect(html).not.toContain('Task lanes content')
  expect(mocks.gantt.mock.lastCall![0]).toMatchObject({ weekNavigation: true, projectId: 'p1' })
})

it('retains the weekly scheduling view at its explicit URL', () => {
  expect(render('?tab=schedule')).toContain('Weekly schedule content')
})

it.each(['board', 'gantt', 'schedule', 'calibration'])('switches to %s while retaining filters and clearing task details', (tab) => {
  render('?tab=gantt&project=p1')
  mocks.tabs.mock.lastCall![0].onValueChange(tab)
  const params = mocks.setParams.mock.lastCall![0](new URLSearchParams('tab=gantt&project=p1&task=t1'))
  expect(params.get('tab')).toBe(tab === 'board' ? null : tab)
  expect(params.get('project')).toBe('p1')
  expect(params.has('task')).toBe(false)
})
