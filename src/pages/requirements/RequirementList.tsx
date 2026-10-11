import { useId, useState } from 'react'
import { listRequirements } from '@/api/requirements'
import { useAsync } from '@/hooks/useAsync'
import { useRequirementCards } from '@/hooks/RequirementCardsContext'
import { ChartNoAxesColumnIncreasing, ChevronDown, ChevronRight, CircleCheck, CircleDashed, CircleDot, CircleSlash, FileText, Folder, GitBranch } from 'lucide-react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { formatPriority } from '@/components/board/format'
import { Badge } from '@/components/ui/badge'
import { MarkdownSummary } from '@/components/docs/MarkdownContent'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { Requirement, RequirementProject, RequirementSort } from '@/types/requirements'
import { RequirementWorkload } from './RequirementWorkload'
import { RequirementStatusBadge } from './RequirementStatusBadge'

export function RequirementList({ items, compact = false, showProject = false, presentation = 'summary', sort }: {
  items: { requirement: Requirement; project: RequirementProject }[]
  compact?: boolean
  showProject?: boolean
  presentation?: 'summary' | 'rows'
  sort?: RequirementSort
}) {
  const { t } = useI18n()
  const cards = useRequirementCards()

  if (presentation === 'rows') return <ul className="@container/requirements space-y-1.5 rounded-[18px] border border-border/70 bg-muted/60 p-1.5" aria-label={t('requirements.title')}>
    {items.map(({ requirement, project }) => <RequirementRow key={requirement.id} requirement={requirement} project={project} showProject={showProject} sort={sort} />)}
  </ul>

  return <ul className={cn('divide-y divide-border/70', compact ? '-mx-2' : 'overflow-hidden rounded-xl border border-border bg-card')}>
    {items.map(({ requirement, project }) => <li key={requirement.id} className="flex items-center">
      <button type="button" aria-haspopup="dialog"
        onClick={() => cards.open({ slug: project.slug, id: requirement.id, title: requirement.title })}
        className={cn('group flex flex-1 min-w-0 cursor-pointer text-left items-center gap-3 text-inherit no-underline transition-colors outline-none hover:bg-muted/60 hover:no-underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary', compact ? 'rounded-md px-2 py-3' : 'px-5 py-4')}
      >
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="break-words text-[0.9rem] font-medium text-heading [overflow-wrap:anywhere]">{requirement.title}</span>
            <RequirementStatusBadge status={requirement.status} />
            <Badge variant="muted" title={t(`task.priority.${requirement.priority}`)}>{formatPriority(requirement.priority)}</Badge>
          </div>
          <p className="line-clamp-1 break-words text-[0.8rem] text-muted-foreground"><MarkdownSummary text={requirement.description?.trim() ? requirement.description : t('common.noDescription')} /></p>
          <RequirementWorkload workload={requirement.workload} />
          {showProject || requirement.child_count > 0 ? <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.75rem] text-muted-foreground">
            {showProject ? <span className="flex min-w-0 items-center gap-1.5"><Folder aria-hidden className="size-3 shrink-0" /><span className="truncate">{project.name}</span></span> : null}
            {requirement.child_count > 0 ? <span className="flex items-center gap-1.5"><GitBranch aria-hidden className="size-3" />{t('requirements.children.count', { count: requirement.child_count })}</span> : null}
          </div> : null}
        </div>
        <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-heading" />
      </button>
    </li>)}
  </ul>
}

type RowProps = { requirement: Requirement; project: RequirementProject; showProject: boolean; sort?: RequirementSort; nested?: boolean }

const rowStatusIcons = { draft: CircleDashed, active: CircleDot, completed: CircleCheck, cancelled: CircleSlash }

