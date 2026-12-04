import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Alert } from '@/components/ui/alert'
import { Spinner } from '@/components/ui/spinner'
import { useI18n, useT } from '@/i18n/context'
import type { useAsync } from '@/hooks/useAsync'
import { formatDateTime } from '@/lib/format'
import type { RequirementEstimateHistory, RequirementStatusLog } from '@/types/requirementLifecycle'
import { useLifecycleMinutes } from './requirementLifecycle'

export const historyPanelClass = 'rounded-lg border border-border px-3 py-2.5'
export const historySummaryClass = 'cursor-pointer rounded text-sm font-medium text-heading outline-none focus-visible:ring-2 focus-visible:ring-ring'

export function TimelineDate({ at }: { at: string }) {
  const { locale } = useI18n()
  return <time dateTime={at}>{formatDateTime(at, locale)}</time>
}

export function LifecycleQuery<T>({ query, children }: { query: ReturnType<typeof useAsync<T | null>>; children: (data: T) => ReactNode }) {
  const t = useT()
  return <>
    {query.error ? <Alert variant="error" title={t('common.loadFailed')}>
      {query.error.summary}<div className="mt-2"><Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></div>
    </Alert> : null}
    {!query.data && query.status === 'loading' ? <Spinner /> : null}
    {query.data ? children(query.data) : null}
  </>
}

export function StatusHistory({ log }: { log: RequirementStatusLog }) {
  const t = useT()
  return <ol className="divide-y divide-border/70">
    {log.entries.map((entry) => <li key={entry.id} className="space-y-1 py-2.5 text-xs [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="font-medium text-heading"><span className="mr-2 text-muted-foreground">#{entry.sequence}</span>
          {entry.from_status ? t('requirements.lifecycle.changeTo', { from: t(`requirements.status.${entry.from_status}`), to: t(`requirements.status.${entry.to_status}`) })
            : t('requirements.lifecycle.createdIn', { status: t(`requirements.status.${entry.to_status}`) })}
        </span>
        <span className="text-muted-foreground"><TimelineDate at={entry.occurred_at} /></span>
      </div>
      {entry.actor_id ? <p className="text-muted-foreground">{t('requirements.lifecycle.actor', { id: entry.actor_id })}</p> : null}
      {entry.review_evidence ? <details className="rounded bg-muted/60 p-2">
        <summary className="cursor-pointer">{t('requirements.lifecycle.reviewEvidence')}</summary>
        <p className="mt-1 text-muted-foreground">{t('requirements.lifecycle.reviewIssue')}: {entry.review_evidence.issue_id}</p>
        <p className="mt-1 whitespace-pre-wrap">{entry.review_evidence.evidence}</p>
      </details> : null}
    </li>)}
  </ol>
}

export function EstimateHistory({ history }: { history: RequirementEstimateHistory }) {
  const t = useT()
  const minutes = useLifecycleMinutes()
  if (!history.snapshots.length) return <p className="text-sm text-muted-foreground">{t('requirements.lifecycle.emptyHistory')}</p>
  return <>
    <ol className="space-y-2">
      {history.snapshots.map(({ snapshot, comparison }) => {
        const result = snapshot.result
        return <li key={snapshot.id}>
          <div className="rounded-md bg-muted/50 px-3 py-2.5 text-xs [overflow-wrap:anywhere]">
            <p className="font-medium text-heading">
              {t(snapshot.kind === 'initial' ? 'requirements.lifecycle.initial' : 'requirements.lifecycle.reestimate')} · {minutes(result.estimated_minutes)} · <TimelineDate at={snapshot.cutoff_at} />
            </p>
            <p className="mt-1 text-muted-foreground">
              {comparison.state === 'comparable' ? t('requirements.lifecycle.compared', { actual: minutes(comparison.actual_minutes), error: minutes(comparison.error_minutes, true) })
                : t(comparison.state === 'incomparable' ? 'requirements.lifecycle.scopeChanged' : 'requirements.lifecycle.noCompletion')}
            </p>
            <details className="mt-2">
              <summary className="cursor-pointer rounded font-medium text-heading outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('requirements.lifecycle.snapshotDetails')}</summary>
              <dl className="mt-2 space-y-2">
                <div><dt className="font-medium">{t('requirements.lifecycle.difficulty')}</dt><dd>{result.difficulty}</dd></div>
                <div><dt className="font-medium">{t('requirements.lifecycle.rationale')}</dt><dd className="whitespace-pre-wrap">{result.rationale}</dd></div>
                <div><dt className="font-medium">{t('requirements.lifecycle.uncertainty')}</dt><dd className="whitespace-pre-wrap">{result.uncertainty}</dd></div>
                <div><dt className="font-medium">{t('requirements.lifecycle.skill')}</dt><dd>{result.skill_version}</dd></div>
                <div><dt className="font-medium">{t('requirements.lifecycle.cutoff')}</dt><dd>{t('requirements.lifecycle.snapshotCoordinates', { sequence: snapshot.status_sequence, revision: snapshot.scope_revision })}</dd></div>
                <div><dt className="font-medium">{t('requirements.lifecycle.references')}</dt><dd>{result.reference_snapshot_ids.join(', ') || t('requirements.lifecycle.noReferences')}</dd></div>
              </dl>
            </details>
          </div>
        </li>
      })}
    </ol>
    {history.calibration.length > 0 ? <div className="space-y-2 text-xs text-muted-foreground">
      <p className="font-medium text-heading">{t('requirements.lifecycle.calibration')}</p>
      <ul className="space-y-1 [overflow-wrap:anywhere]">
        {history.calibration.map((group) => <li key={JSON.stringify([group.kind, group.skill_version])}>
          {t(group.kind === 'initial' ? 'requirements.lifecycle.initial' : 'requirements.lifecycle.reestimate')} · {group.skill_version} · {t('requirements.lifecycle.calibrationStats', {
            count: group.sample_count, error: minutes(group.mean_error_minutes, true), absolute: minutes(group.mean_absolute_error_minutes),
          })}
        </li>)}
      </ul>
    </div> : null}
  </>
}
