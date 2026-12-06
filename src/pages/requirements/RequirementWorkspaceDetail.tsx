import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, BookOpen, FileText, GitBranch, Link2, TriangleAlert } from 'lucide-react'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { listRequirements } from '@/api/requirements'
import { getRequirementStatusLog } from '@/api/requirementLifecycle'
import { ReferenceCopyMenu } from '@/components/ReferenceCopyMenu'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { RequirementStatusLog } from '@/types/requirementLifecycle'
import type { RequirementDetail } from '@/types/requirements'
import { LifecycleQuery, StatusHistory, historyPanelClass, historySummaryClass } from './RequirementLifecycleHistory'
import { RequirementTimeValue } from './RequirementWorkbenchTree'
import { RequirementPriorityLabel, RequirementStatusLabel } from './RequirementListIndicators'

type Section = 'description' | 'children' | 'gaps' | 'documents' | 'related'

export function RequirementWorkspaceDetail({ requirement, title, actions, description, workflow, directChildren, related, documents, confirmation, errorPanel, readOnlyProject, initialSection, onBack, onOpen }: {
  requirement: RequirementDetail; title: ReactNode; actions: ReactNode; description: ReactNode; workflow: ReactNode;
  directChildren: ReactNode; related: ReactNode; documents: ReactNode; confirmation: ReactNode; errorPanel: ReactNode;
  readOnlyProject: boolean; initialSection: 'description' | 'gaps'; onBack: () => void; onOpen: (id: string) => void
}) {
  const { t, locale } = useI18n()
  const workbench = useContext(WorkbenchContext)
  const [section, setSection] = useState<Section>(initialSection === 'gaps' && requirement.tracking.kind === 'aggregate' ? 'gaps' : 'description')
  const reader = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const viewHeading = useRef<HTMLHeadingElement>(null)
  const focusAfterDrawer = useRef(false)
  const mobilePanelOpen = workbench?.mobilePanelOpen
  const { title: name } = requirement
  const sectionLabel = t(section === 'description' ? 'requirements.form.description' : section === 'gaps' ? 'requirements.workbench.unestimatedLeaves'
    : section === 'children' ? 'requirements.children.title' : section === 'documents' ? 'requirements.documents.title' : 'requirements.workbench.related')

  useEffect(() => {
    const target = initialSection === 'gaps' ? viewHeading.current : heading.current
    target?.focus({ preventScroll: true })
  }, [requirement.id, initialSection])
  useLayoutEffect(() => {
    if (!mobilePanelOpen && focusAfterDrawer.current) {
      focusAfterDrawer.current = false
      viewHeading.current?.focus({ preventScroll: true })
    }
  }, [mobilePanelOpen])
  function select(next: Section) {
    setSection(next)
    if (reader.current) reader.current.scrollTop = 0
    // The reader is inert until the narrow drawer has closed.
    if (mobilePanelOpen) {
      focusAfterDrawer.current = true
      workbench?.dismissMobilePanel()
    } else viewHeading.current?.focus({ preventScroll: true })
  }
  const entries = [
    { id: 'description', icon: BookOpen, label: t('requirements.form.description') },
    { id: 'children', icon: GitBranch, label: `${t('requirements.children.title')} · ${requirement.child_count}` },
    { id: 'documents', icon: FileText, label: t('requirements.documents.title') },
    { id: 'related', icon: Link2, label: t('requirements.workbench.related') },
  ] as const

  return <>
    <WorkbenchLocation current={name} onWorkspaceSelect={onBack} />
    <WorkbenchPanel>
      <section aria-label={t('requirements.meta.title')} className="space-y-2 border-b border-border px-3 py-3">
        {title}
        <div className="flex flex-wrap items-center gap-1">{actions}</div>
        {readOnlyProject ? <Badge variant="muted">{t('requirements.card.readOnlyProject')}</Badge> : null}
        <div className="space-y-1 border-t border-border pt-2 text-xs">
          <RequirementBudgetSummary requirement={requirement} onUnestimated={() => select('gaps')} />
          <p className="text-[11px] text-muted-foreground">{t('requirements.meta.updated')} <time dateTime={requirement.updated_at}>{formatDateTime(requirement.updated_at, locale)}</time></p>
        </div>
      </section>
      <nav aria-label={t('requirements.workbench.sections')} className="space-y-0.5 border-b border-border p-2">
        {entries.map(({ id, icon: Icon, label }) => {
          const current = id === section || (id === 'children' && section === 'gaps')
          return <button key={id} type="button" aria-current={current ? 'page' : undefined} onClick={() => select(id)}
            className={cn('flex w-full items-center gap-2 rounded px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring', current && 'bg-primary/10 font-medium text-primary')}>
            <Icon aria-hidden className="size-3.5 shrink-0" />{label}
          </button>
        })}
      </nav>
      <div className="p-3">{workflow}</div>
    </WorkbenchPanel>
    <article ref={reader} className="min-h-0 flex-1 overflow-auto" aria-labelledby="requirement-page-title">
      <header className="flex min-h-11 flex-wrap items-center gap-2 border-b border-border px-3 sm:px-5">
        <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft aria-hidden className="size-4" />{t('requirements.back')}</Button>
        <h1 ref={heading} id="requirement-page-title" tabIndex={-1} className="min-w-0 break-words font-sans text-base font-semibold text-heading">{name}</h1>
      </header>
      <div className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">
        <div className="space-y-2 border-b border-border pb-2 min-[641px]:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <RequirementPriorityLabel priority={requirement.priority} /><RequirementStatusLabel status={requirement.status} />
          </div>
          <RequirementBudgetSummary requirement={requirement} onUnestimated={() => select('gaps')} />
          {requirement.child_count > 0 ? <Button variant="ghost" size="sm" className="min-h-8 w-full justify-start border-t border-border px-1"
            aria-current={section === 'children' ? 'page' : undefined} onClick={() => select('children')}>
            <GitBranch aria-hidden className="size-3.5" />{t('requirements.children.title')} · {requirement.child_count}
          </Button> : null}
        </div>
        {errorPanel}
        {requirement.archived_at ? <Alert>{t('requirements.archivedNotice')}</Alert> : null}
        <h2 ref={viewHeading} tabIndex={-1} className="sr-only">{sectionLabel}</h2>
        {section === 'description' ? <>{description}<RequirementLog requirement={requirement} /></> : null}
        {section === 'children' ? directChildren : null}
        {section === 'gaps' ? <UnestimatedLeaves requirement={requirement} onOpen={onOpen} /> : null}
        {section === 'documents' ? documents : null}
        {section === 'related' ? related : null}
      </div>
    </article>
    {confirmation}
  </>
}

