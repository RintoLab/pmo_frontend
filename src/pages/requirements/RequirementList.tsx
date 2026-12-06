import { useId, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { requirementDetailPath } from './requirementWorkspaceLocation'
import { useTreeExpansion } from '@/hooks/useTreeExpansion'
import { TreeExpansionControls } from '@/components/ui/tree-expansion-controls'
import { listRequirements } from '@/api/requirements'
import { useAsync } from '@/hooks/useAsync'
import { useRequirementCards } from '@/hooks/RequirementCardsContext'
import { ChevronDown, ChevronRight, FileText, Folder, GitBranch } from 'lucide-react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { formatPriority } from '@/components/board/format'
import { Badge } from '@/components/ui/badge'
import { MarkdownSummary } from '@/components/docs/MarkdownContent'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { Requirement, RequirementProject, RequirementSort } from '@/types/requirements'
import { RequirementTrackingSummary } from './RequirementTrackingSummary'
import { RequirementPriorityLabel, RequirementStatusLabel, RequirementDifficultyBadge } from './RequirementListIndicators'

export function RequirementList({ items, compact = false, soft = false, showProject = false, presentation = 'summary', sort, renderHeader, onOpen }: {
  items: { requirement: Requirement; project: RequirementProject }[]
  compact?: boolean
  soft?: boolean
  showProject?: boolean
  presentation?: 'summary' | 'rows'
  sort?: RequirementSort
  renderHeader?: (expansionControl: ReactNode) => ReactNode
  onOpen?: (id: string) => void
}) {
  const { t } = useI18n()
  const cards = useRequirementCards()
  const expansion = useTreeExpansion()
  const expansionControl = items.some(({ requirement }) => requirement.child_count > 0) ? <TreeExpansionControls {...expansion} /> : null

  if (presentation === 'rows') return <div className="space-y-2">
    {renderHeader ? renderHeader(expansionControl) : expansionControl}
    <ul className="@container/requirements space-y-1.5 rounded-[18px] border border-border/70 bg-muted/60 p-1.5" aria-label={t('requirements.title')}>
      {items.map(({ requirement, project }) => <RequirementRow key={requirement.id} requirement={requirement} project={project} showProject={showProject} sort={sort} expansion={expansion} />)}
    </ul>
  </div>

  const softSummary = soft && !compact
  const RowTarget = onOpen ? Link : 'button'

  return <ul className={softSummary ? '@container/requirements space-y-1.5 rounded-[18px] border border-border/70 bg-muted/60 p-1.5' : cn('divide-y divide-border/70', compact ? '-mx-2' : 'overflow-hidden rounded-xl border border-border bg-card')}>
    {items.map(({ requirement, project }) => <li key={requirement.id} className={cn('flex items-center', softSummary && 'min-w-0 rounded-xl bg-card shadow-xs')}>
      <RowTarget to={onOpen ? requirementDetailPath(requirement.id) : undefined!} type={onOpen ? undefined : 'button'} aria-haspopup={onOpen ? undefined : 'dialog'}
        onClick={(event) => {
          if (!onOpen) cards.open({ slug: project.slug, id: requirement.id, title: requirement.title })
          else if (event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            event.preventDefault()
            onOpen(requirement.id)
          }
        }}
        className={cn('group flex flex-1 min-w-0 cursor-pointer text-left items-center gap-3 text-inherit no-underline transition-colors outline-none hover:bg-muted/60 hover:no-underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary', compact ? 'rounded-md px-2 py-3' : 'px-5 py-4', softSummary && 'rounded-xl px-4 hover:bg-muted/40')}
      >
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={cn('break-words text-[0.9rem] font-medium text-heading [overflow-wrap:anywhere]', softSummary && 'min-w-0 flex-1 basis-48 text-sm')}>{requirement.title}</span>
            {softSummary ? <span className="inline-flex items-center gap-3">
              <RequirementStatusLabel status={requirement.status} />
              <RequirementPriorityLabel priority={requirement.priority} />
            </span> : <>
              <RequirementStatusLabel status={requirement.status} />
              <Badge variant="muted" title={t(`task.priority.${requirement.priority}`)}>{formatPriority(requirement.priority)}</Badge>
            </>}
          </div>
          {compact && onOpen ? <RequirementDifficultyBadge tracking={requirement.tracking} /> : <><p className="line-clamp-1 break-words text-[0.8rem] text-muted-foreground"><MarkdownSummary text={requirement.description?.trim() ? requirement.description : t('common.noDescription')} /></p>
          <RequirementTrackingSummary tracking={requirement.tracking} /></>}
          {showProject || requirement.child_count > 0 ? <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.75rem] text-muted-foreground">
            {showProject ? <span className="flex min-w-0 items-center gap-1.5"><Folder aria-hidden className="size-3 shrink-0" /><span className="truncate">{project.name}</span></span> : null}
            {requirement.child_count > 0 ? <span className="flex items-center gap-1.5"><GitBranch aria-hidden className="size-3" />{t('requirements.children.count', { count: requirement.child_count })}</span> : null}
          </div> : null}
        </div>
        <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-heading" />
      </RowTarget>
    </li>)}
  </ul>
}

