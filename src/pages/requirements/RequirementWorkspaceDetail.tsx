import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, TriangleAlert } from 'lucide-react'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { getRequirementById, listRequirementReferences, listRequirements } from '@/api/requirements'
import { getRequirementStatusLog } from '@/api/requirementLifecycle'
import { ReferenceCopyMenu } from '@/components/ReferenceCopyMenu'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { RequirementStatusLog } from '@/types/requirementLifecycle'
import type { RequirementDetail } from '@/types/requirements'
import { documentTitle } from '@/types/docs'
import type { Project } from '@/types/api'
import type { OpenRequirement } from './requirementWorkspaceLocation'
import { requirementUpdatedTime } from './requirementUpdatedTime'
import { RequirementDocumentReader } from './RequirementDocumentReader'
import { RequirementMulticaIssues } from './RequirementMulticaIssues'
import { RequirementsTabContent } from './RequirementsTab'
import { useDirectRequirements } from './useDirectRequirements'
import { LifecycleQuery, StatusHistory } from './RequirementLifecycleHistory'
import { RequirementTimeValue } from './RequirementWorkbenchTree'
import { RequirementPriorityLabel, RequirementStatusLabel } from './RequirementListIndicators'

type Section = 'default' | 'children' | 'gaps' | 'manage' | 'history' | { documentId: string } | { referenceId: string }

