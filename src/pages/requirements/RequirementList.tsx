import { useId, useState } from 'react'
import { listRequirements } from '@/api/requirements'
import { useAsync } from '@/hooks/useAsync'
import { useRequirementCards } from '@/hooks/RequirementCardsContext'
import { ChevronDown, ChevronRight, Folder, GitBranch } from 'lucide-react'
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

  if (presentation === 'rows') return <ul className="divide-y divide-border rounded-xl border border-border bg-card p-2" aria-label={t('requirements.title')}>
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

type RowProps = { requirement: Requirement; project: RequirementProject; showProject: boolean; sort?: RequirementSort }

function RequirementRow({ requirement, project, showProject, sort }: RowProps) {
  const { t } = useI18n()
  const cards = useRequirementCards()
  const [expanded, setExpanded] = useState(false)
  const childrenId = useId()
  const hasChildren = requirement.child_count > 0

  return <li className="min-w-0">
    <div className="flex items-center gap-2 rounded-lg px-3 py-3 hover:bg-muted/40">
      {hasChildren ? <button type="button" aria-expanded={expanded} aria-controls={expanded ? childrenId : undefined}
        aria-label={t(expanded ? 'project.tasks.collapse' : 'project.tasks.expand', { title: requirement.title })}
        onClick={() => setExpanded((value) => !value)} className="shrink-0 cursor-pointer rounded p-1 text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
        {expanded ? <ChevronDown aria-hidden className="size-4" /> : <ChevronRight aria-hidden className="size-4" />}
      </button> : <span aria-hidden className="w-6 shrink-0" />}
      <button type="button" aria-haspopup="dialog"
        onClick={() => cards.open({ slug: project.slug, id: requirement.id, title: requirement.title })}
        className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-2 rounded text-left focus-visible:ring-2 focus-visible:ring-ring">
        <span className="min-w-0 flex-1 basis-48 break-words text-sm font-medium text-heading [overflow-wrap:anywhere]">{requirement.title}</span>
        <span className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
          {showProject ? <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 text-xs text-muted-foreground"><Folder aria-hidden className="size-3 shrink-0" /><span className="truncate">{project.name}</span></span> : null}
          <RequirementStatusBadge status={requirement.status} />
          <Badge variant="muted" title={t(`task.priority.${requirement.priority}`)}>{formatPriority(requirement.priority)}</Badge>
          {hasChildren ? <span className="text-xs tabular-nums text-muted-foreground">{t('requirements.children.count', { count: requirement.child_count })}</span> : null}
        </span>
      </button>
    </div>
    {hasChildren && expanded ? <div id={childrenId} className="ml-5 border-l border-border pl-2 sm:ml-6 sm:pl-3">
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
    {query.data ? <ul>{query.data.map((child) => <RequirementRow key={child.id} requirement={child} project={project} showProject={showProject} sort={sort} />)}</ul> : null}
  </>
}
