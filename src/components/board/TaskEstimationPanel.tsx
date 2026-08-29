import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { estimateTask } from '@/api/estimations'
import { ApiError } from '@/api/errors'
import { lookupJob } from '@/api/jobs'
import { TaskChannelClient } from '@/api/taskChannel'
import { useFlash } from '@/components/ui/flashContext'
import { useI18n } from '@/i18n/context'
import {
  clearCachedEstimationJobId,
  getCachedEstimationJobId,
  setCachedEstimationJobId,
} from '@/lib/estimationJobCache'
import type { EstimationEvent, EstimationKind } from '@/types/tasks'

export type EstimationSlot = {
  jobId: number | null
  running: boolean
  failed: boolean
  error: string | null
}

export type TaskEstimationState = {
  difficulty: EstimationSlot
  time: EstimationSlot
  busyKind: EstimationKind | null
  missingActor: boolean
  start: (kind: EstimationKind) => void
}

const IDLE: EstimationSlot = {
  jobId: null,
  running: false,
  failed: false,
  error: null,
}

function slotFromCache(taskId: string, kind: EstimationKind): EstimationSlot {
  const jobId = getCachedEstimationJobId(taskId, kind)
  return jobId != null
    ? { jobId, running: true, failed: false, error: null }
    : IDLE
}

/**
 * 只负责估算任务的异步状态；具体入口由任务详情放进对应字段的编辑弹层里，
 * 避免「查看 / 手填 / AI 估算」分散成两块 UI。
 */
export function TaskEstimationController({
  taskId,
  enabled,
  onSucceeded,
  children,
}: {
  taskId: string
  enabled: boolean
  onSucceeded: () => void | Promise<void>
  children: (state: TaskEstimationState) => ReactNode
}) {
  const { t } = useI18n()
  const flash = useFlash()
  const [difficulty, setDifficulty] = useState<EstimationSlot>(() =>
    slotFromCache(taskId, 'difficulty'),
  )
  const [time, setTime] = useState<EstimationSlot>(() =>
    slotFromCache(taskId, 'time'),
  )
  const [busyKind, setBusyKind] = useState<EstimationKind | null>(null)
  const [missingActor, setMissingActor] = useState(false)
  const jobsRef = useRef<Record<EstimationKind, number | null>>({
    difficulty: difficulty.jobId,
    time: time.jobId,
  })
  const pendingEventsRef = useRef<
    Partial<Record<EstimationKind, EstimationEvent>>
  >({})
  const onSucceededRef = useRef(onSucceeded)
  onSucceededRef.current = onSucceeded

  const setSlot = useCallback((kind: EstimationKind, slot: EstimationSlot) => {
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
        setSlot(kind, {
          jobId: null,
          running: false,
          failed: true,
          error: job.error,
        })
        return
      }
      setCachedEstimationJobId(taskId, kind, job.id)
      setSlot(kind, {
        jobId: job.id,
        running: true,
        failed: false,
        error: null,
      })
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

  return children({
    difficulty,
    time,
    busyKind,
    missingActor,
    start: (kind) => void start(kind),
  })
}

function applyEvent(
  taskId: string,
  event: EstimationEvent,
  setSlot: (kind: EstimationKind, slot: EstimationSlot) => void,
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
  setSlot: (kind: EstimationKind, slot: EstimationSlot) => void,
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
  setSlot: (kind: EstimationKind, slot: EstimationSlot) => void,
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
      setSlot(kind, {
        jobId: null,
        running: false,
        failed: true,
        error: job.error,
      })
      return false
    }
    setSlot(kind, {
      jobId,
      running: true,
      failed: false,
      error: null,
    })
    return false
  } catch {
    return false
  }
}
