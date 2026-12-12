import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ApiError } from '@/api/errors'
import { getRequirementStatusLog, transitionRequirement } from '@/api/requirementLifecycle'
import { matchesReceipt, replacePending, usePendingTransition, type PendingTransition } from '@/lib/pendingRequirementTransition'
import { newCommandId } from '@/lib/commandId'
import { parseReportedMinutes, requirementTimeline } from '@/lib/requirementTimeline'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import type { Requirement } from '@/types/requirements'
import { isOpenRequirement, isTimedRequirement, type RequirementStatus, type RequirementStatusEntry, type RequirementTransitionInput } from '@/types/requirementLifecycle'
import { RequirementStatusBadge } from './RequirementStatusBadge'
import { StatusHistory } from './RequirementLifecycleHistory'
import { suggestedTransitions, useLifecycleMinutes } from './requirementLifecycle'

type Intent = { to: RequirementStatus; from: RequirementStatus; sequence: number }
type Result =
  | { kind: 'versionConflict' | 'denied' | 'invalid'; message: string; field?: string }
  | { kind: 'recorded'; entry: RequirementStatusEntry }

function rejection(error: unknown, sending: PendingTransition, fallback: string): Result | PendingTransition {
  if (error instanceof ApiError) {
    const message = error.summary
    if (error.code === 'requirement_version_conflict') return { kind: 'versionConflict', message }
    if (error.code === 'request_id_conflict') return { ...sending, kind: 'idConflict', message }
    if (error.code === 'requirement_read_only' || error.status === 401 || error.status === 403) return { kind: 'denied', message }
    if (error.status >= 400 && error.status < 500 && error.status !== 408) {
      const field = error.fieldErrors.minutes?.join(' · ') ?? error.fieldErrors.to_status?.join(' · ')
      return { kind: 'invalid', message, field }
    }
    return { ...sending, kind: 'unknown', message }
  }
  return { ...sending, kind: 'unknown', message: fallback }
}

