import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Archive, BookOpen, ChevronLeft, Layers, ScrollText, Stamp } from 'lucide-react'
import { confirmSkill, getKnowledge, listKnowledge, type Habit, type Skill } from '@/api/knowledge'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { MarkdownSummary } from '@/components/docs/MarkdownContent'
import { PageHeader } from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import {
  AuditEvent, ConfirmationFeedback, KnowledgeError, KnowledgeLoading, RecordChanges, RecordLabels,
  RecordBody, RecordSection, RecordText, SourceDetails,
} from './KnowledgeUI'
import { LibraryFilterPanel, LibraryResults } from './LibraryFilters'
import { useLibraryFilters } from './useLibraryFilters'
import { LibraryPanel } from './LibraryPanel'
import { useConfirmationAction } from './useConfirmationAction'
import { KnowledgeRecord } from './KnowledgeRecord'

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
  const { confirmed, archived, labelId } = filters
  const query = useAsync(signal => listKnowledge('habit', { confirmed, archived, labelId }, signal), [confirmed, archived, labelId])
  const labels = query.data?.labels ?? []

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
                      <MarkdownSummary text={habit.body} />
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

function BackLink({ to }: { to: string }) {
  const t = useT()
  return (
    <Link
      to={to}
      className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground no-underline transition-colors hover:text-primary hover:no-underline"
    >
      <ChevronLeft aria-hidden className="size-4" />{t('common.backToList')}
    </Link>
  )
}

export function HabitsPage() {
  const { habitId } = useParams()
  return habitId ? <KnowledgeRecord key={habitId} kind="habit" id={habitId} /> : <HabitList />
}

function SkillList() {
  const t = useT()
  const query = useAsync(signal => listKnowledge('skill', {}, signal))
  return (
    <div className="space-y-5">
      <LibraryPanel />
      <WorkbenchLocation ancestors={[]} current={t('knowledge.skills')} />
      <PageHeader title={t('knowledge.skills')} />
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={() => void query.reload()} />}
      {query.status === 'success' && (query.data.records.length === 0
        ? <EmptyState title={t('knowledge.skill.empty')} />
        : (
          <ul className="m-0 divide-y divide-border rounded border border-border bg-card p-0">
            {query.data.records.map((skill) => (
              <li key={skill.id}>
                <Link
                  to={`/skills/${encodeURIComponent(skill.id)}`}
                  className="flex min-w-0 flex-col gap-1.5 px-3 py-2 text-inherit no-underline hover:bg-muted/60 hover:no-underline"
                >
                  <span className="flex items-center gap-2 font-semibold text-heading">
                    <Layers aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{skill.name}</span>
                    <SkillStatus skill={skill} />
                  </span>
                  <span className="flex min-w-0 items-start gap-1.5 text-sm text-muted-foreground">
                    <BookOpen aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{skill.artifact_ref}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ))}
    </div>
  )
}

function SkillStatus({ skill }: { skill: Skill }) {
  const t = useT()
  return <Badge variant={skill.approved ? 'success' : 'warning'}>
    {t(skill.approved ? 'knowledge.confirmed' : 'knowledge.pending')}
  </Badge>
}

function SkillRecord({ id }: { id: string }) {
  const t = useT()
  const query = useAsync(signal => getKnowledge('skill', id, signal), [id])
  const action = useConfirmationAction(query.reload)
  const skill = query.data?.detail
  const back = '/skills'
  return (
    <div className="max-w-4xl space-y-5">
      <WorkbenchLocation ancestors={[{ label: t('knowledge.skills'), to: back }]} current={skill?.name ?? id} />
      <BackLink to={back} />
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={query.reload} back={back} />}
      {skill && query.data && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="m-0 [overflow-wrap:anywhere]">{skill.name}</h1>
            <SkillStatus skill={skill} />
            <Badge variant="muted">{t('knowledge.version', { version: skill.content_seq })}</Badge>
          </div>
          <RecordSection title={t('knowledge.skill.artifact')} icon={<BookOpen aria-hidden />}>
            <RecordText text={skill.artifact_ref} />
          </RecordSection>
          <RecordSection title={t('knowledge.skill.body')} icon={<ScrollText aria-hidden />}>
            <RecordBody text={skill.body} />
          </RecordSection>
          <RecordSection title={t('knowledge.skill.sources')} icon={<ScrollText aria-hidden />}>
            {skill.sources.length === 0 ? <RecordText text={null} /> : (
              <ul className="m-0 grid list-none gap-2 p-0">
                {skill.sources.map(source => (
                  <li key={source.habit_id}>
                    <Link to={`/habits/${encodeURIComponent(source.habit_id)}`}
                      className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3 text-inherit no-underline transition-colors hover:border-primary/50 hover:no-underline">
                      <span className="font-medium [overflow-wrap:anywhere]">{source.habit_id}</span>
                      <span className="flex flex-wrap gap-1.5">
                        <Badge variant="muted">{t('knowledge.skill.coveredVersion', {
                          version: source.content_seq,
                        })}</Badge>
                        <Badge variant="muted">{t('knowledge.skill.latestVersion', { version: source.latest_content_seq })}</Badge>
                        <Badge variant="muted">{t(source.fully_covered ? 'knowledge.skill.fullCoverage' : 'knowledge.skill.partialCoverage')}</Badge>
                        {source.review_needed && <Badge variant="warning">{t('knowledge.skill.sourceReview')}</Badge>}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </RecordSection>
          {!skill.approved && (
            <Button data-action-id="skill.confirm" variant="primary" loading={action.busy}
              disabled={query.status !== 'success' || action.disabled} onClick={() => void action.submit({
                id: 'skill.confirm', run: () => confirmSkill(skill.id, skill.content_seq),
              })}>
              {t('knowledge.action.confirmVersion')}
            </Button>
          )}
          <ConfirmationFeedback state={action} back={back} />
          <RecordLabels labels={query.data.labels} />
          <RecordSection title={t('knowledge.source.title')} icon={<Stamp aria-hidden />}>
            <AuditEvent label={t('knowledge.registered')} timestamp={skill.recorded_at} />
            {skill.approved_at && <AuditEvent label={t('knowledge.confirmed')} actor={skill.approved_by} timestamp={skill.approved_at} />}
            <SourceDetails source={skill.recorded_via} />
          </RecordSection>
          <RecordChanges changes={query.data.changes} />
        </>
      )}
    </div>
  )
}

export function SkillsPage() {
  const { skillId } = useParams()
  return skillId ? <SkillRecord key={skillId} id={skillId} /> : <SkillList />
}
