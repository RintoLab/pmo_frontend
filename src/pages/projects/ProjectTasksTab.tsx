import { useId, useMemo } from 'react'
import { useTreeExpansion } from '@/hooks/useTreeExpansion'
import { TreeExpansionControls } from '@/components/ui/tree-expansion-controls'
import { Archive, ChevronDown, ChevronRight, Circle, CircleCheck, CircleDashed, CircleDot, CircleSlash, Clock3, GitBranch, ListTodo } from 'lucide-react'
import { listProjectTasks } from '@/api/tasks'
import { getRequirement, listRequirements } from '@/api/requirements'
import { TaskCardDetail } from '@/components/board/TaskCardDetail'
import { formatMinutes, STATUS_LABEL_KEY, statusBadgeVariant } from '@/components/board/format'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useRequirementCards } from '@/hooks/RequirementCardsContext'
import { useSearchParamOverlay } from '@/hooks/useSearchParamOverlay'
import { useI18n } from '@/i18n/context'
import { tasksToDetailCards } from '@/lib/boardFromTasks'
import { requirementTaskGroups, type RequirementTaskGroup } from '@/lib/requirementTaskGroups'
import { cn } from '@/lib/utils'
import { RequirementPriorityLabel, RequirementStatusLabel } from '@/pages/requirements/RequirementListIndicators'
import type { Project } from '@/types/api'

const taskStatusIcons = { backlog: CircleDashed, todo: Circle, in_progress: CircleDot, pending_review: Clock3, done: CircleCheck, cancelled: CircleSlash }

