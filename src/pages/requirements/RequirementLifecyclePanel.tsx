import { useId, useRef, useState } from 'react'
import { Copy, RefreshCw } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { getRequirementEstimateHistory, getRequirementStatusLog, requestRequirementEstimate, retryRequirementEstimate } from '@/api/requirementLifecycle'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { newCommandId } from '@/lib/commandId'
import type { Requirement } from '@/types/requirements'
import { isOpenRequirement, type EstimateKind, type RequirementEstimateHistory, type RequirementStatusLog } from '@/types/requirementLifecycle'
import { useLifecycleMinutes } from './requirementLifecycle'
import { EstimateHistory, historyPanelClass, historySummaryClass, LifecycleQuery, StatusHistory, TimelineDate } from './RequirementLifecycleHistory'
import { RequirementTrackingSummary } from './RequirementTrackingSummary'

export function RequirementLifecyclePanel({ requirement, writable = false, refreshing = false, onRefresh }: {
  requirement: Requirement
  writable?: boolean
  refreshing?: boolean
  onRefresh: () => void
}) {
  const t = useT()
  const minutes = useLifecycleMinutes()
  const heading = useId()
  const { id, status, status_sequence: sequence, scope_revision: revision, tracking } = requirement
  const leaf = tracking.kind === 'leaf' ? tracking : null
  const latest = leaf?.latest_request
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState<string>()
  const [showStatusLog, setShowStatusLog] = useState(false)
  const [showEstimateHistory, setShowEstimateHistory] = useState(false)
  const saving = useRef(false)
  const command = useRef<{ key: string; id: string } | null>(null)
  const canRequest = !!leaf && writable && isOpenRequirement(status) && latest?.state !== 'pending'
  const checkInitial = canRequest && !latest && status === 'waiting_execution'
  const checkReestimate = canRequest && !!latest
  const readLog = showStatusLog || !leaf || checkInitial
  const readHistory = showEstimateHistory || checkReestimate
  const log = useAsync(async (signal) => readLog ? (await getRequirementStatusLog(id, signal)).data : null, [id, sequence, readLog])
  const history = useAsync(async (signal) => readHistory ? (await getRequirementEstimateHistory(id, signal)).data : null,
    [id, sequence, revision, latest?.id, latest?.state, latest?.attempt, readHistory])
  const firstExit = log.data?.entries.find((entry) => entry.from_status === 'analyzing' && entry.to_status === 'waiting_execution')
  const estimateKind: EstimateKind | null = checkInitial && log.status === 'success' && firstExit?.sequence === sequence ? 'initial'
    : checkReestimate && history.status === 'success' && history.data?.snapshots.length ? 'reestimate' : null

  async function mutate(kind: EstimateKind | 'retry') {
    if (saving.current || refreshing || !writable) return
    saving.current = true
    setBusy(true)
    setError('')
    try {
      if (kind === 'retry') {
        if (latest?.state !== 'failed') return
        await retryRequirementEstimate(id, latest.id, latest.attempt)
      } else {
        const key = `${kind}:${sequence}:${revision}`
        if (command.current?.key !== key) command.current = { key, id: newCommandId() }
        await requestRequirementEstimate(id, { request_id: command.current.id, kind, expected_sequence: sequence, expected_scope_revision: revision })
        command.current = null
      }
      onRefresh()
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        onRefresh()
        setError(t('requirements.lifecycle.staleEstimate'))
      } else {
        setError(err instanceof ApiError ? err.summary : t('common.saveFailed'))
      }
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  async function copyRequest(requestId: string) {
    try {
      await navigator.clipboard.writeText(t('requirements.lifecycle.handoff', { id, request: requestId }))
      setCopied(requestId)
    } catch {
      setError(t('requirements.lifecycle.copyFailed'))
    }
  }

  const since = leaf?.status_since ?? (log.data?.status_sequence === sequence ? log.data?.entries.at(-1)?.occurred_at : null)
  return <section aria-labelledby={heading} className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 id={heading} className="font-[family-name:var(--ui)] text-base font-semibold text-heading">{t('requirements.lifecycle.title')}</h2>
      <p className="text-xs text-muted-foreground">{t('requirements.lifecycle.asOf')} <TimelineDate at={tracking.as_of} /></p>
    </div>
    <div className="grid gap-2.5 sm:grid-cols-2">
      <div className="space-y-1 rounded-lg bg-muted/55 p-3">
        <p className="text-xs font-medium text-muted-foreground">{t(leaf ? 'requirements.lifecycle.effective' : 'requirements.lifecycle.aggregateEffective')}</p>
        <p className="text-xl font-semibold tracking-tight text-heading tabular-nums">{minutes(tracking.effective_minutes)}</p>
        <p className="text-xs text-muted-foreground">{t('requirements.lifecycle.effectiveHint')}</p>
      </div>
      <div className="space-y-1 rounded-lg bg-muted/55 p-3">
        <p className="text-xs font-medium text-muted-foreground">{t(leaf ? 'requirements.lifecycle.leafTitle' : 'requirements.lifecycle.aggregateTitle')}</p>
        {leaf && leaf.remaining_minutes === null ? <p className="text-sm font-medium text-heading">{t('requirements.lifecycle.unestimated')}</p>
          : <RequirementTrackingSummary tracking={tracking} className="text-sm font-medium text-heading" />}
        {tracking.kind === 'aggregate' ? <>
          {tracking.cancelled_leaves > 0 ? <p className="text-xs text-muted-foreground">{t('requirements.lifecycle.cancelledLeaves', { count: tracking.cancelled_leaves })}</p> : null}
          <p className="text-xs text-muted-foreground">{t('requirements.lifecycle.aggregateHint')}</p>
        </> : leaf?.current_estimate?.result ? <p className="text-xs text-muted-foreground">
          {t('requirements.lifecycle.estimateAt', { value: minutes(leaf.current_estimate.result.estimated_minutes) })} <TimelineDate at={leaf.current_estimate.cutoff_at} />
        </p> : null}
      </div>
    </div>
    {since ? <p className="text-xs text-muted-foreground">{t('requirements.lifecycle.since')} <TimelineDate at={since} /></p> : null}
    {latest?.state === 'pending' ? <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <p role="status" className="font-medium text-heading">{t('requirements.lifecycle.pending')}</p>
      <p className="text-xs text-muted-foreground">{t('requirements.lifecycle.pendingHint')}</p>
      <p className="break-all font-mono text-xs text-muted-foreground">{latest.id}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => void copyRequest(latest.id)}><Copy aria-hidden className="size-3.5" />{t('requirements.lifecycle.copyRequest')}</Button>
        <Button size="sm" loading={refreshing} onClick={onRefresh}><RefreshCw aria-hidden className="size-3.5" />{t('requirements.lifecycle.refresh')}</Button>
        {copied === latest.id ? <span role="status" className="self-center text-xs text-muted-foreground">{t('requirements.lifecycle.copied')}</span> : null}
      </div>
    </div> : null}
    {latest?.state === 'failed' ? <Alert variant="error" title={t('requirements.lifecycle.failed')}>
      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{latest.failure_reason || t('requirements.lifecycle.noFailureReason')}</p>
      {writable ? <div className="mt-2"><Button size="sm" loading={busy} disabled={refreshing} onClick={() => void mutate('retry')}>{t('requirements.lifecycle.retryEstimate')}</Button></div> : null}
    </Alert> : null}
    {error ? <Alert variant="error">{error}</Alert> : null}
    {estimateKind ? <Button size="sm" loading={busy} disabled={refreshing} onClick={() => void mutate(estimateKind)}>
      {t(estimateKind === 'initial' ? 'requirements.lifecycle.requestInitial' : 'requirements.lifecycle.requestReestimate')}
    </Button> : null}
    <div className="space-y-2">
      <details className={historyPanelClass} onToggle={(event) => setShowStatusLog(event.currentTarget.open)}>
        <summary className={historySummaryClass}>{t('requirements.lifecycle.statusHistory')}</summary>
        <div className="mt-2"><LifecycleQuery<RequirementStatusLog> query={log}>{(data) => <StatusHistory log={data} />}</LifecycleQuery></div>
      </details>
      <details className={historyPanelClass} onToggle={(event) => setShowEstimateHistory(event.currentTarget.open)}>
        <summary className={historySummaryClass}>{t('requirements.lifecycle.estimateHistory')}</summary>
        <div className="mt-2 space-y-3"><LifecycleQuery<RequirementEstimateHistory> query={history}>{(data) => <EstimateHistory history={data} />}</LifecycleQuery></div>
      </details>
      {(log.error || history.error) && leaf && writable ? <p className="text-xs text-muted-foreground" role="status">{t('requirements.lifecycle.historyLoadHint')}</p> : null}
    </div>
  </section>
}
