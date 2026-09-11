import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { estimateTask } from '@/api/estimations'
import { ApiError } from '@/api/errors'
import { lookupJob } from '@/api/jobs'
import { useFlash } from '@/components/ui/flashContext'
import { useI18n } from '@/i18n/context'
import {
  clearCachedEstimationJobId,
  estimationJobCacheKey,
  getCachedEstimationJobId,
  setCachedEstimationJobId,
} from '@/lib/estimationJobCache'
import {
  wbsEstimationOverlaps,
  wbsEstimationTargets,
  type WbsEstimationJob,
} from '@/lib/wbsEstimation'
import type { EstimationKind } from '@/types/tasks'
import type { WbsNode } from '@/types/wbs'

const KINDS: EstimationKind[] = ['time', 'difficulty']

/** Tree-level job tracking survives collapsed rows and shares the detail job cache. */
export function useWbsEstimation(
  roots: WbsNode[],
  onSucceeded?: () => void | Promise<void>,
) {
  const { t } = useI18n()
  const flash = useFlash()
  const [jobs, setJobs] = useState<Record<string, WbsEstimationJob>>({})
  const jobsRef = useRef(jobs)
  const [missingActor, setMissingActor] = useState(false)
  const refreshRef = useRef(onSucceeded)
  refreshRef.current = onSucceeded
  const mounted = useRef(false)
  const enabled = Boolean(onSucceeded)
  const nodesById = useMemo(() => {
    const result = new Map<string, WbsNode>()
    function walk(nodes: WbsNode[]) {
      for (const node of nodes) {
        result.set(node.id, node)
        walk(node.children)
      }
    }
    walk(roots)
    return result
  }, [roots])

  const setJob = useCallback((key: string, job: WbsEstimationJob | null) => {
    const next = { ...jobsRef.current }
    if (job) next[key] = job
    else delete next[key]
    jobsRef.current = next
    if (mounted.current) setJobs(next)
  }, [])

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const restoreCachedJobs = useCallback(() => {
    for (const taskId of nodesById.keys()) {
      for (const kind of KINDS) {
        const key = estimationJobCacheKey(taskId, kind)
        const jobId = getCachedEstimationJobId(taskId, kind)
        if (jobId != null && jobsRef.current[key]?.jobId !== jobId) {
          setJob(key, { taskId, kind, jobId, running: true, error: null })
        }
      }
    }
  }, [nodesById, setJob])

  useEffect(() => {
    if (enabled) restoreCachedJobs()
  }, [enabled, restoreCachedJobs])

  // Poll active jobs independently of row visibility and task-detail channels.
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      restoreCachedJobs()
      let refresh = false
      await Promise.all(Object.entries(jobsRef.current).map(async ([key, slot]) => {
        if (!slot.running || slot.jobId == null) return
        try {
          const job = await lookupJob(slot.jobId, controller.signal)
          if (controller.signal.aborted || jobsRef.current[key]?.jobId !== slot.jobId) return
          if (job?.status === 'running') return
          clearCachedEstimationJobId(slot.taskId, slot.kind)
          if (job?.status === 'failed') {
            setJob(key, { ...slot, jobId: null, running: false, error: job.error || t('common.unknownError') })
          } else {
            setJob(key, null)
          }
          // A failed batch may still have written some task values.
          refresh = true
        } catch { /* Retry transient network failures on the next poll. */ }
      }))
      if (refresh && !controller.signal.aborted) void refreshRef.current?.()
      if (!controller.signal.aborted) timer = setTimeout(poll, 1500)
    }
    timer = setTimeout(poll, 1500)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [enabled, restoreCachedJobs, setJob, t])

  function relatedJobs(node: WbsNode, kind: EstimationKind) {
    return Object.values(jobsRef.current).filter((job) => {
      const target = nodesById.get(job.taskId)
      return job.kind === kind && target && wbsEstimationOverlaps(node, target)
    })
  }

  async function start(node: WbsNode, kind: EstimationKind) {
    if (!enabled || relatedJobs(node, kind).some((job) => job.running)) return
    const targets = wbsEstimationTargets(node, kind)
    if (targets.length === 0) return
    setMissingActor(false)
    // Reserve the whole branch synchronously to prevent overlapping clicks.
    for (const target of targets) {
      setJob(estimationJobCacheKey(target.id, kind), {
        taskId: target.id, kind, jobId: null, running: true, error: null,
      })
    }
    for (const [index, target] of targets.entries()) {
      const key = estimationJobCacheKey(target.id, kind)
      try {
        const { data: job } = await estimateTask(target.id, kind)
        if (job.status === 'running') {
          setCachedEstimationJobId(target.id, kind, job.id)
          setJob(key, { taskId: target.id, kind, jobId: job.id, running: true, error: null })
        } else {
          clearCachedEstimationJobId(target.id, kind)
          setJob(key, job.status === 'failed'
            ? { taskId: target.id, kind, jobId: null, running: false, error: job.error || t('common.unknownError') }
            : null)
          if (mounted.current) void refreshRef.current?.()
        }
      } catch (error) {
        if (error instanceof ApiError && error.code === 'nothing_to_estimate') {
          setJob(key, null)
          if (mounted.current) void refreshRef.current?.()
          continue
        }
        const message = error instanceof ApiError ? error.summary : t('common.unknownError')
        setJob(key, { taskId: target.id, kind, jobId: null, running: false, error: message })
        if (error instanceof ApiError && error.code === 'no_estimation_ai') {
          if (mounted.current) {
            setMissingActor(true)
            flash.error(message)
          }
          for (const remaining of targets.slice(index + 1)) {
            setJob(estimationJobCacheKey(remaining.id, kind), null)
          }
          break
        }
      }
    }
  }

  return {
    enabled,
    missingActor,
    state(node: WbsNode, kind: EstimationKind) {
      const related = relatedJobs(node, kind)
      const available = wbsEstimationTargets(node, kind).length > 0
      return {
        running: related.some((job) => job.running),
        error: available ? related.find((job) => job.error)?.error ?? null : null,
        available,
      }
    },
    start: (node: WbsNode, kind: EstimationKind) => { void start(node, kind) },
  }
}

export type WbsEstimation = ReturnType<typeof useWbsEstimation>
