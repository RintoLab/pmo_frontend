import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Archive, BookOpen, ChevronLeft, Layers, ScrollText, Stamp } from 'lucide-react'
import { confirmHabit, confirmSkill, getKnowledge, listKnowledge, type Habit, type Skill } from '@/api/knowledge'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import {
  AuditEvent, ConfirmationFeedback, KnowledgeError, KnowledgeLoading, RecordChanges, RecordLabels,
  RecordSection, RecordText, SourceDetails,
} from './KnowledgeUI'
import { LibraryFilterPanel, LibraryResults } from './LibraryFilters'
import { useLibraryFilters } from './useLibraryFilters'
import { LibraryPanel } from './LibraryPanel'
import { useConfirmationAction } from './useConfirmationAction'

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
                      {habit.body}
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

function HabitRecord({ id }: { id: string }) {
  const t = useT()
  const [params] = useSearchParams()
  const back = `/habits${params.size ? `?${params}` : ''}`
  const query = useAsync(signal => getKnowledge('habit', id, signal), [id])
  const action = useConfirmationAction(query.reload)
  const habit = query.data?.detail

  return (
    <div className="max-w-4xl space-y-5">
      <LibraryPanel />
      <WorkbenchLocation ancestors={[{ label: t('knowledge.habits'), to: back }]} current={habit?.body.split('\n')[0].slice(0, 60) || t('knowledge.habit.detail')} />
      <BackLink to={back} />
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={() => void query.reload()} back={back} />}
      {query.data && habit && (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="m-0">{t('knowledge.habit.detail')}</h1>
            <HabitStatuses habit={habit} />
            <Badge variant="muted">{t('knowledge.version', { version: habit.content_seq })}</Badge>
          </div>
          <RecordSection title={t('knowledge.habit.body')} icon={<ScrollText aria-hidden />}>
            <RecordText text={habit.body} />
          </RecordSection>
          <RecordSection title={t('knowledge.habit.reference')} icon={<BookOpen aria-hidden />}>
            <RecordText text={habit.reference} />
          </RecordSection>
          {query.status === 'success' && !habit.confirmed_at && (
            <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
              {habit.archived_at && <Alert variant="warning">{t('knowledge.habit.staysArchived')}</Alert>}
              <div>
                <Button
                  data-action-id="habit.confirm"
                  variant="primary"
                  loading={action.busy}
                  disabled={action.disabled}
                  onClick={() => void action.submit({
                    id: 'habit.confirm', run: () => confirmHabit(habit.id, habit.content_seq),
                  })}
                >
                  {t('knowledge.action.confirmVersion')}
                </Button>
              </div>
            </div>
          )}
          <ConfirmationFeedback state={action} back={back} />
          <RecordSection title={t('knowledge.source.title')} icon={<Stamp aria-hidden />}>
            <div className="space-y-1.5">
              <AuditEvent label={t('knowledge.registered')} timestamp={habit.registered_at} />
              {habit.confirmed_at && <AuditEvent label={t('knowledge.confirmed')} actor={habit.confirmed_by} timestamp={habit.confirmed_at} />}
              {habit.archived_at && <AuditEvent label={t('knowledge.archived')} actor={habit.archived_by} timestamp={habit.archived_at} />}
            </div>
            <div className="rounded-lg bg-muted/40 p-3">
              <SourceDetails source={habit.registered_via} />
            </div>
          </RecordSection>
          <RecordLabels labels={query.data.labels} />
          <RecordSection title={t('knowledge.habit.relatedSkills')} icon={<Layers aria-hidden />}>
            {habit.skills.length === 0 ? <RecordText text={null} /> : (
              <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
                {habit.skills.map((skill) => (
                  <li key={skill.id}>
                    <Link
                      to={`/skills/${encodeURIComponent(skill.id)}`}
                      className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-card-foreground no-underline transition-colors hover:border-primary/50 hover:no-underline"
                    >
                      <Layers aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 truncate">{skill.name}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </RecordSection>
          <RecordChanges changes={query.data.changes} />
        </>
      )}
    </div>
  )
}

export function HabitsPage() {
  const { habitId } = useParams()
  return habitId ? <HabitRecord key={habitId} id={habitId} /> : <HabitList />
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
      <LibraryPanel />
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
            {skill.body === null
              ? <Alert variant="warning">{t('knowledge.skill.unverified')}</Alert>
              : <RecordText text={skill.body} />}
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
                          version: source.content_seq ?? t('knowledge.unspecified'),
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
          {!skill.approved && skill.body !== null && (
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