function RequirementRow({ requirement, project, showProject, sort, nested = false }: RowProps) {
  const { t } = useI18n()
  const cards = useRequirementCards()
  const [expanded, setExpanded] = useState(false)
  const childrenId = useId()
  const hasChildren = requirement.child_count > 0
  const StatusIcon = rowStatusIcons[requirement.status]

  return <li className={cn('min-w-0', !nested && 'rounded-xl bg-card shadow-xs')}>
    <div className={cn('group/row flex min-w-0 items-center gap-2 rounded-xl pr-3 pl-2 transition-colors hover:bg-muted/40 @xl/requirements:pr-4 @xl/requirements:pl-3', nested && 'pr-0 pl-0 @xl/requirements:pr-0 @xl/requirements:pl-0')}>
      {hasChildren ? <button type="button" aria-expanded={expanded} aria-controls={expanded ? childrenId : undefined}
        aria-label={t(expanded ? 'project.tasks.collapse' : 'project.tasks.expand', { title: requirement.title })}
        onClick={() => setExpanded((value) => !value)} className={cn('grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/25', expanded && 'bg-primary/8 text-primary hover:bg-primary/12')}>
        {expanded ? <ChevronDown aria-hidden className="size-3.5" /> : <ChevronRight aria-hidden className="size-3.5" />}
      </button> : <span aria-hidden className="grid size-7 shrink-0 place-items-center text-muted-foreground/60"><FileText className="size-3.5" /></span>}
      <button type="button" aria-haspopup="dialog"
        onClick={() => cards.open({ slug: project.slug, id: requirement.id, title: requirement.title })}
        className={cn('grid min-w-0 flex-1 cursor-pointer grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1 rounded-lg py-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/25 @xl/requirements:grid-cols-[minmax(0,1fr)_auto_auto_14px]', nested && '@xl/requirements:py-2.5')}>
        <span className={cn('col-span-3 col-start-1 row-start-1 min-w-0 break-words text-sm font-medium text-heading [overflow-wrap:anywhere] @xl/requirements:col-span-1', nested && 'text-[0.8125rem] font-normal')}>{requirement.title}</span>
        {showProject ? <span className="col-start-1 row-start-2 inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"><Folder aria-hidden className="size-3 shrink-0" /><span className="truncate">{project.name}</span></span> : null}
        <span className={cn('col-start-2 row-start-2 inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground @xl/requirements:row-start-1', requirement.status === 'active' && 'text-primary', requirement.status === 'completed' && 'text-success')}>
          <StatusIcon aria-hidden className="size-3 shrink-0" />{t(`requirements.status.${requirement.status}`)}
        </span>
        <span title={t(`task.priority.${requirement.priority}`)} className={cn('col-start-3 row-start-2 inline-flex items-center justify-center gap-1 justify-self-start rounded-md bg-muted px-1.5 py-0.5 text-[0.6875rem] font-medium text-muted-foreground tabular-nums @xl/requirements:row-start-1', requirement.priority === 1 && 'bg-destructive-soft text-destructive')}>
          <ChartNoAxesColumnIncreasing aria-hidden className="hidden size-3 @xl/requirements:block" />{formatPriority(requirement.priority)}
        </span>
        {hasChildren ? <span className="col-span-3 col-start-1 row-start-3 inline-flex items-center gap-1 text-[0.6875rem] text-muted-foreground tabular-nums @xl/requirements:col-span-2 @xl/requirements:col-start-2 @xl/requirements:row-start-2"><GitBranch aria-hidden className="size-3 shrink-0" />{t('requirements.children.count', { count: requirement.child_count })}</span> : null}
        <ChevronRight aria-hidden className="col-start-4 row-span-2 row-start-1 hidden size-3.5 text-muted-foreground/60 transition-colors group-hover/row:text-heading @xl/requirements:block" />
      </button>
    </div>
    {hasChildren && expanded ? <div id={childrenId} className="ml-5 pr-3 pb-1.5 @xl/requirements:ml-9 @xl/requirements:pr-4">
      <RequirementChildren requirement={requirement} project={project} showProject={showProject} sort={sort} />
    </div> : null}
  </li>
}

function RequirementChildren({ requirement, project, showProject, sort }: RowProps) {
  const { t } = useI18n()
  const cards = useRequirementCards()
  const query = useAsync(async (signal) => (await listRequirements(project.slug, signal, requirement.id, sort)).data,
    [project.slug, requirement.id, sort, cards.revision])

  return <>
    {query.error ? <Alert variant="error" title={t('common.loadFailed')}>{query.error.summary}<Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></Alert> : null}
    {!query.data && query.status === 'loading' ? <Spinner /> : null}
    {query.data ? <ul className="space-y-0.5">{query.data.map((child) => <RequirementRow key={child.id} requirement={child} project={project} showProject={showProject} sort={sort} nested />)}</ul> : null}
  </>
}
