import { useEffect, useRef, useState } from 'react'
import { ApiError } from '@/api/errors'
import { lookupJob, parseJob } from '@/api/jobs'
import { prioritizeRequirement } from '@/api/requirements'
import { useI18n } from '@/i18n/context'
import type { Job } from '@/types/jobs'

type Entry = { requirementId: string; job: Job | null; submitting: boolean; error: string | null }
const cacheKey = 'rinto:requirement-priority-jobs'

function rememberedJobs(): Entry[] {
  try {
    const cached: unknown = JSON.parse(localStorage.getItem(cacheKey) ?? '[]')
    if (!Array.isArray(cached)) return []
    return cached.flatMap((entry) => {
      const job = parseJob(entry?.job)
      return typeof entry?.requirementId === 'string' && job?.status === 'running'
        ? [{ requirementId: entry.requirementId, job, submitting: false, error: null }] : []
    })
  } catch { return [] }
}

/** Closing a card does not stop its job; completed priorities refresh the shared list. */
export function useRequirementPrioritization(onChanged: () => void) {
  const { t } = useI18n()
  const [entries, setEntries] = useState(rememberedJobs)
  const entriesRef = useRef(entries)
  const refreshRef = useRef(onChanged)
  refreshRef.current = onChanged

  function update(entry: Entry) {
    const next = [...entriesRef.current.filter((item) => item.requirementId !== entry.requirementId), entry]
    entriesRef.current = next
    setEntries(next)
    try {
      localStorage.setItem(cacheKey, JSON.stringify(next.filter((item) => item.job?.status === 'running')))
    } catch { /* Storage is optional. */ }
  }

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      await Promise.all(entriesRef.current.map(async (entry) => {
        if (entry.job?.status !== 'running') return
        try {
          const job = await lookupJob(entry.job.id, controller.signal)
          if (controller.signal.aborted) return
          update({ ...entry, job, error: job?.status === 'failed' ? job.error || t('requirements.priorityAi.failed') : null })
          if (job?.status !== 'running') refreshRef.current()
        } catch {
          if (!controller.signal.aborted) update({ ...entry, error: t('requirements.priorityAi.reconnecting') })
        }
      }))
      if (!controller.signal.aborted) timer = setTimeout(poll, 1500)
    }
    timer = setTimeout(poll, 100)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [t])

  async function start(requirementId: string) {
    const existing = entriesRef.current.find((entry) => entry.requirementId === requirementId)
    if (existing?.submitting || existing?.job?.status === 'running') return
    const entry: Entry = { requirementId, job: null, submitting: true, error: null }
    update(entry)
    try {
      const { data: job } = await prioritizeRequirement(requirementId)
      update({ ...entry, submitting: false, job, error: job.status === 'failed' ? job.error || t('requirements.priorityAi.failed') : null })
      if (job.status !== 'running') refreshRef.current()
    } catch (err) {
      update({ ...entry, submitting: false, error: err instanceof ApiError ? err.summary : t('common.unknownError') })
    }
  }

  return { entries, start }
}