function RequirementBudgetSummary({ requirement, onUnestimated }: { requirement: RequirementDetail; onUnestimated: () => void }) {
  const { t, locale } = useI18n()
  const { tracking } = requirement
  const missing = tracking.kind === 'aggregate' ? tracking.missing_estimates : 0
  const actual = tracking.effective_minutes
  const expected = tracking.estimate?.expected
  const over = expected != null && actual > expected
  const percent = expected == null || expected <= 0 ? 0 : Math.min(100, actual / expected * 100)
  const overBy = over ? new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(actual - expected) : null
  const missingLabel = t('requirements.lifecycle.missing', { count: missing })
  return <div className="space-y-1 text-xs">
    <div className="flex flex-wrap items-center gap-x-1.5">
      <span className="text-muted-foreground">{t(missing > 0 && expected != null ? 'requirements.workbench.partialTime' : 'requirements.workbench.time')}</span>
      <RequirementTimeValue requirement={requirement} />
      {missing > 0 ? <Button size="sm" className="min-h-8 gap-1 px-1 text-warning hover:text-warning" variant="ghost"
        aria-label={missingLabel} title={missingLabel} onClick={onUnestimated}><TriangleAlert aria-hidden className="size-4" />{missing}</Button> : null}
    </div>
    {expected != null ? <div className="flex items-center gap-2">
      <div data-slot="requirement-budget-bar" aria-hidden className="h-1 min-w-6 flex-1 overflow-hidden rounded bg-muted">
        <div className={cn('h-full rounded', over ? 'bg-warning' : 'bg-primary')} style={{ width: `${expected === 0 && over ? 100 : percent}%` }} />
      </div>
      {overBy != null ? <span className="font-medium text-warning">{t(missing ? 'requirements.workbench.overKnown' : 'requirements.workbench.overEstimate', { value: overBy })}</span> : null}
    </div> : null}
    {tracking.kind === 'leaf' && tracking.estimate ? <p className="text-muted-foreground">{t('requirements.lifecycle.difficulty', { points: tracking.estimate.difficulty })}</p> : null}
    {tracking.kind === 'aggregate' ? <p className="text-muted-foreground">{t('requirements.lifecycle.leafProgress', { count: tracking.completed_leaves, total: tracking.total_leaves })}</p> : null}
  </div>
}

