import { useLayoutEffect, useMemo, useRef } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { BookOpen, ChevronRight, Layers, ScrollText, Stamp } from 'lucide-react'
import { confirmSkill, getKnowledge, listKnowledge, type Skill, type SkillSource } from '@/api/knowledge'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import {
  AuditEvent, ConfirmationFeedback, KnowledgeError, KnowledgeLoading, RecordChanges, RecordLabels,
  RecordBody, RecordSection, SourceDetails,
} from './KnowledgeUI'
import { SkillFilterPanel, SkillFilterSummary } from './SkillListFilters'
import { matchSkillName, skillListSearch, useSkillListFilters } from './skillListQuery'
import { SkillSourceMenu, SkillSourceReview, SourceReviewBadge } from './SkillSourceReview'
import { skillSourcePath } from './skillSourceVersions'
import { useConfirmationAction } from './useConfirmationAction'
import { useSkillSources } from './useSkillSources'

const libraryPath = '/skills'
const noSources: SkillSource[] = []

function SkillList() {
  const t = useT()
  const filters = useSkillListFilters()
  const { name, labelIds, labelMatch, search, active } = filters
  const heading = useRef<HTMLHeadingElement>(null)
  const labelQueryKey = JSON.stringify([labelIds, labelMatch])
  const query = useAsync(async signal => ({
    ...await listKnowledge('skill', { labelIds, labelMatch }, signal),
    labelQueryKey,
  }), [labelQueryKey])
  // Invalid legacy filter parameters must remain removable on a 422.
  const labels = query.data?.labels ?? (query.error?.status === 422 ? [] : null)
  const records = useMemo(() => query.status === 'success' && query.data.labelQueryKey === labelQueryKey
    ? matchSkillName(query.data.records, name) : undefined, [query.status, query.data, labelQueryKey, name])

  return (
    <div className="grid gap-5">
      <SkillFilterPanel filters={filters} labels={labels} />
      <WorkbenchLocation current={t('knowledge.skills')} />
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 ref={heading} tabIndex={-1} className="m-0 font-sans text-xl font-semibold text-heading sm:text-2xl">{t('knowledge.skills')}</h1>
        <span role="status" className="text-sm text-muted-foreground">
          {records && t(records.length === 1 ? 'knowledge.skill.resultOne' : 'knowledge.skill.resultCount', { count: records.length })}
        </span>
      </div>
      <SkillFilterSummary name={name.trim()} labelIds={labelIds} labelMatch={labelMatch} labels={labels} />
      {(query.status === 'loading' || query.status === 'success' && !records) && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={query.reload} />}
      {records && (records.length === 0
        ? active
          ? <EmptyState title={t('knowledge.skill.noMatches')} action={
            <Button onClick={() => {
              heading.current?.focus({ preventScroll: true })
              filters.clear()
            }}>{t('knowledge.skill.clearFilters')}</Button>
          } />
          : <EmptyState title={t('knowledge.skill.empty')} />
        : <ul className="m-0 list-none divide-y divide-border rounded border border-border bg-card p-0">
          {records.map(skill => <li key={skill.id}>
            <Link to={`${libraryPath}/${encodeURIComponent(skill.id)}${search}`}
              className="flex items-center gap-2 px-3 py-3 text-inherit no-underline hover:bg-muted/60 hover:no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:gap-4 sm:px-4">
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex items-start gap-2 font-medium text-heading">
                  <Layers aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{skill.name}</span>
                </span>
                <span className="flex items-start gap-2 font-mono text-sm text-muted-foreground">
                  <BookOpen aria-hidden className="mt-0.5 size-4 shrink-0" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{skill.artifact_ref}</span>
                </span>
              </span>
              <SkillStatus skill={skill} />
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>)}
        </ul>)}
    </div>
  )
}

function SkillStatus({ skill }: { skill: Skill }) {
  const t = useT()
  return <Badge variant={skill.approved ? 'success' : 'warning'} className="shrink-0">
    {t(skill.approved ? 'knowledge.confirmed' : 'knowledge.pending')}
  </Badge>
}

