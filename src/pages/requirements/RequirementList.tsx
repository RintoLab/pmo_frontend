import { useRequirementCards } from '@/hooks/RequirementCardsContext'
import { ChevronRight, Folder, GitBranch } from 'lucide-react'
import { formatPriority } from '@/components/board/format'
import { Badge } from '@/components/ui/badge'
import { MarkdownSummary } from '@/components/docs/MarkdownContent'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { Requirement, RequirementProject } from '@/types/requirements'
import { RequirementWorkload } from './RequirementWorkload'
import { RequirementStatusBadge } from './RequirementStatusBadge'

export function RequirementList({ items, compact = false, showProject = false }: {
  items: { requirement: Requirement; project: RequirementProject }[]
  compact?: boolean
  showProject?: boolean
}) {
  const { t } = useI18n()
  const cards = useRequirementCards()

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