export function RequirementTransitionControl({ requirement, writable, disabled, detailStatus, onChanged }: {
  requirement: Requirement
  writable: boolean
  disabled: boolean
  detailStatus: 'idle' | 'loading' | 'success' | 'error'
  onChanged: () => void
}) {
  const t = useT()
  const formatMinutes = useLifecycleMinutes()
  const trigger = useRef<HTMLButtonElement>(null)
  const errorRef = useRef<HTMLParagraphElement>(null)
  const working = useRef(false)
  const [open, setOpen] = useState(false)
  const [intent, setIntent] = useState<Intent | null>(null)
  const [draft, setDraft] = useState('')
  const pending = usePendingTransition(requirement.id)
  const [result, setResult] = useState<Result | null>(null)
  const attempt = pending ?? result
  const saving = pending?.kind === 'sending'
  const [viewLog, setViewLog] = useState(false)
  const timed = isTimedRequirement(intent?.from ?? null)
  const readLog = open && (timed || viewLog || !!pending)
  const log = useAsync(async signal => {
    if (!readLog) return null
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(15_000)])
    return (await getRequirementStatusLog(requirement.id, deadline)).data
  }, [requirement.id, requirement.status_sequence, readLog])
  const reloadLog = log.reload
  const checking = viewLog && log.status === 'loading'
  const denied = result?.kind === 'denied' || log.error?.status === 401 || log.error?.status === 403
  const allowed = writable && !denied
  const history = log.status === 'success' && log.data?.requirement_id === requirement.id ? log.data : null
  const timeline = useMemo(() => history && requirementTimeline(history), [history])
  const preview = history?.status_sequence === intent?.sequence && history?.status === intent?.from
    ? timeline?.provisional ?? null : null
  const latestLog = timeline && history && history.status_sequence > requirement.status_sequence ? history : null
  const latestSequence = latestLog?.status_sequence ?? requirement.status_sequence
  const stale = !!intent && (intent.sequence !== latestSequence || attempt?.kind === 'versionConflict')
  const parsed = parseReportedMinutes(draft)
  const frozen = stale || !!pending || !allowed || attempt?.kind === 'recorded'
  const canStart = allowed && !disabled && !pending

  useEffect(() => {
    // A miss, a newer sequence or even an identical status is not a receipt.
    if (!open || pending?.kind !== 'unknown' || !history || !timeline) return
    const entry = history.entries.find(row => matchesReceipt(requirement.id, pending, row))
    if (entry && replacePending(requirement.id, pending, null)) {
      setResult({ kind: 'recorded', entry })
      onChanged()
    }
  }, [open, pending, history, timeline, requirement.id, onChanged])

  useEffect(() => {
    if (!open || !timed) return
    const reload = () => { if (!working.current) void reloadLog() }
    const timer = window.setInterval(reload, 60_000)
    window.addEventListener('focus', reload)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', reload) }
  }, [open, timed, reloadLog])

  useEffect(() => {
    if (attempt && attempt.kind !== 'recorded' && attempt.kind !== 'sending') errorRef.current?.focus()
  }, [attempt])

  function choose(to: RequirementStatus) {
    if (!canStart) return
    setResult(null)
    setViewLog(false)
    setDraft('')
    setIntent({ to, from: requirement.status, sequence: requirement.status_sequence })
    setOpen(true)
  }

  function resume(submission: PendingTransition) {
    const { from, command } = submission
    setIntent({ from, sequence: command.expected_sequence, to: command.to_status })
    setDraft(command.minutes === undefined ? '' : String(command.minutes))
    setViewLog(false)
    setOpen(true)
  }

  async function send(command: Readonly<RequirementTransitionInput>) {
    if (working.current || !allowed || !intent || (pending && (pending.kind !== 'unknown' || command !== pending.command))) return
    const sending: PendingTransition = { kind: 'sending', from: pending?.from ?? intent.from, command }
    if (!replacePending(requirement.id, pending, sending)) return
    working.current = true
    setResult(null)
    try {
      const { data } = await transitionRequirement(requirement.id, command, AbortSignal.timeout(15_000))
      if (!matchesReceipt(requirement.id, sending, data)) {
        replacePending(requirement.id, sending, { ...sending, kind: 'unknown', message: t('requirements.lifecycle.refreshVersion') })
        return
      }
      if (!replacePending(requirement.id, sending, null)) return
      setResult({ kind: 'recorded', entry: data })
      void log.reload()
      onChanged()
    } catch (error) {
      const next = rejection(error, sending, t('requirements.lifecycle.unknown'))
      if ('command' in next) {
        replacePending(requirement.id, sending, next)
      } else {
        // A denied retry says nothing about delivery of the earlier request.
        const keep = next.kind === 'denied' && pending ? { ...pending, message: next.message } : null
        if (!replacePending(requirement.id, sending, keep)) return
        setResult(next)
        if (next.kind === 'versionConflict' || next.kind === 'denied') onChanged()
      }
    } finally {
      working.current = false
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!intent || frozen || disabled || !parsed.valid) return
    const expected_sequence = intent.sequence
    const to_status = intent.to
    void send(Object.freeze({ command_id: newCommandId(), expected_sequence, to_status,
      ...(timed && parsed.minutes !== undefined ? { minutes: parsed.minutes } : {}) }))
  }

  function inspect() {
    setViewLog(true)
    if (readLog) void reloadLog()
    onChanged()
  }

  function close() {
    if (saving || checking) return
    setOpen(false)
    if (!pending && !denied) {
      setIntent(null)
      setResult(null)
    }
  }

  function chooseAgain() {
    if (pending && (pending.kind !== 'idConflict' || !replacePending(requirement.id, pending, null))) return
    setResult(null)
    setIntent(null)
    setOpen(false)
  }

  const latest = t(`requirements.status.${latestLog?.status ?? requirement.status}`)
  const previous = intent ? t(`requirements.status.${intent.from}`) : ''
  const recorded = attempt?.kind === 'recorded' ? attempt.entry : null
  const confirmed = recorded && detailStatus === 'success' && requirement.status_sequence >= recorded.sequence
  const pendingMessage = attempt?.kind === 'unknown' ? t('requirements.lifecycle.unknown') : attempt?.kind === 'idConflict' ? t('requirements.lifecycle.idConflict') : null

  return <>
    <RequirementStatusBadge triggerRef={trigger} status={requirement.status} disabled={disabled}
      options={canStart ? suggestedTransitions(requirement.status) : []} onChange={choose} />
    {pending && !open ? <Button ref={trigger} size="sm" variant="ghost" loading={saving} onClick={() => resume(pending)}>{t('requirements.lifecycle.viewSubmission')}</Button> : null}
    <Modal open={open} workbenchFlash title={t('requirements.lifecycle.changeStatus')} onClose={close}
      onCloseAutoFocus={event => {
        const target = trigger.current ?? document.getElementById('requirement-page-title') ?? document.getElementById('requirements-list-heading')
        if (target) { event.preventDefault(); target.focus() }
      }}>
      {intent ? <form className="space-y-4" onSubmit={submit}>
        <p>{t('requirements.lifecycle.changeTo', { from: previous, to: t(`requirements.status.${intent.to}`) })}</p>
        {stale && !recorded && !pending ? <Alert variant="error">
          <p>{t('requirements.lifecycle.yourVersion', { status: previous, sequence: intent.sequence, minutes: draft || '—' })}</p>
          <p>{(latestLog || detailStatus === 'success') && latestSequence !== intent.sequence
            ? t('requirements.lifecycle.latestVersion', { status: latest, sequence: latestSequence })
            : t('requirements.lifecycle.stale')}</p>
        </Alert> : null}
        {attempt && attempt.kind !== 'recorded' && attempt.kind !== 'versionConflict' && attempt.kind !== 'sending' ? <Alert variant="error">
          <p tabIndex={-1} ref={errorRef}>{pendingMessage ?? attempt.message}</p>
          {pendingMessage && attempt.message && attempt.message !== pendingMessage ? <p>{attempt.message}</p> : null}
        </Alert> : null}
        {recorded ? <Alert>
          <p>{confirmed ? t('requirements.lifecycle.recorded', { status: t(`requirements.status.${recorded.to_status}`), sequence: recorded.sequence })
            : t('requirements.lifecycle.recordedRefreshing', { sequence: recorded.sequence })}</p>
          {recorded.reported_minutes !== null ? <p>{t('requirements.lifecycle.reported', { minutes: formatMinutes(recorded.reported_minutes) })}</p> : null}
        </Alert> : timed ? <>
          <Field label={t('requirements.lifecycle.minutesInput')}>
            <TextInput inputMode="numeric" value={draft} disabled={frozen} onChange={event => {
              setDraft(event.target.value)
              if (attempt?.kind === 'invalid') setResult(null)
            }} aria-invalid={!parsed.valid || (attempt?.kind === 'invalid' && !!attempt.field)} />
          </Field>
          {!parsed.valid ? <p role="alert">{t('requirements.lifecycle.invalidMinutes')}</p> : null}
          {attempt?.kind === 'invalid' && attempt.field ? <p role="alert">{attempt.field}</p> : null}
          {preview === null ? <div><p>{t('requirements.lifecycle.previewUnavailable')}</p>
            {!attempt && !stale ? <Button size="sm" disabled={checking} onClick={inspect}>{t('requirements.lifecycle.viewRecords')}</Button> : null}</div>
            : <p>{parsed.valid && parsed.minutes !== undefined
              ? t('requirements.lifecycle.previewReported', { minutes: formatMinutes(parsed.minutes), elapsed: formatMinutes(preview) })
              : t('requirements.lifecycle.previewElapsed', { elapsed: formatMinutes(preview) })}</p>}
        </> : <p>{t('requirements.lifecycle.notTimed')}</p>}
        {!recorded && isTimedRequirement(intent.to) ? <p>{t('requirements.lifecycle.willTime')}</p> : null}
        {!recorded && !isOpenRequirement(intent.to) ? <p>{t('requirements.lifecycle.scheduleImpact')}</p> : null}
        {viewLog || (pending && denied) ? log.error ? <Alert variant="error">{log.error.summary}</Alert> : log.status === 'success' && log.data ? <StatusHistory log={log.data} /> : <p>{t('common.loading')}</p> : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button disabled={saving || checking} onClick={close}>{t(recorded || pending || denied ? 'common.close' : 'common.cancel')}</Button>
          {attempt || stale ? <Button size="sm" disabled={saving || checking} onClick={inspect}>{t('requirements.lifecycle.viewRecords')}</Button> : null}
          {pending?.kind === 'unknown' && allowed ? <Button variant="primary" disabled={log.status === 'loading'} onClick={() => void send(pending.command)}>{t('requirements.lifecycle.retryOriginal')}</Button> : null}
          {allowed && !disabled && ((stale && !pending && !recorded && !latestLog && requirement.status_sequence !== intent.sequence && requirement.status !== intent.to) ||
            (attempt?.kind === 'idConflict' && viewLog && !checking && log.status === 'success' && log.data?.status_sequence === requirement.status_sequence))
            ? <Button onClick={chooseAgain}>{t('requirements.lifecycle.chooseAgain')}</Button> : null}
          {!frozen || saving ? <Button type="submit" variant="primary" loading={saving} disabled={disabled || !parsed.valid}>{t('common.confirm')}</Button> : null}
        </div>
      </form> : null}
    </Modal>
  </>
}
