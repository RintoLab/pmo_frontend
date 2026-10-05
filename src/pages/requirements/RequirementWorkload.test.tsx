import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { I18nContext } from '@/i18n/context'
import { translate } from '@/i18n'
import type { RequirementWorkload as Workload } from '@/types/requirements'
import { RequirementWorkload } from './RequirementWorkload'

const empty: Workload = { task_count: 0, remaining_task_count: 0, unplanned_requirement_count: 1, estimate: { total: null, remaining: null, unestimated_tasks: 0, unestimated_tasks_remaining: 0 } }
function render(workload: Workload) {
  return renderToStaticMarkup(<I18nContext.Provider value={{ locale: 'en-US', setLocale: () => undefined, t: (key, params) => translate('en-US', key, params) }}><RequirementWorkload workload={workload} detailed /></I18nContext.Provider>)
}

it('shows unplanned work without inventing a zero-minute estimate', () => {
  const html = render(empty)
  expect(html).toContain('Needs task breakdown')
  expect(html).not.toContain('Estimated 0m')
})

it('preserves a known zero and separately displays missing tasks and unplanned children', () => {
  const zero = { optimistic: 0, likely: 0, pessimistic: 0, expected: 0 }
  const html = render({ ...empty, task_count: 2, remaining_task_count: 2, estimate: { total: zero, remaining: zero, unestimated_tasks: 1, unestimated_tasks_remaining: 1 } })
  expect(html).toContain('Estimated 0m')
  expect(html).toContain('1 tasks unestimated')
  expect(html).toContain('1 requirements need breakdown')
})
