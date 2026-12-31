import { Activity, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, Settings2, TriangleAlert } from 'lucide-react'
import { useBlocker } from 'react-router-dom'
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
import { ResourceLabels } from '@/components/labels/ResourceLabels'
import { isOpenRequirement, isTimedRequirement, type RequirementStatusLog } from '@/types/requirementLifecycle'
import type { RequirementDetail } from '@/types/requirements'
import { documentTitle } from '@/types/docs'
import type { OpenRequirement } from './requirementWorkspaceLocation'
import { requirementUpdatedTime } from './requirementUpdatedTime'
import { RequirementDocumentReader } from './RequirementDocumentReader'
import { menuRow, MenuSectionLabel, RequirementMenuGroup } from './RequirementMenuGroup'
import { RequirementMulticaIssues } from './RequirementMulticaIssues'
import { RequirementsTabContent } from './RequirementsTab'
import { useDirectRequirements } from './useDirectRequirements'
import { LifecycleQuery, StatusHistory } from './RequirementLifecycleHistory'
import { RequirementTimeValue } from './RequirementWorkbenchTree'
import { RequirementStatusLabel } from './RequirementListIndicators'
import { RequirementBodyPanel, type BodyEditRequest } from './RequirementBodyPanel'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import type { ApiError } from '@/api/errors'

type Section = 'default' | 'children' | 'gaps' | 'manage' | 'history' | { documentId: string } | { referenceId: string }