type RowProps = { requirement: Requirement; project: RequirementProject; showProject: boolean; sort?: RequirementSort; nested?: boolean; expansion: ReturnType<typeof useTreeExpansion> }

function RequirementRow({ requirement, project, showProject, sort, nested = false, expansion }: RowProps) {
  const { t } = useI18n()
  const cards = useRequirementCards()
  const expanded = expansion.isExpanded(requirement.id)
  const childrenId = useId()
  const hasChildren = requirement.child_count > 0

  return <li className={cn('min-w-0', !nested && 'rounded-xl bg-card shadow-xs')}>
    <div className={cn('group/row flex min-w-0 items-center gap-2 rounded-xl pr-3 pl-2 transition-colors hover:bg-muted/40 @xl/requirements:pr-4 @xl/requirements:pl-3', nested && 'pr-0 pl-0 @xl/requirements:pr-0 @xl/requirements:pl-0')}>
      {hasChildren ? <button type="button" aria-expanded={expanded} aria-controls={expanded ? childrenId : undefined}
        aria-label={t(expanded ? 'project.tasks.collapse' : 'project.tasks.expand', { title: requirement.title })}
        onClick={() => expansion.toggle(requirement.id)} className={cn('grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/25', expanded && 'bg-primary/8 text-primary hover:bg-primary/12')}>
        {expanded ? <ChevronDown aria-hidden className="size-3.5" /> : <ChevronRight aria-hidden className="size-3.5" />}
      </button> : <span aria-hidden className="grid size-7 shrink-0 place-items-center text-muted-foreground/60"><FileText className="size-3.5" /></span>}
      <button type="button" aria-haspopup="dialog"
        onClick={() => cards.open({ slug: project.slug, id: requirement.id, title: requirement.title })}
        className={cn('grid min-w-0 flex-1 cursor-pointer grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1 rounded-lg py-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/25 @xl/requirements:grid-cols-[minmax(0,1fr)_auto_auto_14px]', nested && '@xl/requirements:py-2.5')}>
        <span className={cn('col-span-3 col-start-1 row-start-1 min-w-0 break-words text-sm font-medium text-heading [overflow-wrap:anywhere] @xl/requirements:col-span-1', nested && 'text-[0.8125rem] font-normal')}>{requirement.title}</span>
        {showProject ? <span className="col-start-1 row-start-2 inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"><Folder aria-hidden className="size-3 shrink-0" /><span className="truncate">{project.name}</span></span> : null}
        <RequirementStatusLabel status={requirement.status} className="col-start-2 row-start-2 @xl/requirements:row-start-1" />
        <RequirementPriorityLabel priority={requirement.priority} className="col-start-3 row-start-2 @xl/requirements:row-start-1" />
        <span className="col-span-3 col-start-1 row-start-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 @xl/requirements:row-start-2">
          <RequirementTrackingSummary tracking={requirement.tracking} />
          {hasChildren ? <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><GitBranch aria-hidden className="size-3 shrink-0" />{t('requirements.children.count', { count: requirement.child_count })}</span> : null}
        </span>
        <ChevronRight aria-hidden className="col-start-4 row-span-2 row-start-1 hidden size-3.5 text-muted-foreground/60 transition-colors group-hover/row:text-heading @xl/requirements:block" />
      </button>
    </div>
    {hasChildren && expanded ? <div id={childrenId} className="ml-5 pr-3 pb-1.5 @xl/requirements:ml-9 @xl/requirements:pr-4">
      <RequirementChildren requirement={requirement} project={project} showProject={showProject} sort={sort} expansion={expansion} />
    </div> : null}
  </li>
}

function RequirementChildren({ requirement, project, showProject, sort, expansion }: RowProps) {
  const { t } = useI18n()
  const cards = useRequirementCards()
  const query = useAsync(async (signal) => (await listRequirements(project.slug, signal, requirement.id, sort)).data,
    [project.slug, requirement.id, sort, cards.revision])

  return <>
    {query.error ? <Alert variant="error" title={t('common.loadFailed')}>{query.error.summary}<Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></Alert> : null}
    {!query.data && query.status === 'loading' ? <Spinner /> : null}
    {query.data ? <ul className="space-y-0.5">{query.data.map((child) => <RequirementRow key={child.id} requirement={child} project={project} showProject={showProject} sort={sort} expansion={expansion} nested />)}</ul> : null}
  </>
}