function RequirementLog({ requirement }: { requirement: RequirementDetail }) {
  const { t } = useI18n()
  const [opened, setOpened] = useState(false)
  const query = useAsync(async (signal) => opened ? (await getRequirementStatusLog(requirement.id, signal)).data : null,
    [opened, requirement.id, requirement.status_sequence])
  return <details className={historyPanelClass} onToggle={(event) => setOpened(event.currentTarget.open)}>
    <summary className={historySummaryClass}>{t('requirements.lifecycle.statusHistory')}</summary>
    <div className="mt-2"><LifecycleQuery<RequirementStatusLog> query={query}>{(log) => <StatusHistory log={log} />}</LifecycleQuery></div>
  </details>
}

function UnestimatedLeaves({ requirement, onOpen }: { requirement: RequirementDetail; onOpen: (id: string) => void }) {
  const { t } = useI18n()
  const query = useAsync(async (signal) => (await listRequirements(requirement.project.slug, signal, 'all')).data, [requirement.id, requirement.project.slug])
  return <section className="space-y-3">
    <h3 className="text-base font-semibold">{t('requirements.workbench.unestimatedLeaves')}</h3>
    <LifecycleQuery query={query}>{(all) => {
      const reachable = new Set([requirement.id])
      const children = new Map<string, typeof all>()
      for (const row of all) if (row.parent_id) {
        const siblings = children.get(row.parent_id) ?? []
        siblings.push(row)
        children.set(row.parent_id, siblings)
      }
      const pending = [requirement.id]
      while (pending.length) for (const row of children.get(pending.pop()!) ?? []) if (!reachable.has(row.id)) {
        reachable.add(row.id)
        pending.push(row.id)
      }
      // v0.18 keeps completed leaves in both the provider's missing count and this drill-down.
      const leaves = all.filter((row) => row.id !== requirement.id && reachable.has(row.id) && row.tracking.kind === 'leaf' && row.status !== 'cancelled' && row.tracking.estimate === null)
      return leaves.length ? <ul className="divide-y divide-border">{leaves.map((row) => <li key={row.id} className="flex items-center justify-between gap-2 py-1">
        <div className="flex min-w-0 flex-wrap items-center">
          <Button variant="ghost" onClick={() => onOpen(row.id)}>{row.title}</Button><RequirementStatusLabel status={row.status} />
        </div><ReferenceCopyMenu type="requirement" id={row.id} />
      </li>)}</ul> : <p className="text-sm text-muted-foreground">{t('requirements.workbench.noUnestimatedLeaves')}</p>
    }}</LifecycleQuery>
  </section>
}