function SkillRecord({ id }: { id: string }) {
  const t = useT()
  const [params] = useSearchParams()
  const query = useAsync(signal => getKnowledge('skill', id, signal), [id])
  const action = useConfirmationAction(query.reload)
  const skill = query.data?.detail
  const search = skillListSearch(params)
  const back = `${libraryPath}${search}`
  const path = `${libraryPath}/${encodeURIComponent(id)}${search}`
  const sources = useMemo(() => skill ? [...skill.sources].sort((a, b) => Number(b.review_needed) - Number(a.review_needed))
    : noSources, [skill])
  const reviewCount = sources.filter(source => source.review_needed).length
  const firstReview = reviewCount ? sources[0] : undefined
  const selected = sources.find(source => source.habit_id === params.get('source'))
  const selectedId = selected?.habit_id
  const { rows, retry } = useSkillSources(sources)
  const view = useRef<HTMLDivElement>(null)
  const focusFromSummary = useRef(false)
  useLayoutEffect(() => {
    view.current?.closest('main')?.scrollTo({ top: 0 })
    if (selectedId && focusFromSummary.current) view.current?.focus({ preventScroll: true })
    focusFromSummary.current = false
  }, [selectedId])

  return (
    <div ref={view} tabIndex={-1} className="min-w-0 space-y-5 focus:outline-none">
      <WorkbenchLocation ancestors={[{ label: t('knowledge.skills'), to: back }]}
        current={selected && skill ? t('knowledge.skill.reviewCrumb', { name: skill.name }) : skill?.name ?? id} />
      {skill && <SkillSourceMenu path={path} sources={sources} rows={rows} selected={selected} />}
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={query.reload} back={back} />}
      {selected ? <SkillSourceReview source={selected} row={rows?.get(selected.habit_id)} retry={() => retry(selected)} />
        : skill && query.data && <div className="max-w-4xl space-y-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="m-0 [overflow-wrap:anywhere]">{skill.name}</h1>
              <SkillStatus skill={skill} />
              <Badge variant="muted">{t('knowledge.version', { version: skill.content_seq })}</Badge>
            </div>
            <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
              {sources.length ? t('knowledge.skill.sources') + ' · ' + t('knowledge.skill.sourceCount', { count: sources.length })
                : t('knowledge.skill.noSources')}
              {firstReview && <>
                <Badge variant="warning">{t('knowledge.skill.reviewCount', { count: reviewCount })}</Badge>
                <Link to={skillSourcePath(path, firstReview.habit_id)} onClick={event => {
                  if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) focusFromSummary.current = true
                }}>{t('knowledge.skill.viewDifference')}</Link>
              </>}
            </p>
          </div>
          <RecordSection title={t('knowledge.skill.artifact')} icon={<BookOpen aria-hidden />}>
            <p className="m-0 font-mono">{skill.artifact_ref}</p>
          </RecordSection>
          <RecordSection title={t('knowledge.skill.body')} icon={<ScrollText aria-hidden />}>
            <RecordBody text={skill.body} />
          </RecordSection>
          {sources.length > 0 && <RecordSection title={t('knowledge.skill.sources')} icon={<ScrollText aria-hidden />}>
            <ul className="m-0 grid list-none gap-2 p-0">
              {skill.sources.map(source => {
                const row = rows?.get(source.habit_id)
                return <li key={source.habit_id}>
                  <Link to={`/habits/${encodeURIComponent(source.habit_id)}`}
                    className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3 text-inherit no-underline transition-colors hover:border-primary/50 hover:no-underline">
                    <span className="font-medium [overflow-wrap:anywhere]">{row?.status === 'success' ? row.data.label : source.habit_id}</span>
                    <span className="flex flex-wrap gap-1.5">
                      <Badge variant="muted">{t('knowledge.skill.coveredVersion', { version: source.content_seq })}</Badge>
                      <Badge variant="muted">{t('knowledge.skill.latestVersion', { version: source.latest_content_seq })}</Badge>
                      <Badge variant="muted">{t(source.fully_covered ? 'knowledge.skill.fullCoverage' : 'knowledge.skill.partialCoverage')}</Badge>
                      {source.review_needed && <SourceReviewBadge />}
                    </span>
                  </Link>
                </li>
              })}
            </ul>
          </RecordSection>}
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
        </div>}
    </div>
  )
}

export function SkillsPage() {
  const { skillId } = useParams()
  return skillId ? <SkillRecord key={skillId} id={skillId} /> : <SkillList />
}