export function RequirementWorkspaceDetail({ requirement, title, actions, description, workflow, related, documents, confirmation, errorPanel, initialSection, priorityControl,
  fixed, editRequest, onCloseEditor, onBodySaved, onBodyAccessLost, onDirtyChange, onBack, onOpen }: {
  requirement: RequirementDetail; title: ReactNode; actions: ReactNode; description: ReactNode; workflow: ReactNode;
  related: ReactNode; documents: ReactNode; confirmation: ReactNode; errorPanel: ReactNode; priorityControl: ReactNode
  initialSection: 'default' | 'children' | 'gaps'; fixed?: { revisionId: string; rootId?: string }
  editRequest: BodyEditRequest | null; onCloseEditor: () => void; onBodySaved: () => void
  onBodyAccessLost: (result: 'lost' | 'committed', error?: ApiError) => void; onDirtyChange: (dirty: boolean) => void
  onBack: () => void; onOpen: OpenRequirement
}) {
  const { t, locale } = useI18n()
  const workbench = useContext(WorkbenchContext)
  const children = useDirectRequirements(requirement.id)
  const parent = useAsync(async signal => requirement.parent_id ? (await getRequirementById(requirement.parent_id, signal)).data : null, [requirement.parent_id])
  const owned = [...requirement.documents].sort((a, b) => documentTitle(a).localeCompare(documentTitle(b), locale) || a.id.localeCompare(b.id))
  const [selection, setSection] = useState<Section>(initialSection)
  const [pending, setPending] = useState<{ leave: () => void } | null>(null)
  const bodyDirty = useRef(false)
  const blocker = useBlocker(() => bodyDirty.current)
  const [outlineTarget, setOutlineTarget] = useState<HTMLDivElement | null>(null)
  const onBodyDirty = useCallback((dirty: boolean) => { bodyDirty.current = dirty; onDirtyChange(dirty) }, [onDirtyChange])
  useLayoutEffect(() => { if (editRequest) setSection('default') }, [editRequest])
  const references = useAsync(async signal => (await listRequirementReferences(requirement.id, signal)).data, [requirement.id, requirement.documents.map(d => d.latest_revision.id).join(',')])
  const targets = references.status === 'success' ? references.data : []
  const reference = typeof selection === 'object' && 'referenceId' in selection ? targets.find(d => d.id === selection.referenceId) : undefined
  const doc = typeof selection === 'object' && 'documentId' in selection ? owned.find(d => d.id === selection.documentId) : undefined
  const section = (selection === 'gaps' && requirement.tracking.kind !== 'aggregate') || (typeof selection === 'object' && !doc && !reference) ? 'default' : selection
  const selectedDoc = doc
  const label = reference ? reference.title : selectedDoc ? documentTitle(selectedDoc) : t(section === 'gaps' ? 'requirements.workbench.unestimatedLeaves'
    : section === 'children' ? 'requirements.children.title' : section === 'history' ? 'requirements.lifecycle.statusHistory'
    : section === 'manage' ? 'requirements.workbench.manage' : 'requirementBody.title')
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
  function guardLeave(leave: () => void) {
    if (bodyDirty.current) setPending({ leave }); else leave()
  }
  function select(next: Section) {
    if (next === section) return
    guardLeave(() => selectSection(next))
  }
  function selectSection(next: Section) {
    if (next !== 'default') onCloseEditor()
    setSection(next)
    if (reader.current) reader.current.scrollTop = 0
    if (mobilePanelOpen) {
      pendingFocus.current = true
      workbench?.dismissMobilePanel()
    } else heading.current?.focus({ preventScroll: true })
  }
  function entry(name: string, next: Section, active: boolean, detail?: ReactNode) {
    const viewEntry = next === 'children' || next === 'history'
    return <button type="button" aria-current={active ? 'page' : undefined} onClick={() => select(next)}
      className={menuRow}>
      <span className="min-w-0 [overflow-wrap:anywhere]">{viewEntry ? <MenuSectionLabel>{name}</MenuSectionLabel> : name}</span>
      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">{detail}
        {viewEntry ? <ChevronRight aria-hidden className="size-3.5" /> : null}
      </span>
    </button>
  }
  const childRows = children.status === 'success' ? children.data : null
  const childProgress = childRows?.length ? `${childRows.filter(child => child.status === 'done').length} / ${childRows.length}` : undefined
  const ancestor = parent.data
  const isReaderSection = section === 'default' || Boolean(selectedDoc) || Boolean(reference)
  return <>
    <WorkbenchLocation current={label} rootLabel={t('requirements.title')} onWorkspaceSelect={() => guardLeave(onBack)} ancestors={[
      ...(ancestor ? [{ label: ancestor.title, onSelect: () => guardLeave(() => onOpen(ancestor.id, 'children')) }] : []),
      { label: requirement.title, currentContext: true },
    ]} />
    <WorkbenchPanel>
      <div className="p-3 font-[family-name:var(--ui)]">
        <header className="mb-3 flex items-start justify-between gap-1 pl-2">
          <p className="min-w-0 font-[family-name:var(--ui)] text-base font-semibold text-heading [overflow-wrap:anywhere]">{requirement.title}</p>
          <Button variant="ghost" size="icon" className="size-8 shrink-0 max-[640px]:size-11 aria-[current=page]:bg-primary/10 aria-[current=page]:text-primary"
            aria-label={t('requirements.workbench.manage')} title={t('requirements.workbench.manage')}
            aria-current={section === 'manage' ? 'page' : undefined} onClick={() => select('manage')}><Settings2 aria-hidden /></Button>
        </header>
        <section className="space-y-2 pl-2">
          <div className="flex items-center justify-between gap-1"><h2 className="text-sm"><MenuSectionLabel>{t('requirements.workbench.basic')}</MenuSectionLabel></h2>
            <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs tabular-nums">
              {priorityControl}
              {requirement.tracking.kind === 'leaf' && requirement.tracking.estimate ? <>
                <span aria-hidden>·</span><span title={t('requirements.lifecycle.difficulty', { points: requirement.tracking.estimate.difficulty })}><span className="sr-only">{t('task.difficulty')} </span>{requirement.tracking.estimate.difficulty}</span>
              </> : null}
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 text-xs"><span className="text-muted-foreground">{t('requirements.filters.status')}</span><RequirementStatusLabel status={requirement.status} /></div>
          <RequirementBudgetSummary requirement={requirement} onUnestimated={() => select('gaps')} />
          <p className="flex justify-between gap-1 text-xs text-muted-foreground">{t('requirements.meta.updated')} <time dateTime={requirement.updated_at} title={formatDateTime(requirement.updated_at, locale)}>{requirementUpdatedTime(requirement.updated_at, locale)}</time></p>
        </section>
        <nav aria-label={t('requirements.workbench.sections')} className="mt-2 border-t border-border pt-2 [&>*+*]:mt-2 [&>*+*]:border-t [&>*+*]:border-border [&>*+*]:pt-2">
          <h2>{entry(t('requirementBody.title'), 'default', section === 'default')}</h2>
          <RequirementMenuGroup title={t('requirements.workbench.ownedDocs')} count={owned.length} empty={t('requirements.workbench.emptyDocs')}>
            {owned.map(d => <li key={d.id}>{entry(documentTitle(d), { documentId: d.id }, selectedDoc?.id === d.id, <Badge variant="muted">{t(`docs.kind.${d.kind}`)}</Badge>)}</li>)}
          </RequirementMenuGroup>
          <h2>{entry(t('requirements.children.title'), 'children', section === 'children', childProgress)}</h2>
          <RequirementMulticaIssues inNavigation issues={requirement.multica_issues ?? []} />
          {references.error || references.status === 'loading' ? <section>
            <h2 className="px-2 text-sm"><MenuSectionLabel>{t('requirements.refs.title')}</MenuSectionLabel></h2>
            {references.error ? <div role="alert" className="ml-2 mt-1 rounded border border-destructive/25 bg-destructive-soft p-2 text-destructive">
              <p className="mb-1 break-words text-xs">{references.error.summary}</p>
              <Button className="min-h-8 max-[640px]:min-h-11" onClick={() => void references.reload()}>{t('common.retry')}</Button>
            </div> : <p role="status" className="pl-4 text-xs text-muted-foreground">{t('requirements.refs.loading')}</p>}
          </section>
            : targets.length ? <RequirementMenuGroup title={t('requirements.refs.title')} count={targets.length}>
              {targets.map(d => <li key={d.id}>{entry(d.title, { referenceId: d.id }, reference?.id === d.id, <Badge variant="muted">{t(`docs.kind.${d.kind}`)}</Badge>)}</li>)}
            </RequirementMenuGroup> : null}
          <h2>{entry(t('requirements.lifecycle.statusHistory'), 'history', section === 'history')}</h2>
        </nav>
        <div ref={setOutlineTarget} />
      </div>
    </WorkbenchPanel>
    <article ref={reader} className={isReaderSection ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'min-h-0 flex-1 overflow-auto'} aria-labelledby={isReaderSection ? undefined : 'requirement-page-title'}>
      <div className={isReaderSection ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'mx-auto max-w-4xl space-y-4 p-4 sm:p-6'}>
        {!isReaderSection ? (
          <h1 ref={heading} id="requirement-page-title" tabIndex={-1} className="break-words text-xl font-semibold text-heading">{label}</h1>
        ) : null}
        {errorPanel}
        {parent.error ? <Alert variant="error">{parent.error.summary}<Button onClick={() => void parent.reload()}>{t('common.retry')}</Button></Alert> : null}
        {requirement.archived_at && !isReaderSection ? <Alert>{t('requirements.archivedNotice')}</Alert> : null}
        {selectedDoc ? <RequirementDocumentReader key={`${selectedDoc.id}:${selectedDoc.latest_revision.id}`} id={selectedDoc.id} requirementId={requirement.id} requirementArchived={!!requirement.archived_at} outlineTarget={outlineTarget} onOutlineJump={workbench?.dismissMobilePanel} /> : null}
        {reference ? <RequirementDocumentReader key={reference.id} id={reference.id} outlineTarget={outlineTarget} onOutlineJump={workbench?.dismissMobilePanel} /> : null}
        {section === 'default' && <RequirementBodyPanel id={requirement.id} archived={!!requirement.archived_at} fixed={fixed}
          editRequest={editRequest} onCloseEditor={onCloseEditor} onSaved={onBodySaved} onAccessLost={onBodyAccessLost} onDirtyChange={onBodyDirty}
          outlineTarget={outlineTarget} onOutlineJump={workbench?.dismissMobilePanel} />}
        {section === 'children' ? <RequirementsTabContent parent={requirement} onOpen={onOpen} query={children} /> : null}
        {section === 'gaps' ? <UnestimatedLeaves requirement={requirement} onOpen={onOpen} /> : null}
        {section === 'history' ? <RequirementLog requirement={requirement} /> : null}
        {section === 'manage' ? title : null}
        {/* Retain per-label pending/unknown writes across sections without running
            the editor's read effects in the embedded document or status log. */}
        <Activity mode={section === 'manage' ? 'visible' : 'hidden'}>
          <ResourceLabels kind="requirements" heading="resource" id={requirement.id} title={requirement.title}
            editable={requirement.archived_at === null && isOpenRequirement(requirement.status)} />
        </Activity>
        {section === 'manage' ? <><div className="flex flex-wrap gap-1">{actions}</div>{description}{workflow}{documents}{related}</> : null}
      </div>
    </article>
    {confirmation}
    {(pending || blocker.state === 'blocked') && <ConfirmDialog open title={t('requirementBody.discard')} onCancel={() => { setPending(null); blocker.reset?.() }}
      onConfirm={() => {
        setPending(null)
        if (blocker.state === 'blocked') blocker.proceed()
        else pending?.leave()
      }}>{t('draftBusiness.discardBeforeSwitch')}</ConfirmDialog>}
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
    {tracking.kind === 'leaf' && isTimedRequirement(requirement.status) ? <p>{t('requirements.lifecycle.includesProvisional')}</p> : null}
    {missing > 0 ? <div className="flex items-center justify-end gap-1">
      {expected != null ? <span className="text-muted-foreground">{t('requirements.workbench.knownSubtotal')}</span> : null}
      <Button size="sm" className="min-h-8 max-[640px]:min-h-11 gap-1 px-1 text-warning hover:text-warning" variant="ghost"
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
  const query = useAsync(async (signal) => (await listRequirements(signal, 'all')).data, [requirement.id])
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
      // Open and Done leaves share the budget and missing-estimate population.
      const leaves = all.filter((row) => row.id !== requirement.id && reachable.has(row.id) && row.tracking.kind === 'leaf' && row.status !== 'cancelled' && row.tracking.estimate === null)
      return leaves.length ? <ul className="divide-y divide-border">{leaves.map((row) => <li key={row.id} className="flex items-center justify-between gap-2 py-1">
        <div className="flex min-w-0 flex-wrap items-center">
          <Button variant="ghost" onClick={() => onOpen(row.id)}>{row.title}</Button><RequirementStatusLabel status={row.status} />
        </div><ReferenceCopyMenu type="requirement" id={row.id} />
      </li>)}</ul> : <p className="text-sm text-muted-foreground">{t('requirements.workbench.noUnestimatedLeaves')}</p>
    }}</LifecycleQuery>
  </section>
}
