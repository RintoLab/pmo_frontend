import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { translate } from '@/i18n'
import { I18nContext } from '@/i18n/context'
import { PlanningPage } from './PlanningPage'

vi.mock('@/hooks/useAsync', () => ({ useAsync: () => ({ status: 'success', data: null, error: null, reload: vi.fn() }) }))
vi.mock('@/components/ui/flashContext', () => ({ useFlash: () => ({}) }))
function render(query = '') {
  return renderToStaticMarkup(<I18nContext.Provider value={{ locale: 'en-US', setLocale: () => undefined, t: (key, params) => translate('en-US', key, params) }}>
    <MemoryRouter initialEntries={['/planning' + query]}><PlanningPage /></MemoryRouter></I18nContext.Provider>)
}
it.each(['', '?tab=board', '?tab=gantt', '?tab=unknown'])('opens the work calendar by default, not the menu or retired task views: %s', query => {
  const html = render(query)
  expect(html).toContain('Personal capacity')
  expect(html).toContain('Work calendar')
  expect(html).not.toContain('Plan &amp; review')
  for (const retired of ['Task lanes', 'Gantt schedule']) expect(html).not.toContain(retired)
  expect(html).not.toContain('aria-label="Backlog"')
})
it('keeps the three-item menu reachable at the explicit menu URL', () => {
  const html = render('?tab=menu')
  expect(html).toContain('Plan &amp; review')
  for (const title of ['Iteration schedule', 'Work calendar', 'Estimate calibration']) expect(html).toContain(title)
  expect(html).not.toContain('aria-label="Backlog"')
})
it('replaces the entire context menu at the explicit schedule URL and retains weekly navigation', () => {
  const html = render('?tab=schedule')
  expect(html).toContain('aria-label="Backlog"')
  expect(html).toContain('Next four weeks')
  expect(html).not.toContain('aria-label="Planning views"')
})
