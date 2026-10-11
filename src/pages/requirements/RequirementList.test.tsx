import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { I18nContext } from '@/i18n/context'
import { translate } from '@/i18n'
import type { Requirement } from '@/types/requirements'
import { RequirementList } from './RequirementList'

vi.mock('@/hooks/RequirementCardsContext', () => ({ useRequirementCards: () => ({ open: vi.fn() }) }))

const requirement: Requirement = {
  id: 'r1', project_id: 'p1', parent_id: null, child_count: 0,
  title: 'First requirement', description: 'Detailed description', priority: 2, status: 'active',
  archived_at: null, inserted_at: '', updated_at: '',
  workload: { task_count: 0, remaining_task_count: 0, unplanned_requirement_count: 1,
    estimate: { total: null, remaining: null, unestimated_tasks: 0, unestimated_tasks_remaining: 0 } },
}
const items = ['Alpha', 'Beta'].map((name, index) => ({
  requirement: { ...requirement, id: `r${index}`, project_id: `p${index}`, title: `${name} requirement` },
  project: { id: `p${index}`, slug: name.toLowerCase(), name, status: 'active' as const },
}))

function render(presentation: 'rows' | 'summary', entries = items) {
  return renderToStaticMarkup(<I18nContext.Provider value={{ locale: 'en-US', setLocale: () => undefined, t: (key, params) => translate('en-US', key, params) }}>
    <RequirementList items={entries} showProject presentation={presentation} />
  </I18nContext.Provider>)
}

describe('RequirementList', () => {
  it('renders cross-project requirement rows without descriptions or workload details', () => {
    const html = render('rows')
    for (const name of ['Alpha', 'Beta']) {
      expect(html).toContain(`${name} requirement`)
      expect(html).toContain(`>${name}</span>`)
    }
    expect(html.match(/aria-haspopup="dialog"/g)).toHaveLength(2)
    expect(html).toContain('Active')
    expect(html).not.toContain('Detailed description')
    expect(html).not.toContain('Needs task breakdown')
    expect(html).not.toContain('aria-expanded')
  })

  it('preserves descriptions and workload in existing summary lists', () => {
    const html = render('summary')
    expect(html).toContain('Detailed description')
    expect(html).toContain('Needs task breakdown')
  })

  it('offers a separate collapsed toggle only for requirements with children', () => {
    const html = render('rows', [{ ...items[0], requirement: { ...items[0].requirement, child_count: 3 } }, items[1]])
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(1)
    expect(html).toContain('Expand Alpha requirement')
    expect(html.match(/aria-haspopup="dialog"/g)).toHaveLength(2)
    expect(html).not.toContain('aria-expanded="true"')
  })

  it('renders an empty list without placeholder task rows', () => {
    expect(render('rows', [])).not.toContain('<li')
  })
})
