import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { Archive } from 'lucide-react'
import { listKnowledge, type Habit } from '@/api/knowledge'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { InlineMarkdown } from '@/components/docs/InlineMarkdown'
import { PageHeader } from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ui/empty-state'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { AuditEvent, KnowledgeError, KnowledgeLoading } from './KnowledgeUI'
import { LibraryFilterPanel, LibraryResults } from './LibraryFilters'
import { useLibraryFilters } from './useLibraryFilters'
import { SessionBoundary } from './cases/CaseUI'
import { KnowledgeRecord } from './KnowledgeRecord'
import { habitDisplaySummary } from './habitDisplayName'

function HabitSummary({ habit }: { habit: Habit }) {
  const { text, format } = habitDisplaySummary(habit)
  if (format === 'markdown') return <InlineMarkdown text={text} renderLinks={false} />
  return format === 'code' ? <code>{text}</code> : text
}

function HabitStatuses({ habit }: { habit: Habit }) {
  const t = useT()
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge variant={habit.confirmed_at ? 'success' : 'warning'}>
        {t(habit.confirmed_at ? 'knowledge.confirmed' : 'knowledge.pending')}
      </Badge>
      <Badge variant="muted" className="gap-1">
        {habit.archived_at && <Archive aria-hidden className="size-3" />}
        {t(habit.archived_at ? 'knowledge.archived' : 'knowledge.active')}
      </Badge>
    </div>
  )
}

function HabitList() {
  const t = useT()
  const [params] = useSearchParams()
  const filters = useLibraryFilters()
  const query = useAsync(signal => listKnowledge('habit', filters.query, signal), [filters.query])
  // Invalid legacy filter parameters must remain removable on a 422.
  const labels = query.data?.labels ?? (query.error?.status === 422 ? [] : null)

  return (
    <div className="space-y-5">
      <WorkbenchLocation ancestors={[]} current={t('knowledge.habits')} />
      <LibraryFilterPanel filters={filters} labels={labels} />
      <PageHeader title={t('knowledge.habits')} />
      <LibraryResults filters={filters} labels={labels} title={t('knowledge.habits')}>
        {query.status === 'loading' && <KnowledgeLoading />}
        {query.status === 'error' && <KnowledgeError error={query.error} retry={() => void query.reload()} />}
        {query.status === 'success' && (query.data.records.length === 0
          ? <EmptyState title={t('knowledge.habit.empty')} />
          : (
            <ul className="m-0 divide-y divide-border rounded border border-border bg-card p-0">
              {query.data.records.map((habit) => (
                <li key={habit.id}>
                  <Link
                    to={`/habits/${encodeURIComponent(habit.id)}${params.size ? `?${params}` : ''}`}
                    className="flex flex-col gap-1.5 px-3 py-2 text-inherit no-underline hover:bg-muted/60 hover:no-underline"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <HabitStatuses habit={habit} />
                      <AuditEvent label={t('knowledge.registered')} timestamp={habit.registered_at} />
                    </div>
                    <p className="m-0 line-clamp-2 whitespace-pre-wrap text-[0.95rem] leading-relaxed text-card-foreground">
                      <HabitSummary habit={habit} />
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          ))}
      </LibraryResults>
    </div>
  )
}

export function HabitsPage() {
  const { habitId } = useParams()
  const { key } = useLocation()
  return habitId ? <SessionBoundary><KnowledgeRecord key={key} kind="habit" id={habitId} /></SessionBoundary> : <HabitList />
}
