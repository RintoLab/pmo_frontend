import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { I18nContext } from '@/i18n/context'
import { translate, type LocaleId } from '@/i18n'
import { requirementStatuses } from '@/types/requirementLifecycle'
import type { Requirement } from '@/types/requirements'
import { RequirementList } from './RequirementList'
import { RequirementPriorityLabel, RequirementStatusLabel } from './RequirementListIndicators'

vi.mock('@/hooks/RequirementCardsContext', () => ({ useRequirementCards: () => ({ open: vi.fn() }) }))

const requirement: Requirement = {
  id: 'r1', project_id: 'p1', parent_id: null, child_count: 0,
  title: 'First requirement', description: 'Detailed description', priority: 2, status: 'executing', stage: null,
  status_sequence: 4,
  tracking: { kind: 'leaf', as_of: '', status_since: null, effective_minutes: 0, estimate: null },
  archived_at: null, inserted_at: '', updated_at: '',
  workload: { task_count: 0, remaining_task_count: 0, unplanned_requirement_count: 1,
    estimate: { total: null, remaining: null, unestimated_tasks: 0, unestimated_tasks_remaining: 0 } },
}
const items = ['Alpha', 'Beta'].map((name, index) => ({
  requirement: { ...requirement, id: `r${index}`, project_id: `p${index}`, title: `${name} requirement` },
  project: { id: `p${index}`, slug: name.toLowerCase(), name, status: 'active' as const },
}))

