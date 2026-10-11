import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { I18nContext } from '@/i18n/context'
import { translate, type LocaleId } from '@/i18n'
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

function render(presentation: 'rows' | 'summary' | undefined, entries = items, { locale = 'en-US', showProject }: {
  locale?: LocaleId
  showProject?: boolean
} = {}) {
  return renderToStaticMarkup(<I18nContext.Provider value={{ locale, setLocale: () => undefined, t: (key, params) => translate(locale, key, params) }}>
    <RequirementList items={entries} showProject={showProject} presentation={presentation} />
  </I18nContext.Provider>)
}

describe('RequirementList', () => {
  it('renders cross-project requirement rows without descriptions or workload details', () => {
    const html = render('rows', items, { showProject: true })
    for (const name of ['Alpha', 'Beta']) {
      expect(html).toContain(`${name} requirement`)
      expect(html).toContain(`>${name}</span>`)
    }
    expect(html.match(/aria-haspopup="dialog"/g)).toHaveLength(2)
    expect(html).not.toContain('Detailed description')
    expect(html).not.toContain('Needs task breakdown')
    expect(html).not.toContain('aria-expanded')
  })

  it('preserves descriptions, workload and metadata in the default summary presentation', () => {
    const entries = [{ ...items[0], requirement: { ...items[0].requirement, child_count: 3 } }]
    const html = render('summary', entries, { showProject: true })
    expect(render(undefined, entries, { showProject: true })).toBe(html)
    expect(html).toContain('Alpha requirement')
    expect(html).toContain('Detailed description')
    expect(html).toContain('Needs task breakdown')
    expect(html).toContain('>Alpha</span>')
    expect(html).toContain('>Active<')
    expect(html).toMatch(/<[^>]+\btitle="High"[^>]*>P1</)
    expect(html).toContain('3 sub-requirements')
    expect(html.match(/aria-haspopup="dialog"/g)).toHaveLength(1)
    expect(html).not.toContain('aria-expanded')
  })

  describe.each(['rows', 'summary'] as const)('%s project metadata', (presentation) => {
    it.each([undefined, false])('hides project metadata when showProject is %s', (showProject) => {
      const entries = [{ ...items[0], project: { ...items[0].project, name: 'Project metadata only' } }]
      const html = render(presentation, entries, { showProject })
      expect(html).not.toContain('Project metadata only')
      expect(html).toContain('Alpha requirement')
      expect(html).toContain('aria-haspopup="dialog"')
    })
  })

  describe.each([
    {
      locale: 'en-US', listTitle: 'Requirements', title: 'Alpha requirement', expand: 'Expand',
      statuses: { draft: 'Draft', active: 'Active', completed: 'Completed', cancelled: 'Cancelled' },
      priorityTitles: ['Highest', 'High', 'Normal', 'Low', 'Lowest'],
      childCount: '3 sub-requirements', noChildren: '0 sub-requirements',
    },
    {
      locale: 'zh-CN', listTitle: '需求', title: '客户需求', expand: '展开',
      statuses: { draft: '草稿', active: '进行中', completed: '已完成', cancelled: '已取消' },
      priorityTitles: ['最高', '高', '普通', '低', '最低'],
      childCount: '3 个子需求', noChildren: '0 个子需求',
    },
  ] as const)('$locale rows', ({ locale, listTitle, title, expand, statuses, priorityTitles, childCount, noChildren }) => {
    it.each(['draft', 'active', 'completed', 'cancelled'] as const)('renders the localized %s status', (status) => {
      const html = render('rows', [{ ...items[0], requirement: { ...requirement, status } }], { locale })
      expect(html).toContain(`>${statuses[status]}<`)
    })

    it.each([[1, 'P0'], [2, 'P1'], [3, 'P2'], [4, 'P3'], [5, 'P4']] as const)(
      'renders stored priority %i as %s with its localized tooltip', (priority, label) => {
        const html = render('rows', [{ ...items[0], requirement: { ...requirement, priority } }], { locale })
        expect(html).toContain(`title="${priorityTitles[priority - 1]}"`)
        expect(html).toContain(`>${label}<`)
      },
    )

    it('localizes the list, title, child count and separate disclosure for parents only', () => {
      const html = render('rows', [{ ...items[0], requirement: { ...items[0].requirement, title, child_count: 3 } }, items[1]], { locale })
      expect(html).toContain(`aria-label="${listTitle}"`)
      expect(html).toContain(childCount)
      expect(html).not.toContain(noChildren)
      expect(html.match(/aria-expanded="false"/g)).toHaveLength(1)
      expect(html).not.toContain('aria-expanded="true"')

      const buttons = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []
      expect(buttons).toHaveLength(3)
      const disclosure = buttons.filter((button) => button.includes('aria-expanded='))
      expect(disclosure).toHaveLength(1)
      expect(disclosure[0]).toContain(`aria-label="${expand} ${title}"`)
      expect(disclosure[0]).not.toContain('aria-haspopup')

      const details = buttons.filter((button) => button.includes('aria-haspopup="dialog"'))
      expect(details).toHaveLength(2)
      expect(details[0]).toContain(`>${title}<`)
      expect(details[1]).toContain('>Beta requirement<')
      for (const button of details) {
        expect(button).not.toContain('aria-expanded')
        expect(button).not.toMatch(/<button\b[^>]*>[\s\S]*<button\b/)
      }
    })
  })

  it('renders an empty list without placeholder task rows', () => {
    expect(render('rows', [])).not.toContain('<li')
  })
})