export function ProjectTasksTab({ project }: { project: Project }) {
  const { t } = useI18n()
  const requirementCards = useRequirementCards()
  const groupIdPrefix = useId()
  const { value: selectedId, open: openTask, close: closeTask } = useSearchParamOverlay('task')
  const query = useAsync(async (signal) => {
    const [tasks, requirements] = await Promise.all([
      listProjectTasks(project.slug, {}, signal), listRequirements(project.slug, signal, 'all'),
    ])
    const byId = new Map(requirements.data.map((requirement) => [requirement.id, requirement]))
    // Collection reads omit archives. Resolve task owners and all missing ancestors
    // so historical tasks keep their names and their place in the requirement tree.
    const missing = new Set(tasks.data.map((task) => task.requirement_id))
    for (const requirement of byId.values()) if (requirement.parent_id) missing.add(requirement.parent_id)
    while (missing.size) {
      const batch = [...missing].slice(0, 8)
      const resolved = await Promise.all(batch.filter((id) => !byId.has(id)).map(async (id) => (await getRequirement(project.slug, id, signal)).data))
      for (const id of batch) missing.delete(id)
      for (const requirement of resolved) {
        byId.set(requirement.id, requirement)
        if (requirement.parent_id && !byId.has(requirement.parent_id)) missing.add(requirement.parent_id)
      }
    }
    return { tasks: tasks.data, requirements: [...byId.values()] }
  }, [project.slug, requirementCards.revision])
  const groups = useMemo(() => requirementTaskGroups(query.data?.requirements ?? [], query.data?.tasks ?? []), [query.data])
  const cards = useMemo(() => tasksToDetailCards(query.data?.tasks ?? []), [query.data])
  const selectedTask = query.data?.tasks.find((task) => task.id === selectedId)
  const owner = query.data?.requirements.find((requirement) => requirement.id === selectedTask?.requirement_id)

  const expansion = useTreeExpansion()
  function renderGroup(group: RequirementTaskGroup, nested = false) {
    const collapsed = !expansion.isExpanded(group.requirement.id)
    const { requirement, children, tasks, taskCount } = group
    const childrenId = `${groupIdPrefix}-${requirement.id}`
    return <li key={requirement.id} className={cn('min-w-0', !nested && 'rounded-xl bg-card shadow-xs')}>
      <div className={cn('group/row flex min-w-0 items-center gap-2 rounded-xl pr-3 pl-2 transition-colors hover:bg-muted/40 @xl/requirements:pr-4 @xl/requirements:pl-3', nested && 'pr-0 pl-0 @xl/requirements:pr-0 @xl/requirements:pl-0')}>
        <button type="button" aria-expanded={!collapsed} aria-controls={collapsed ? undefined : childrenId} aria-label={t(collapsed ? 'project.tasks.expand' : 'project.tasks.collapse', { title: requirement.title })}
          onClick={() => expansion.toggle(requirement.id)} className={cn('grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/25', !collapsed && 'bg-primary/8 text-primary hover:bg-primary/12')}>
          {collapsed ? <ChevronRight aria-hidden className="size-3.5" /> : <ChevronDown aria-hidden className="size-3.5" />}
        </button>
        <button type="button" aria-haspopup="dialog" onClick={() => requirementCards.open({ slug: project.slug, id: requirement.id, title: requirement.title })}
          className={cn('grid min-w-0 flex-1 cursor-pointer grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1 rounded-lg py-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/25 @xl/requirements:grid-cols-[minmax(0,1fr)_auto_auto_14px]', nested && '@xl/requirements:py-2.5')}>
          <span className={cn('col-span-3 col-start-1 row-start-1 min-w-0 break-words text-sm font-medium text-heading [overflow-wrap:anywhere] @xl/requirements:col-span-1', nested && 'text-[0.8125rem] font-normal')}>{requirement.title}</span>
          <span className="col-start-1 row-start-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[0.6875rem] text-muted-foreground">
            <span className="inline-flex items-center gap-1 tabular-nums"><ListTodo aria-hidden className="size-3 shrink-0" />{t('project.tasks.count', { count: taskCount })}</span>
            {requirement.archived_at ? <span className="inline-flex items-center gap-1"><Archive aria-hidden className="size-3 shrink-0" />{t('status.archived')}</span> : null}
          </span>
          <RequirementStatusLabel stage={requirement.stage} status={requirement.status} className="col-start-2 row-start-2 @xl/requirements:row-start-1" />
          <RequirementPriorityLabel priority={requirement.priority} className="col-start-3 row-start-2 @xl/requirements:row-start-1" />
          <ChevronRight aria-hidden className="col-start-4 row-span-2 row-start-1 hidden size-3.5 text-muted-foreground/60 transition-colors group-hover/row:text-heading @xl/requirements:block" />
        </button>
      </div>
      {!collapsed ? <div id={childrenId} className="ml-5 space-y-1 pr-3 pb-1.5 @xl/requirements:ml-9 @xl/requirements:pr-4">
        {tasks.length ? <ul className="space-y-1 rounded-xl bg-muted/30 p-1">{tasks.map((task) => {
          const card = cards.get(task.id)!
          const StatusIcon = taskStatusIcons[card.status]
          return <li key={task.id}><button type="button" aria-haspopup="dialog" onClick={() => openTask(task.id)}
            className="group flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-3 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/25">
            <span aria-hidden className="grid size-7 shrink-0 place-items-center text-muted-foreground/60"><ListTodo className="size-3.5" /></span>
            <span className="min-w-0 flex-1 space-y-1">
              <span className="block break-words text-[0.8125rem] text-heading [overflow-wrap:anywhere]">{task.title}</span>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.6875rem] text-muted-foreground">
                <Badge variant={statusBadgeVariant(card.status)} className="gap-1.5 bg-transparent p-0 text-[0.6875rem] font-normal"><StatusIcon aria-hidden className="size-3 shrink-0" />{t(STATUS_LABEL_KEY[card.status])}</Badge>
                <span className="inline-flex min-w-0 max-w-full items-center gap-1"><GitBranch aria-hidden className="size-3 shrink-0" /><span className="truncate">{project.repos.find((repo) => repo.id === task.repo_id)?.name ?? task.repo_id}</span></span>
                <span className="inline-flex items-center gap-1"><Clock3 aria-hidden className="size-3 shrink-0" />{task.estimate ? formatMinutes(task.estimate.expected) : t('requirements.workload.unestimated')}</span>
              </span>
            </span>
            <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-heading" />
          </button></li>
        })}</ul> : null}
        {children.length ? <ul className="space-y-0.5">{children.map((child) => renderGroup(child, true))}</ul> : null}
        {!tasks.length && !children.length ? <p className="px-2 pt-1 pb-3 text-xs text-muted-foreground">{t('project.tasks.noTasks')}</p> : null}
      </div> : null}
    </li>
  }

  return <div className="min-w-0 space-y-4">
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <h2 className="font-[family-name:var(--ui)] text-lg font-semibold tracking-tight text-heading">{t('project.tab.tasks')}</h2>
        {query.data ? <span className="text-xs text-muted-foreground tabular-nums">{query.data.tasks.length}</span> : null}
        {groups.length ? <><span aria-hidden className="mx-1 h-3 w-px bg-border" /><TreeExpansionControls {...expansion} /></> : null}
      </div>
      <p className="text-xs text-muted-foreground">{t('project.tasks.subtitle')}</p>
    </div>
    {query.error ? <Alert variant="error" title={t('common.loadFailed')}>{query.error.summary}<div className="mt-2"><Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></div></Alert> : null}
    {!query.data && query.status === 'loading' ? <Spinner /> : null}
    {query.data && groups.length === 0 ? <div className="rounded-[18px] border border-border/70 bg-muted/60 p-1.5"><p className="rounded-xl bg-card p-8 text-center text-sm text-muted-foreground shadow-xs">{t('project.tasks.empty')}</p></div> : null}
    {groups.length ? <ul className="@container/requirements space-y-1.5 rounded-[18px] border border-border/70 bg-muted/60 p-1.5" aria-label={t('project.tab.tasks')}>{groups.map((group) => renderGroup(group))}</ul> : null}
    <TaskCardDetail card={selectedId ? cards.get(selectedId) ?? null : null} cardsById={cards}
      live={project.status === 'active' && !!owner && !owner.archived_at}
      onClose={closeTask} onOpenCard={openTask} onMutated={requirementCards.changed} />
  </div>
}
