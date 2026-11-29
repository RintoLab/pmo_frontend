import { Link, useParams, useSearchParams } from 'react-router-dom'
import { confirmHabit, getHabit, getSkill, listHabits, listSkills, type Habit } from '@/api/knowledge'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import {
  AuditEvent, ConfirmationFeedback, KnowledgeError, KnowledgeLoading, RecordSection, RecordText, SourceDetails,
} from './KnowledgeUI'
import { useConfirmationAction } from './useConfirmationAction'

function HabitStatuses({ habit }: { habit: Habit }) {
  const t = useT()
  return (
    <div className="flex flex-wrap gap-2">
      <Badge>{t(habit.confirmed_at ? 'knowledge.confirmed' : 'knowledge.pending')}</Badge>
      <Badge>{t(habit.archived_at ? 'knowledge.archived' : 'knowledge.active')}</Badge>
    </div>
  )
}

function HabitList() {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const confirmation = params.get('confirmed') ?? 'false'
  const archive = params.get('archived') ?? 'all'
  const confirmed = confirmation === 'all' ? undefined : confirmation === 'true'
  const archived = archive === 'all' ? undefined : archive === 'true'
  const query = useAsync((signal) => listHabits({ confirmed, archived }, signal), [confirmed, archived])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1>{t('knowledge.habits')}</h1>
        <Link to="/skills">{t('knowledge.skills')}</Link>
      </div>
      <div className="flex flex-wrap gap-4">
        <label className="flex flex-wrap items-center gap-2">
          {t('knowledge.confirmationFilter')}
          <select className="rounded border border-input bg-background p-1" value={confirmation} onChange={(event) => {
            const next = new URLSearchParams(params)
            next.set('confirmed', event.target.value)
            setParams(next)
          }}>
            <option value="all">{t('knowledge.all')}</option>
            <option value="false">{t('knowledge.pending')}</option>
            <option value="true">{t('knowledge.confirmed')}</option>
          </select>
        </label>
        <label className="flex flex-wrap items-center gap-2">
          {t('knowledge.archiveFilter')}
          <select className="rounded border border-input bg-background p-1" value={archive} onChange={(event) => {
            const next = new URLSearchParams(params)
            next.set('archived', event.target.value)
            setParams(next)
          }}>
            <option value="all">{t('knowledge.all')}</option>
            <option value="false">{t('knowledge.active')}</option>
            <option value="true">{t('knowledge.archived')}</option>
          </select>
        </label>
      </div>
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={() => void query.reload()} />}
      {query.status === 'success' && (query.data.length === 0
        ? <EmptyState title={t('knowledge.habit.empty')} />
        : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {query.data.map((habit) => (
              <li key={habit.id} className="flex flex-wrap items-start justify-between gap-2 p-3">
                <Link className="min-w-0 max-w-xl [overflow-wrap:anywhere]" to={`/habits/${encodeURIComponent(habit.id)}?${params}`}>
                  {habit.body.slice(0, 160)}
                </Link>
                <HabitStatuses habit={habit} />
              </li>
            ))}
          </ul>
        ))}
    </div>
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
    <div className="max-w-4xl space-y-4">
      <Link to={back}>{t('common.backToList')}</Link>
      <h1>{t('knowledge.habit.detail')}</h1>
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={() => void query.reload()} back={back} />}
      {habit && (
        <>
          <HabitStatuses habit={habit} />
          <RecordSection title={t('knowledge.habit.body')}><RecordText text={habit.body} /></RecordSection>
          <RecordSection title={t('knowledge.habit.reference')}><RecordText text={habit.reference} /></RecordSection>
          <RecordSection title={t('knowledge.source.title')}>
            <AuditEvent label={t('knowledge.registered')} timestamp={habit.registered_at} />
            <SourceDetails source={habit.source} />
            {habit.confirmed_at && <AuditEvent label={t('knowledge.confirmed')} actor={habit.confirmed_by} timestamp={habit.confirmed_at} />}
            {habit.archived_at && <AuditEvent label={t('knowledge.archived')} actor={habit.archived_by} timestamp={habit.archived_at} />}
          </RecordSection>
          <RecordSection title={t('knowledge.habit.relatedSkills')}>
            {habit.skills.length === 0 ? <RecordText text={null} /> : (
              <ul>
                {habit.skills.map((skill) => <li key={skill.id}><Link to={`/skills/${encodeURIComponent(skill.id)}`}>{skill.name}</Link></li>)}
              </ul>
            )}
          </RecordSection>
          {query.status === 'success' && !habit.confirmed_at && (
            <>
              {habit.archived_at && <Alert>{t('knowledge.habit.staysArchived')}</Alert>}
              <Button
                data-action-id="habit.confirm"
                variant="primary"
                loading={action.busy}
                disabled={Boolean(action.disabledReason) || action.rejected}
                onClick={(event) => void action.submit({
                  id: 'habit.confirm', label: 'knowledge.habit.confirm',
                  target: habit.body.slice(0, 80), run: (csrf) => confirmHabit(habit.id, csrf),
                }, event.currentTarget)}
              >
                {t('knowledge.habit.confirm')}
              </Button>
            </>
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
    <div className="space-y-4">
      <Link to="/habits">{t('knowledge.habits')}</Link>
      <h1>{t('knowledge.skills')}</h1>
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={() => void query.reload()} />}
      {query.status === 'success' && (query.data.length === 0
        ? <EmptyState title={t('knowledge.skill.empty')} />
        : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {query.data.map((skill) => (
              <li key={skill.id} className="space-y-1 p-3">
                <Link to={`/skills/${encodeURIComponent(skill.id)}`}>{skill.name}</Link>
                <RecordText text={skill.artifact_ref} />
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
    <div className="max-w-4xl space-y-4">
      <Link to="/skills">{t('common.backToList')}</Link>
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={() => void query.reload()} back="/skills" />}
      {query.status === 'success' && (
        <>
          <h1>{query.data.name}</h1>
          <RecordSection title={t('knowledge.skill.artifact')}><RecordText text={query.data.artifact_ref} /></RecordSection>
          <RecordSection title={t('knowledge.skill.sources')}>
            <ul className="space-y-2">
              {query.data.habits.map((habit) => (
                <li key={habit.id} className="space-y-1">
                  <Link to={`/habits/${encodeURIComponent(habit.id)}`}>{habit.body.slice(0, 160)}</Link>
                  <HabitStatuses habit={habit} />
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
