import { parseJob } from '@/api/jobs'
import { config } from '@/config'
import type { RequirementEstimationEntry } from '@/types/requirements'

const key = `pmo-requirement-estimation:${config.apiBaseUrl}`

export function readRequirementEstimationCache(): RequirementEstimationEntry[] {
  try {
    const entries: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (!Array.isArray(entries)) return []
    return entries.flatMap((entry) => {
      if (!entry || typeof entry.requirement_id !== 'string' || typeof entry.title !== 'string') return []
      const job = parseJob(entry.job)
      return job?.status === 'running' ? [{ requirement_id: entry.requirement_id, title: entry.title, job, reason: null }] : []
    })
  } catch { return [] }
}

export function writeRequirementEstimationCache(entries: RequirementEstimationEntry[]) {
  try {
    const running = entries.filter((entry) => entry.job?.status === 'running')
    if (running.length) localStorage.setItem(key, JSON.stringify(running))
    else localStorage.removeItem(key)
  } catch { /* Storage may be disabled. The current page still tracks jobs. */ }
}