function render(presentation: 'rows' | 'summary' | undefined, entries = items, { locale = 'en-US', showProject, soft, compact }: {
  locale?: LocaleId
  showProject?: boolean
  soft?: boolean
  compact?: boolean
} = {}) {
  return renderToStaticMarkup(<I18nContext.Provider value={{ locale, setLocale: () => undefined, t: (key, params) => translate(locale, key, params) }}>
    <RequirementList items={entries} showProject={showProject} presentation={presentation} soft={soft} compact={compact} />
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

  it('preserves descriptions, requirement tracking and metadata in the default summary presentation', () => {
    const entries = [{ ...items[0], requirement: { ...items[0].requirement, child_count: 3 } }]
    const html = render('summary', entries, { showProject: true })
    expect(render(undefined, entries, { showProject: true })).toBe(html)
    expect(render('summary', entries, { showProject: true, soft: false })).toBe(html)
    expect(html).toContain('divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card')
    expect(html).not.toContain('shadow-xs')
    expect(html).toContain('lucide-circle-dot')
    expect(html).toContain('Alpha requirement')
    expect(html).toContain('Detailed description')
    expect(html).toContain('Not estimated')
    expect(html).toContain('>Alpha</span>')
    expect(html).toContain('>Executing<')
    expect(html).toMatch(/<[^>]+\btitle="High"[^>]*>P1</)
    expect(html).toContain('3 sub-requirements')
    expect(html.match(/aria-haspopup="dialog"/g)).toHaveLength(1)
    expect(html).not.toContain('aria-expanded')
  })

  it('preserves Markdown, metadata and detail buttons, showing a partial leaf subtotal instead of the task estimate', () => {
    const entries = [{ ...items[0], requirement: { ...items[0].requirement, child_count: 3, priority: 1 as const,
      description: '**Detailed** [description](https://example.com) with `code`',
      tracking: { kind: 'aggregate' as const, as_of: '', total_leaves: 3, completed_leaves: 2, cancelled_leaves: 0, missing_estimates: 1, estimate: { optimistic: 30, likely: 60, pessimistic: 120, expected: 65 }, effective_minutes: 135 },
      workload: { ...requirement.workload, task_count: 2,
        estimate: { ...requirement.workload.estimate, total: { optimistic: 30, likely: 60, pessimistic: 90, expected: 60 }, unestimated_tasks: 1 } },
    } }]
    const html = render('summary', entries, { soft: true, showProject: true })
    expect(html).toContain('@container/requirements space-y-1.5 rounded-[18px] border border-border/70 bg-muted/60 p-1.5')
    expect(html).toContain('rounded-xl bg-card shadow-xs')
    expect(html).not.toContain('divide-y')
    expect(html).not.toContain('border-l')
    expect(html).toContain('Alpha requirement')
    expect(html).toMatch(/<strong\b[^>]*>Detailed<\/strong>/)
    expect(html).toContain('description')
    expect(html).toMatch(/<code\b[^>]*>code<\/code>/)
    expect(html).not.toContain('<a ')
    expect(html).not.toContain('Estimated 60m')
    expect(html).toContain('Leaves completed: 2/3')
    expect(html).toContain('Open leaves’ known PERT subtotal: 65 min')
    expect(html).toContain('Unestimated leaves: 1')
    expect(html).not.toContain('Open leaves’ total PERT:')
    expect(html).toContain('>Alpha</span>')
    expect(html).toContain('lucide-circle-dot')
    expect(html).toContain('>Executing<')
    expect(html).toContain('title="Highest"')
    expect(html).toContain('>P0<')
    expect(html).toContain('3 sub-requirements')
    expect(html.match(/aria-haspopup="dialog"/g)).toHaveLength(1)
    expect(html).not.toContain('aria-expanded')
  })

  it('keeps compact summaries identical when soft is requested', () => {
    const html = render('summary', items, { compact: true })
    expect(render('summary', items, { compact: true, soft: true })).toBe(html)
    expect(html).toContain('divide-y divide-border/70 -mx-2')
    expect(html).toContain('rounded-md px-2 py-3')
    expect(html).toContain('Detailed description')
    expect(html).toContain('Not estimated')
    expect(html).not.toContain('shadow-xs')
    expect(html).toContain('lucide-circle-dot')
  })

  it('does not change home rows when soft or compact are requested', () => {
    expect(render('rows', items, { soft: true, compact: true })).toBe(render('rows'))
  })

  it.each(['', '   '])('preserves the no-description fallback in soft summaries for %s', (description) => {
    const html = render('summary', [{ ...items[0], requirement: { ...requirement, description } }], { soft: true })
    expect(html).toContain(translate('en-US', 'common.noDescription'))
    expect(html).toContain('Not estimated')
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
      locale: 'en-US', listTitle: 'Requirements', title: 'Alpha requirement', expand: 'Collapse',
      statuses: { waiting_analysis: 'Waiting for analysis', analyzing: 'Analyzing', waiting_execution: 'Waiting for execution', executing: 'Executing', waiting_acceptance: 'Waiting for acceptance', accepting: 'Accepting', completed: 'Completed', cancelled: 'Cancelled' },
      priorityTitles: ['Highest', 'High', 'Normal', 'Low', 'Lowest'],
      childCount: '3 sub-requirements', noChildren: '0 sub-requirements',
    },
    {
      locale: 'zh-CN', listTitle: '需求', title: '客户需求', expand: '收起',
      statuses: { waiting_analysis: '等待分析', analyzing: '分析', waiting_execution: '等待执行', executing: '执行', waiting_acceptance: '等待验收', accepting: '验收', completed: '已完成', cancelled: '已取消' },
      priorityTitles: ['最高', '高', '普通', '低', '最低'],
      childCount: '3 个子需求', noChildren: '0 个子需求',
    },
  ] as const)('$locale rows', ({ locale, listTitle, title, expand, statuses, priorityTitles, childCount, noChildren }) => {
    it.each(requirementStatuses)('renders the localized %s status', (status) => {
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
      expect(html.match(/aria-expanded="true"/g)).toHaveLength(1)
      expect(html).not.toContain('aria-expanded="false"')
      expect(html).not.toContain(translate(locale, 'common.expandAll'))
      expect(html).toContain(translate(locale, 'common.collapseAll'))

      const buttons = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []
      expect(buttons).toHaveLength(4)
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

  describe.each(['en-US', 'zh-CN'] as const)('%s state separate from document stages', (locale) => {
    it.each(['spec', 'plan', 'task', null] as const)('shows waiting analysis even when stage is %s in every list presentation', (stage) => {
      const entries = [{ ...items[0], requirement: { ...requirement, status: 'waiting_analysis' as const, stage } }]
      for (const [presentation, options] of [
        ['rows', {}], ['summary', {}], ['summary', { soft: true }], ['summary', { compact: true }],
      ] as const) {
        const html = render(presentation, entries, { locale, ...options })
        expect(html).toContain(`>${translate(locale, 'requirements.status.waiting_analysis')}<`)
        expect(html).not.toContain(`>${translate(locale, `requirements.stage.${stage ?? 'none'}`)}<`)
      }
    })

    it.each(requirementStatuses)('preserves %s even with stage documents', (status) => {
      const entries = [{ ...items[0], requirement: { ...requirement, status, stage: 'task' as const } }]
      const html = render('rows', entries, { locale })
      expect(html).toContain(`>${translate(locale, `requirements.status.${status}`)}<`)
      expect(html).not.toContain('>Task<')
    })
  })

  it('renders an empty list without placeholder task rows', () => {
    expect(render('rows', [])).not.toContain('<li')
  })
})

describe('RequirementListIndicators', () => {
  function renderIndicators(status: Requirement['status'], priority: Requirement['priority'], className?: string) {
    return renderToStaticMarkup(<I18nContext.Provider value={{ locale: 'en-US', setLocale: () => undefined, t: (key, params) => translate('en-US', key, params) }}>
      <RequirementStatusLabel status={status} className={className} />
      <RequirementPriorityLabel priority={priority} className={className} />
    </I18nContext.Provider>)
  }

  it.each([
    ['waiting_analysis', 'circle-dashed'],
    ['accepting', 'clipboard-check'],
    ['executing', 'circle-dot'],
    ['completed', 'circle-check'],
    ['cancelled', 'circle-slash'],
  ] as const)('uses the status icon and appearance for %s', (status, icon) => {
    const html = renderIndicators(status, 2)
    expect(html).toContain(`lucide-${icon}`)
    expect(html.match(/<span\b[^>]*\bclass="([^"]*)"/)?.[1]).toContain('requirement-progress-label')
    expect(html).toContain(`data-status="${status}"`)
  })

  it.each([1, 2, 3, 4, 5] as const)('only highlights the highest stored priority (%i)', (priority) => {
    const html = renderIndicators('waiting_analysis', priority)
    expect(html.includes('bg-destructive-soft')).toBe(priority === 1)
    expect(html.includes('text-destructive')).toBe(priority === 1)
    expect(html).toContain('hidden size-3 @xl/requirements:block')
  })

  it('merges caller positioning and conflicting classes with cn', () => {
    const html = renderIndicators('executing', 1, 'col-start-4 row-start-2 text-success')
    expect(html.match(/col-start-4 row-start-2 text-success/g)).toHaveLength(2)
    expect(html).not.toContain('text-primary')
    expect(html).not.toContain('text-destructive')
  })
})
