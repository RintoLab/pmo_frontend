import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Loader2, Sparkles } from 'lucide-react'
import { estimateTask } from '@/api/estimations'
import { ApiError } from '@/api/errors'
import { lookupJob } from '@/api/jobs'
import { TaskChannelClient } from '@/api/taskChannel'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useFlash } from '@/components/ui/flashContext'
import { useI18n } from '@/i18n/context'
import {
  clearCachedEstimationJobId,
  getCachedEstimationJobId,
  setCachedEstimationJobId,
} from '@/lib/estimationJobCache'
import type { EstimationEvent, EstimationKind } from '@/types/tasks'

type Slot = {
  jobId: number | null
  running: boolean
  failed: boolean
  error: string | null
}

const IDLE: Slot = { jobId: null, running: false, failed: false, error: null }

function slotFromCache(taskId: string, kind: EstimationKind): Slot {
  const jobId = getCachedEstimationJobId(taskId, kind)
  return jobId != null ? { jobId, running: true, failed: false, error: null } : IDLE
}

export function TaskEstimationPanel({
  taskId,
  canDifficulty,
  canTime,
  enabled,
  onSucceeded,
}: {
  taskId: string
  canDifficulty: boolean
  canTime: boolean
  enabled: boolean
  onSucceeded: () => void | Promise<void>
}) {
  const { t } = useI18n()
  const flash = useFlash()
  const [difficulty, setDifficulty] = useState<Slot>(() => slotFromCache(taskId, 'difficulty'))
  const [time, setTime] = useState<Slot>(() => slotFromCache(taskId, 'time'))
  const [busyKind, setBusyKind] = useState<EstimationKind | null>(null)
  const [missingActor, setMissingActor] = useState(false)
  const jobsRef = useRef<Record<EstimationKind, number | null>>({
    difficulty: difficulty.jobId,
    time: time.jobId,
  })
  const pendingEventsRef = useRef<Partial<Record<EstimationKind, EstimationEvent>>>({})
  const onSucceededRef = useRef(onSucceeded)
  onSucceededRef.current = onSucceeded

  const setSlot = useCallback((kind: EstimationKind, slot: Slot) => {
    jobsRef.current[kind] = slot.jobId
    if (kind === 'difficulty') setDifficulty(slot)
    else setTime(slot)
  }, [])

  const refresh = useCallback(() => {
    void onSucceededRef.current()
  }, [])

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    void reconcileAll(taskId, controller.signal, setSlot, refresh)
    return () => controller.abort()
  }, [enabled, taskId, setSlot, refresh])

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const client = new TaskChannelClient(taskId, {
      onJoined: () => {
        if (cancelled) return
        void reconcileAll(taskId, undefined, setSlot, refresh)
      },
      onEstimation: (event) => {
        if (cancelled) return
        if (jobsRef.current[event.kind] === event.job_id) {
          applyEvent(taskId, event, setSlot, refresh)
          return
        }
        if (jobsRef.current[event.kind] == null) {
          pendingEventsRef.current[event.kind] = event
        }
      },
    })
    void client.join()
    return () => {
      cancelled = true
      client.detach()
    }
  }, [enabled, taskId, setSlot, refresh])

  async function start(kind: EstimationKind) {
    setBusyKind(kind)
    setMissingActor(false)
    try {
      const res = await estimateTask(taskId, kind)
      const job = res.data
      if (job.status === 'succeeded') {
        clearCachedEstimationJobId(taskId, kind)
        setSlot(kind, IDLE)
        refresh()
        return
      }
      if (job.status === 'failed') {
        clearCachedEstimationJobId(taskId, kind)
        setSlot(kind, { jobId: null, running: false, failed: true, error: job.error })
        return
      }
      setCachedEstimationJobId(taskId, kind, job.id)
      setSlot(kind, { jobId: job.id, running: true, failed: false, error: null })
      const pending = pendingEventsRef.current[kind]
      if (pending?.job_id === job.id) {
        delete pendingEventsRef.current[kind]
        applyEvent(taskId, pending, setSlot, refresh)
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === 'nothing_to_estimate') {
        flash.info(t('task.estimation.alreadyDone'))
        refresh()
        return
      }
      if (error instanceof ApiError && error.code === 'no_estimation_actor') {
        setMissingActor(true)
        flash.error(error.summary)
        return
      }
      flash.error(
        error instanceof ApiError ? error.summary : t('common.unknownError'),
      )
    } finally {
      setBusyKind(null)
    }
  }

  if (!enabled) return null

  const showDifficulty = canDifficulty || difficulty.running || difficulty.failed
  const showTime = canTime || time.running || time.failed
  if (!showDifficulty && !showTime && !missingActor) return null

  return (
    <section className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {missingActor ? (
        <Alert
          variant="warning"
          className="w-full"
          title={t('error.code.no_estimation_actor')}
        >
          <Link to="/settings/actors" className="underline">
            {t('task.estimation.openSettings')}
          </Link>
        </Alert>
      ) : null}
      {showDifficulty ? (
        <EstimationRow
          slot={difficulty}
          label={t('task.difficultyAi')}
          busy={busyKind === 'difficulty'}
          canStart={canDifficulty && !difficulty.running}
          onStart={() => void start('difficulty')}
        />
      ) : null}
      {showTime ? (
        <EstimationRow
          slot={time}
          label={t('task.estimateAi')}
          busy={busyKind === 'time'}
          canStart={canTime && !time.running}
          onStart={() => void start('time')}
        />
      ) : null}
    </section>
  )
}