export function RequirementWorkspaceDetail({ requirement, project, title, actions, description, workflow, related, documents, confirmation, errorPanel, readOnlyProject, initialSection, onBack, onOpen }: {
  requirement: RequirementDetail; project: Project; title: ReactNode; actions: ReactNode; description: ReactNode; workflow: ReactNode;
  related: ReactNode; documents: ReactNode; confirmation: ReactNode; errorPanel: ReactNode;
  readOnlyProject: boolean; initialSection: 'default' | 'children' | 'gaps'; onBack: () => void; onOpen: OpenRequirement
}) {
  const { t, locale } = useI18n()
  const workbench = useContext(WorkbenchContext)
  const children = useDirectRequirements(project.slug, requirement.id)
  const parent = useAsync(async signal => requirement.parent_id ? (await getRequirementById(requirement.parent_id, signal)).data : null, [requirement.parent_id])
  const owned = [...requirement.documents].sort((a, b) => documentTitle(a).localeCompare(documentTitle(b), locale) || a.id.localeCompare(b.id))
  const [selection, setSection] = useState<Section>(() => initialSection === 'default' && owned[0] ? { documentId: owned[0].id } : initialSection)
  const references = useAsync(async signal => (await listRequirementReferences(requirement.id, signal)).data, [requirement.id, requirement.documents.map(d => d.latest_revision.id).join(',')])
  const targets = references.status === 'success' ? references.data : []
  const reference = typeof selection === 'object' && 'referenceId' in selection ? targets.find(d => d.id === selection.referenceId) : undefined
  const doc = typeof selection === 'object' && 'documentId' in selection ? owned.find(d => d.id === selection.documentId) : undefined
  const section = (selection === 'gaps' && requirement.tracking.kind !== 'aggregate') || (typeof selection === 'object' && !doc && !reference) ? 'default' : selection
  const selectedDoc = section === 'default' ? owned[0] : doc
  const label = reference ? reference.title : selectedDoc ? documentTitle(selectedDoc) : t(section === 'gaps' ? 'requirements.workbench.unestimatedLeaves'
    : section === 'children' ? 'requirements.children.title' : section === 'history' ? 'requirements.lifecycle.statusHistory'
    : section === 'manage' ? 'requirements.workbench.manage' : 'requirements.workbench.ownedDocs')
  const reader = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const pendingFocus = useRef(false)
  const mobilePanelOpen = workbench?.mobilePanelOpen
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [requirement.id])
  useLayoutEffect(() => {
    if (!mobilePanelOpen && pendingFocus.current) {
      pendingFocus.current = false
      heading.current?.focus({ preventScroll: true })
    }
  }, [mobilePanelOpen])
  function select(next: Section) {
    setSection(next)
    if (reader.current) reader.current.scrollTop = 0
    if (mobilePanelOpen) {
      pendingFocus.current = true
      workbench?.dismissMobilePanel()
    } else heading.current?.focus({ preventScroll: true })
  }
  function entry(name: string, next: Section, active: boolean, detail?: ReactNode) {
    return <button type="button" aria-current={active ? 'page' : undefined} onClick={() => select(next)}
      className={cn('flex min-h-8 w-full items-center justify-between gap-1 rounded border-l-2 border-transparent px-2 py-1 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring', active && 'border-primary bg-primary/10 font-medium text-primary')}>
      <span className="min-w-0 break-words">{name}</span>{detail}
    </button>
  }
  const childRows = children.status === 'success' ? children.data : null
  const childProgress = childRows?.length ? `${childRows.filter(child => child.status === 'completed').length} / ${childRows.length}` : undefined
  const ancestor = parent.data
  return <>
    <WorkbenchLocation current={label} rootLabel={t('requirements.title')} onWorkspaceSelect={onBack} ancestors={[
      ...(ancestor ? [{ label: ancestor.title, onSelect: () => onOpen(ancestor.id, 'children') }] : []),
      { label: requirement.title, currentContext: true },
    ]} />
    <WorkbenchPanel>
      <section className="space-y-2 border-b border-border px-3 py-3">
        <h2 className="break-words text-base font-semibold text-heading">{requirement.title}</h2>
        <div className="flex items-center justify-between gap-1"><h3 className="font-medium">{t('requirements.workbench.basic')}</h3>
          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs tabular-nums">
            <RequirementPriorityLabel priority={requirement.priority} />
            {requirement.tracking.kind === 'leaf' && requirement.tracking.estimate ? <>
              <span aria-hidden>·</span><span title={t('requirements.lifecycle.difficulty', { points: requirement.tracking.estimate.difficulty })}><span className="sr-only">{t('task.difficulty')} </span>{requirement.tracking.estimate.difficulty}</span>
            </> : null}
          </span>
        </div>
        <div className="flex items-center justify-between gap-1 text-xs"><span className="text-muted-foreground">{t('requirements.filters.status')}</span><RequirementStatusLabel status={requirement.status} /></div>
        {readOnlyProject ? <Badge variant="muted">{t('requirements.card.readOnlyProject')}</Badge> : null}
        <RequirementBudgetSummary requirement={requirement} onUnestimated={() => select('gaps')} />
        <p className="flex justify-between gap-1 text-xs text-muted-foreground">{t('requirements.meta.updated')} <time dateTime={requirement.updated_at} title={formatDateTime(requirement.updated_at, locale)}>{requirementUpdatedTime(requirement.updated_at, locale)}</time></p>
        <div className="border-t border-border pt-1">{entry(t('requirements.workbench.manage'), 'manage', section === 'manage')}</div>
      </section>
      <nav aria-label={t('requirements.workbench.sections')} className="space-y-2 divide-y divide-border px-2 py-2">
        <section><h3 className="flex justify-between px-2 font-medium">{t('requirements.workbench.ownedDocs')} <span>{owned.length}</span></h3>
          {owned.length ? <ul>{owned.map(d => <li key={d.id}>{entry(documentTitle(d), { documentId: d.id }, selectedDoc?.id === d.id, <Badge variant="muted">{t(`docs.kind.${d.kind}`)}</Badge>)}</li>)}</ul>
            : <p className="px-2 text-xs text-muted-foreground">{t('requirements.workbench.noDocs')}</p>}
        </section>
        {entry(t('requirements.children.title'), 'children', section === 'children', childProgress)}
        <RequirementMulticaIssues inNavigation issues={requirement.multica_issues ?? []} />
        {references.error ? <Alert variant="error" title={t('requirements.refs.title')}>{references.error.summary}<Button onClick={() => void references.reload()}>{t('common.retry')}</Button></Alert>
          : references.status === 'loading' ? <p role="status">{t('requirements.refs.loading')}</p>
          : targets.length ? <section><h3 className="flex justify-between px-2 font-medium">{t('requirements.refs.title')} <span>{targets.length}</span></h3>
            <ul>{targets.map(d => <li key={d.id}>{entry(d.title, { referenceId: d.id }, reference?.id === d.id, <Badge variant="muted">{t(`docs.kind.${d.kind}`)}</Badge>)}</li>)}</ul>
          </section> : null}
        {entry(t('requirements.lifecycle.statusHistory'), 'history', section === 'history')}
      </nav>
    </WorkbenchPanel>
    <article ref={reader} className="min-h-0 flex-1 overflow-auto" aria-labelledby="requirement-page-title">
      <header className="flex min-h-11 flex-wrap items-center gap-2 border-b border-border px-3 sm:px-5">
        <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft aria-hidden className="size-4" />{t('requirements.back')}</Button>
      </header>
      <div className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
        <h1 ref={heading} id="requirement-page-title" tabIndex={-1} className="break-words text-xl font-semibold text-heading">{label}</h1>
        {errorPanel}
        {parent.error ? <Alert variant="error">{parent.error.summary}<Button onClick={() => void parent.reload()}>{t('common.retry')}</Button></Alert> : null}
        {requirement.archived_at ? <Alert>{t('requirements.archivedNotice')}</Alert> : null}
        {selectedDoc ? <RequirementDocumentReader key={`${selectedDoc.id}:${selectedDoc.latest_revision.id}`} id={selectedDoc.id} requirementId={requirement.id} /> : null}
        {reference ? <RequirementDocumentReader key={reference.id} id={reference.id} /> : null}
        {section === 'default' && !selectedDoc ? <p>{t('requirements.workbench.noDocs')}</p> : null}
        {section === 'children' ? <RequirementsTabContent project={project} parent={requirement} onOpen={onOpen} query={children} /> : null}
        {section === 'gaps' ? <UnestimatedLeaves requirement={requirement} onOpen={onOpen} /> : null}
        {section === 'history' ? <RequirementLog requirement={requirement} /> : null}
        {section === 'manage' ? <>{title}<div className="flex flex-wrap gap-1">{actions}</div>{description}{workflow}{documents}{related}</> : null}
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
    <div className="flex items-center justify-between gap-1 overflow-x-auto" title={t(missing > 0 && expected != null ? 'requirements.workbench.partialTime' : 'requirements.workbench.time')}>
      <span className="shrink-0 text-muted-foreground">{t('requirements.workbench.estimate')}</span>
      <span className="sr-only">{t(missing > 0 && expected != null ? 'requirements.workbench.partialTime' : 'requirements.workbench.time')}</span>
      <RequirementTimeValue requirement={requirement} singleLine />
    </div>
    {missing > 0 ? <div className="flex items-center justify-end gap-1">
      {expected != null ? <span className="text-muted-foreground">{t('requirements.workbench.knownSubtotal')}</span> : null}
      <Button size="sm" className="min-h-8 gap-1 px-1 text-warning hover:text-warning" variant="ghost"
        aria-label={missingLabel} title={missingLabel} onClick={onUnestimated}><TriangleAlert aria-hidden className="size-4" />{missing}</Button>
    </div> : null}
    {expected != null ? <div className="flex items-center gap-2">
      <div data-slot="requirement-budget-bar" aria-hidden className="h-1 min-w-6 flex-1 overflow-hidden rounded bg-muted">
        <div className={cn('h-full rounded', over ? 'bg-warning' : 'bg-primary')} style={{ width: `${expected === 0 && over ? 100 : percent}%` }} />
      </div>
      {overBy != null ? <span className="font-medium text-warning">{t(missing ? 'requirements.workbench.overKnown' : 'requirements.workbench.overEstimate', { value: overBy })}</span> : null}
    </div> : null}
  </div>
}

function RequirementLog({ requirement }: { requirement: RequirementDetail }) {
  const query = useAsync(async (signal) => (await getRequirementStatusLog(requirement.id, signal)).data, [requirement.id, requirement.status_sequence])
  return <LifecycleQuery<RequirementStatusLog> query={query}>{(log) => <StatusHistory log={log} />}</LifecycleQuery>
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
