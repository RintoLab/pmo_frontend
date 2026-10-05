import { useEffect, useRef, useState } from 'react'
import { ApiError } from '@/api/errors'
import { lookupJob } from '@/api/jobs'
import { estimateRequirements } from '@/api/requirements'
import { useI18n } from '@/i18n/context'
import { readRequirementEstimationCache, writeRequirementEstimationCache } from '@/lib/requirementEstimationCache'
import type { RequirementEstimationEntry } from '@/types/requirements'

export function useRequirementEstimation(onChanged: () => void | Promise<void>) {
  const { t } = useI18n()
  const [entries, setEntries] = useState(readRequirementEstimationCache)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [progressError, setProgressError] = useState<string | null>(null)
  const entriesRef = useRef(entries)
  const submittingRef = useRef(false)
  const refreshRef = useRef(onChanged)
  refreshRef.current = onChanged

  function update(next: RequirementEstimationEntry[]) {
    entriesRef.current = next
    writeRequirementEstimationCache(next)
    setEntries(next)
  }

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      let changed = false
      let networkFailed = false
      await Promise.all(entriesRef.current.map(async (entry) => {
        if (entry.job?.status !== 'running') return
        try {
          const job = await lookupJob(entry.job.id, controller.signal)
          if (controller.signal.aborted || job?.status === 'running') return
          const current = entriesRef.current.find((item) => item.requirement_id === entry.requirement_id)
          if (current?.job?.id !== entry.job.id) return
          // A pruned job is over; refresh the requirement instead of inventing an outcome.
          update(entriesRef.current.map((item) => item === current ? { ...item, job: job ?? { ...entry.job!, status: 'succeeded' } } : item))
          changed = true
        } catch { networkFailed = true }
      }))
      if (controller.signal.aborted) return
      setProgressError(networkFailed ? t('requirements.estimation.reconnecting') : null)
      if (changed) void refreshRef.current()
      timer = setTimeout(poll, 1500)
    }
    timer = setTimeout(poll, 100)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [t])

  async function start(ids: string[]) {
    if (submittingRef.current || ids.length === 0) return
    submittingRef.current = true
    setSubmitting(true)
    setError(null)
    try {
      const { data } = await estimateRequirements(ids)
      const replaced = new Set(data.map((entry) => entry.requirement_id))
      update([...entriesRef.current.filter((entry) => entry.job?.status === 'running' && !replaced.has(entry.requirement_id)), ...data])
      if (data.length === 0) setError(t('requirements.estimation.noLeaves'))
      void refreshRef.current()
    } catch (err) {
      setError(err instanceof ApiError ? err.summary : t('common.unknownError'))
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return { entries, submitting, error: error ?? progressError, start, dismiss: () => update(entriesRef.current.filter((entry) => entry.job?.status === 'running')) }
}
