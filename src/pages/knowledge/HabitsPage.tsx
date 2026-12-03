import { useContext, type ReactNode } from 'react'
import { Link, NavLink, useParams, useSearchParams } from 'react-router-dom'
import { Archive, BookOpen, ChevronLeft, Layers, ScrollText, Stamp } from 'lucide-react'
import { confirmHabit, getHabit, getSkill, listHabits, listSkills, type Habit } from '@/api/knowledge'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, Select } from '@/components/ui/field'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import {
  AuditEvent, ConfirmationFeedback, KnowledgeError, KnowledgeLoading, RecordSection, RecordText, SourceDetails,
} from './KnowledgeUI'
import { HabitLabelFilter, HabitLabels } from './HabitLabels'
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

function LibraryPanel({ children }: { children?: ReactNode }) {
  const t = useT()
  const workbench = useContext(WorkbenchContext)
  return <WorkbenchPanel>
    <nav aria-label={t('knowledge.habits')} className="flex flex-col gap-0.5 p-2">
      <NavLink className="workbench-filter" to="/habits" onClick={workbench?.dismissMobilePanel}><ScrollText aria-hidden />{t('knowledge.habits')}</NavLink>
      <NavLink className="workbench-filter" to="/skills" onClick={workbench?.dismissMobilePanel}><Layers aria-hidden />{t('knowledge.skills')}</NavLink>
      <NavLink className="workbench-filter" to="/facts" onClick={workbench?.dismissMobilePanel}><BookOpen aria-hidden />{t('knowledge.facts')}</NavLink>
    </nav>
    {children}
  </WorkbenchPanel>
}

