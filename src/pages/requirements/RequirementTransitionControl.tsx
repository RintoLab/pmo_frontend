import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError } from '@/api/errors'
import { getRequirementStatusLog, transitionRequirement } from '@/api/requirementLifecycle'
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
type Attempt =
  | { kind: 'unknown' | 'idConflict'; command: Readonly<RequirementTransitionInput>; message: string }
  | { kind: 'versionConflict' | 'denied' | 'invalid'; message: string; field?: string }
  | { kind: 'recorded'; entry: RequirementStatusEntry }

function rejection(error: unknown, command: Readonly<RequirementTransitionInput>, fallback: string): Attempt {
  if (error instanceof ApiError) {
    const message = error.summary
    if (error.code === 'requirement_version_conflict') return { kind: 'versionConflict', message }
    if (error.code === 'request_id_conflict') return { kind: 'idConflict', command, message }
    if (error.code === 'requirement_read_only' || error.status === 401 || error.status === 403) return { kind: 'denied', message }
    if (error.status >= 400 && error.status < 500 && error.status !== 408) {
      const field = error.fieldErrors.minutes?.join(' · ') ?? error.fieldErrors.to_status?.join(' · ')
      return { kind: 'invalid', message, field }
    }
    return { kind: 'unknown', command, message }
  }
  return { kind: 'unknown', command, message: fallback }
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
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const [viewLog, setViewLog] = useState(false)
  const denied = attempt?.kind === 'denied'
  const allowed = writable && !denied
  const timed = isTimedRequirement(intent?.from ?? null)
  const readLog = open && (timed || viewLog)
  const log = useAsync(async signal => readLog ? (await getRequirementStatusLog(requirement.id, signal)).data : null,
    [requirement.id, requirement.status_sequence, readLog])
  const reloadLog = log.reload
  const timeline = log.status === 'success' && log.data?.status_sequence === intent?.sequence && log.data?.status === intent?.from && log.data
    ? requirementTimeline(log.data) : null
  const preview = timeline?.provisional ?? null
  const latestLog = log.status === 'success' && log.data &&
    log.data.status_sequence > requirement.status_sequence && requirementTimeline(log.data) ? log.data : null
  const latestSequence = latestLog?.status_sequence ?? requirement.status_sequence
  const stale = !!intent && (intent.sequence !== latestSequence || attempt?.kind === 'versionConflict')
  const parsed = parseReportedMinutes(draft)
  const holdsCommand = attempt?.kind === 'unknown' || attempt?.kind === 'idConflict'
  const frozen = stale || holdsCommand || !allowed || saving || attempt?.kind === 'recorded'
  const canStart = allowed && !disabled && !holdsCommand

  useEffect(() => {
    if (!open || !timed) return
    const reload = () => { if (!working.current) void reloadLog() }
    const timer = window.setInterval(reload, 60_000)
    window.addEventListener('focus', reload)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', reload) }
  }, [open, timed, reloadLog])

  useEffect(() => {
    if (attempt && attempt.kind !== 'recorded') errorRef.current?.focus()
  }, [attempt])

  function choose(to: RequirementStatus) {
    if (!canStart) return
    setAttempt(null)
    setViewLog(false)
    setDraft('')
    setIntent({ to, from: requirement.status, sequence: requirement.status_sequence })
    setOpen(true)
  }

  async function send(command: Readonly<RequirementTransitionInput>) {
    if (working.current || !allowed) return
    working.current = true
    setSaving(true)
    try {
      const { data } = await transitionRequirement(requirement.id, command, AbortSignal.timeout(15_000))
      setAttempt({ kind: 'recorded', entry: data })
      void log.reload()
      onChanged()
    } catch (error) {
      const next = rejection(error, command, t('requirements.lifecycle.unknown'))
      setAttempt(next)
      if (next.kind === 'versionConflict' || next.kind === 'denied') onChanged()
    } finally {
      working.current = false
      setSaving(false)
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

  async function inspect() {
    setViewLog(true)
    setChecking(true)
    try {
      if (holdsCommand) {
        const { data } = await getRequirementStatusLog(requirement.id, AbortSignal.timeout(15_000))
        const command = attempt.command
        const entry = data.entries.find(row => row.command_id === command.command_id && row.sequence === command.expected_sequence + 1 &&
          row.from_status === intent?.from && row.to_status === command.to_status && row.reported_minutes === (command.minutes ?? null))
        // An ID collision is not our receipt, even if the newest state happens to match.
        if (entry && attempt.kind === 'unknown') setAttempt({ kind: 'recorded', entry })
      }
    } catch (error) {
      if (holdsCommand && error instanceof ApiError && (error.status === 401 || error.status === 403))
        setAttempt({ kind: 'denied', message: error.summary })
    } finally {
      onChanged()
      void log.reload()
      setChecking(false)
    }
  }

  function close() {
    if (saving || checking) return
    setOpen(false)
    if (!holdsCommand && !denied) {
      setIntent(null)
      setAttempt(null)
    }
  }

  const latest = t(`requirements.status.${latestLog?.status ?? requirement.status}`)
  const previous = intent ? t(`requirements.status.${intent.from}`) : ''
  const recorded = attempt?.kind === 'recorded' ? attempt.entry : null
  const confirmed = recorded && detailStatus === 'success' && requirement.status_sequence >= recorded.sequence
  const pendingMessage = attempt?.kind === 'unknown' ? t('requirements.lifecycle.unknown') : attempt?.kind === 'idConflict' ? t('requirements.lifecycle.idConflict') : null

  return <>
    <RequirementStatusBadge triggerRef={trigger} status={requirement.status} disabled={disabled}
      options={canStart ? suggestedTransitions(requirement.status) : []} onChange={choose} />
    {holdsCommand && !open ? <Button ref={trigger} size="sm" variant="ghost" onClick={() => setOpen(true)}>{t('requirements.lifecycle.viewSubmission')}</Button> : null}
    <Modal open={open} workbenchFlash title={t('requirements.lifecycle.changeStatus')} onClose={close}
      onCloseAutoFocus={event => {
        const target = trigger.current ?? document.getElementById('requirement-page-title') ?? document.getElementById('requirements-list-heading')
        if (target) { event.preventDefault(); target.focus() }
      }}>
      {intent ? <form className="space-y-4" onSubmit={submit}>
        <p>{t('requirements.lifecycle.changeTo', { from: previous, to: t(`requirements.status.${intent.to}`) })}</p>
        {stale && !recorded && !holdsCommand ? <Alert variant="error">
          <p>{t('requirements.lifecycle.yourVersion', { status: previous, sequence: intent.sequence, minutes: draft || '—' })}</p>
          <p>{(latestLog || detailStatus === 'success') && latestSequence !== intent.sequence
            ? t('requirements.lifecycle.latestVersion', { status: latest, sequence: latestSequence })
            : t('requirements.lifecycle.stale')}</p>
        </Alert> : null}
        {attempt && attempt.kind !== 'recorded' && attempt.kind !== 'versionConflict' ? <Alert variant="error">
          <p tabIndex={-1} ref={errorRef}>{pendingMessage ?? attempt.message}</p>
          {pendingMessage && attempt.message !== pendingMessage ? <p>{attempt.message}</p> : null}
        </Alert> : null}
        {recorded ? <Alert>
          <p>{confirmed ? t('requirements.lifecycle.recorded', { status: t(`requirements.status.${recorded.to_status}`), sequence: recorded.sequence })
            : t('requirements.lifecycle.recordedRefreshing', { sequence: recorded.sequence })}</p>
          {recorded.reported_minutes !== null ? <p>{t('requirements.lifecycle.reported', { minutes: formatMinutes(recorded.reported_minutes) })}</p> : null}
        </Alert> : timed ? <>
          <Field label={t('requirements.lifecycle.minutesInput')}>
            <TextInput inputMode="numeric" value={draft} disabled={frozen} onChange={event => {
              setDraft(event.target.value)
              if (attempt?.kind === 'invalid') setAttempt(null)
            }} aria-invalid={!parsed.valid || (attempt?.kind === 'invalid' && !!attempt.field)} />
          </Field>
          {!parsed.valid ? <p role="alert">{t('requirements.lifecycle.invalidMinutes')}</p> : null}
          {attempt?.kind === 'invalid' && attempt.field ? <p role="alert">{attempt.field}</p> : null}
          {preview === null ? <div><p>{t('requirements.lifecycle.previewUnavailable')}</p>
            <Button size="sm" disabled={saving || checking} onClick={() => void inspect()}>{t('common.retry')}</Button></div>
            : <p>{parsed.valid && parsed.minutes !== undefined
              ? t('requirements.lifecycle.previewReported', { minutes: formatMinutes(parsed.minutes), elapsed: formatMinutes(preview) })
              : t('requirements.lifecycle.previewElapsed', { elapsed: formatMinutes(preview) })}</p>}
        </> : <p>{t('requirements.lifecycle.notTimed')}</p>}
        {!recorded && isTimedRequirement(intent.to) ? <p>{t('requirements.lifecycle.willTime')}</p> : null}
        {!recorded && !isOpenRequirement(intent.to) ? <p>{t('requirements.lifecycle.scheduleImpact')}</p> : null}
        {viewLog ? log.error ? <Alert variant="error">{log.error.summary}</Alert> : log.status === 'success' && log.data ? <StatusHistory log={log.data} /> : <p>{t('common.loading')}</p> : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button disabled={saving || checking} onClick={close}>{t(recorded || holdsCommand || denied ? 'common.close' : 'common.cancel')}</Button>
          {attempt || stale ? <Button size="sm" disabled={saving || checking} onClick={() => void inspect()}>{t('requirements.lifecycle.viewRecords')}</Button> : null}
          {attempt?.kind === 'unknown' && allowed ? <Button variant="primary" loading={saving} disabled={checking} onClick={() => void send(attempt.command)}>{t('requirements.lifecycle.retryOriginal')}</Button> : null}
          {allowed && !disabled && ((stale && !holdsCommand && !recorded && !latestLog && requirement.status_sequence !== intent.sequence && requirement.status !== intent.to) ||
            (attempt?.kind === 'idConflict' && viewLog && !checking && log.status === 'success' && log.data?.status_sequence === requirement.status_sequence))
            ? <Button onClick={() => { setAttempt(null); setIntent(null); setOpen(false) }}>{t('requirements.lifecycle.chooseAgain')}</Button> : null}
          {!frozen || (saving && !holdsCommand) ? <Button type="submit" variant="primary" loading={saving} disabled={disabled || !parsed.valid}>{t('common.confirm')}</Button> : null}
        </div>
      </form> : null}
    </Modal>
  </>
}