function EstimationRow({
  slot,
  label,
  busy,
  canStart,
  onStart,
}: {
  slot: Slot
  label: string
  busy: boolean
  canStart: boolean
  onStart: () => void
}) {
  const { t } = useI18n()

  if (slot.running) {
    return (
      <span className="inline-flex items-center gap-2 text-[0.84rem] text-muted-foreground">
        <Loader2 aria-hidden className="size-3.5 animate-spin" />
        <span>
          {t('task.estimation.running')}
          <span className="ml-1 text-heading">{label}</span>
        </span>
      </span>
    )
  }

  if (slot.failed) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2 text-[0.84rem]">
        <span className="whitespace-pre-wrap text-destructive">
          {slot.error || t('common.unknownError')}
        </span>
        <Button size="sm" loading={busy} onClick={onStart}>
          {t('task.estimation.retry')}
        </Button>
      </span>
    )
  }

  if (!canStart) return null

  return (
    <Button size="sm" loading={busy} onClick={onStart}>
      <Sparkles aria-hidden className="size-3.5" />
      {label}
    </Button>
  )
}

function applyEvent(
  taskId: string,
  event: EstimationEvent,
  setSlot: (kind: EstimationKind, slot: Slot) => void,
  onRefresh: () => void,
) {
  clearCachedEstimationJobId(taskId, event.kind)
  if (event.status === 'succeeded') {
    setSlot(event.kind, IDLE)
    onRefresh()
    return
  }
  setSlot(event.kind, {
    jobId: null,
    running: false,
    failed: true,
    error: event.error,
  })
}

async function reconcileAll(
  taskId: string,
  signal: AbortSignal | undefined,
  setSlot: (kind: EstimationKind, slot: Slot) => void,
  onRefresh: () => void,
) {
  const results = await Promise.all([
    reconcileKind(taskId, 'difficulty', signal, setSlot),
    reconcileKind(taskId, 'time', signal, setSlot),
  ])
  if (results.some(Boolean)) onRefresh()
}

async function reconcileKind(
  taskId: string,
  kind: EstimationKind,
  signal: AbortSignal | undefined,
  setSlot: (kind: EstimationKind, slot: Slot) => void,
): Promise<boolean> {
  const jobId = getCachedEstimationJobId(taskId, kind)
  if (jobId == null) return false
  try {
    const job = await lookupJob(jobId, signal)
    if (signal?.aborted) return false
    if (getCachedEstimationJobId(taskId, kind) !== jobId) return false
    if (job == null || job.status === 'succeeded') {
      clearCachedEstimationJobId(taskId, kind)
      setSlot(kind, IDLE)
      return true
    }
    if (job.status === 'failed') {
      clearCachedEstimationJobId(taskId, kind)
      setSlot(kind, { jobId: null, running: false, failed: true, error: job.error })
      return false
    }
    setSlot(kind, { jobId, running: true, failed: false, error: null })
    return false
  } catch {
    return false
  }
}