function HabitList() {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const confirmation = params.get('confirmed') ?? 'false'
  const archive = params.get('archived') ?? 'all'
  const confirmed = confirmation === 'all' ? undefined : confirmation === 'true'
  const archived = archive === 'all' ? undefined : archive === 'true'
  const labelId = params.get('label_id') ?? ''
  const query = useAsync((signal) => listHabits({ confirmed, archived, labelId }, signal), [confirmed, archived, labelId])

  function filter(key: 'confirmed' | 'archived' | 'label_id', value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next)
  }

  return (
    <div className="space-y-5">
      <WorkbenchLocation ancestors={[]} current={t('knowledge.habits')} />
      <LibraryPanel>
        <div className="grid gap-3 border-t border-border px-3 py-4">
          <HabitLabelFilter value={labelId} onChange={value => filter('label_id', value)} />
          <Field label={t('knowledge.confirmationFilter')}>
            <Select
              className="w-full"
              aria-label={t('knowledge.confirmationFilter')}
              value={confirmation}
              onValueChange={(value) => filter('confirmed', value)}
              options={[
                { value: 'all', label: t('knowledge.all') },
                { value: 'false', label: t('knowledge.pending') },
                { value: 'true', label: t('knowledge.confirmed') },
              ]}
            />
          </Field>
          <Field label={t('knowledge.archiveFilter')}>
            <Select
              className="w-full"
              aria-label={t('knowledge.archiveFilter')}
              value={archive}
              onValueChange={(value) => filter('archived', value)}
              options={[
                { value: 'all', label: t('knowledge.all') },
                { value: 'false', label: t('knowledge.active') },
                { value: 'true', label: t('knowledge.archived') },
              ]}
            />
          </Field>
        </div>
      </LibraryPanel>
      <PageHeader title={t('knowledge.habits')} />
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={() => void query.reload()} />}
      {query.status === 'success' && (query.data.length === 0
        ? <EmptyState title={t('knowledge.habit.empty')} />
        : (
          <ul className="m-0 divide-y divide-border rounded border border-border bg-card p-0">
            {query.data.map((habit) => (
              <li key={habit.id}>
                <Link
                  to={`/habits/${encodeURIComponent(habit.id)}?${params}`}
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
  const query = useAsync((signal) => getHabit(id, signal), [id])
  const action = useConfirmationAction(query.reload)
  const habit = query.data

  return (
    <div className="max-w-4xl space-y-5">
      <LibraryPanel />
      <WorkbenchLocation ancestors={[{ label: t('knowledge.habits'), to: back }]} current={habit?.body.split('\n')[0].slice(0, 60) || t('knowledge.habit.detail')} />
      <BackLink to={back} />
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={() => void query.reload()} back={back} />}
      {habit && (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="m-0">{t('knowledge.habit.detail')}</h1>
            <HabitStatuses habit={habit} />
          </div>
          <RecordSection title={t('knowledge.habit.body')} icon={<ScrollText aria-hidden />}>
            <RecordText text={habit.body} />
          </RecordSection>
          <RecordSection title={t('knowledge.habit.reference')} icon={<BookOpen aria-hidden />}>
            <RecordText text={habit.reference} />
          </RecordSection>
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
          <HabitLabels habitId={habit.id} />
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
                    id: 'habit.confirm', run: () => confirmHabit(habit.id),
                  })}
                >
                  {t('knowledge.habit.confirm')}
                </Button>
              </div>
            </div>
          )}
          <ConfirmationFeedback state={action} back={back} />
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
  const query = useAsync(listSkills)
  return (
    <div className="space-y-5">
      <LibraryPanel />
      <WorkbenchLocation ancestors={[{ label: t('knowledge.habits'), to: '/habits' }]} current={t('knowledge.skills')} />
      <PageHeader title={t('knowledge.skills')} />
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={() => void query.reload()} />}
      {query.status === 'success' && (query.data.length === 0
        ? <EmptyState title={t('knowledge.skill.empty')} />
        : (
          <ul className="m-0 divide-y divide-border rounded border border-border bg-card p-0">
            {query.data.map((skill) => (
              <li key={skill.id}>
                <Link
                  to={`/skills/${encodeURIComponent(skill.id)}`}
                  className="flex min-w-0 flex-col gap-1.5 px-3 py-2 text-inherit no-underline hover:bg-muted/60 hover:no-underline"
                >
                  <span className="flex items-center gap-2 font-semibold text-heading">
                    <Layers aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{skill.name}</span>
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

function SkillRecord({ id }: { id: string }) {
  const t = useT()
  const query = useAsync((signal) => getSkill(id, signal), [id])
  return (
    <div className="max-w-4xl space-y-5">
      <LibraryPanel />
      <WorkbenchLocation ancestors={[
        { label: t('knowledge.habits'), to: '/habits' },
        { label: t('knowledge.skills'), to: '/skills' },
      ]} current={query.data?.name ?? id} />
      <BackLink to="/skills" />
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={() => void query.reload()} back="/skills" />}
      {query.status === 'success' && (
        <>
          <h1 className="m-0 break-words">{query.data.name}</h1>
          <RecordSection title={t('knowledge.skill.artifact')} icon={<BookOpen aria-hidden />}>
            <RecordText text={query.data.artifact_ref} />
          </RecordSection>
          <RecordSection title={t('knowledge.skill.sources')} icon={<ScrollText aria-hidden />}>
            <ul className="m-0 grid list-none gap-2 p-0">
              {query.data.habits.map((habit) => (
                <li key={habit.id}>
                  <Link
                    to={`/habits/${encodeURIComponent(habit.id)}`}
                    className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3 text-inherit no-underline transition-colors hover:border-primary/50 hover:no-underline"
                  >
                    <span className="line-clamp-2 whitespace-pre-wrap text-[0.95rem] text-card-foreground">{habit.body}</span>
                    <HabitStatuses habit={habit} />
                  </Link>
                </li>
              ))}
            </ul>
          </RecordSection>
        </>
      )}
    </div>
  )
}

export function SkillsPage() {
  const { skillId } = useParams()
  return skillId ? <SkillRecord key={skillId} id={skillId} /> : <SkillList />
}
