import { getDeletionImpact, getImpactPage, impactGroups, invalidCaseResponse, type DeletionImpact } from '@/api/cases'
import { ApiError } from '@/api/errors'

export function validCaseTitle(value: string) {
  return Boolean(value.trim()) && !/[\r\n\u2028\u2029]/u.test(value) && validCaseText(value) && new TextEncoder().encode(value).length <= 240
}

export function validCaseText(value: string) {
  return !value.includes('\0') && !/[\uD800-\uDFFF]/u.test(value)
}

export function validCaseBody(value: string) {
  return Boolean(value.trim()) && validCaseText(value)
}

export function unknownWrite(error: unknown) {
  return !(error instanceof ApiError) || error.status < 400 || error.status >= 500
}

export function acceptsDeleteSuffix(impact: Pick<DeletionImpact, 'id' | 'pending_delete'>, suffix: string) {
  const normalized = suffix.trim().toLowerCase()
  return impact.pending_delete || normalized.length === 8 && normalized === impact.id.slice(-8).toLowerCase()
}

export async function loadCompleteImpact(id: string, signal: AbortSignal): Promise<DeletionImpact> {
  const pending = new AbortController()
  const active = AbortSignal.any([signal, pending.signal])
  const impact = await getDeletionImpact(id, active)
  try {
    await Promise.all(impactGroups.map(async group => {
      const rows: DeletionImpact['groups'][typeof group]['items'] = []
      const seen = new Set<string>()
      const cursors = new Set<string>()
      let page = impact.groups[group]
      while (true) {
        active.throwIfAborted()
        if (page.next_cursor !== null && !page.items.length ||
            group === 'document_labels' && page.items.length > 20) invalidCaseResponse()
        for (const item of page.items) {
          const key = item.id.toLowerCase()
          const previous = rows.at(-1)
          if (seen.has(key) ||
              group === 'document_labels' && previous && previous.id.toLowerCase() >= key) invalidCaseResponse()
          seen.add(key)
          rows.push(item)
        }
        if (seen.size > impact.counts[group]) invalidCaseResponse()
        const cursor = page.next_cursor
        if (cursor === null) break
        if (cursors.has(cursor) || seen.size >= impact.counts[group]) invalidCaseResponse()
        cursors.add(cursor)
        page = await getImpactPage(id, group, cursor, impact.impact_version, active)
        if (!page.items.length) invalidCaseResponse()
      }
      if (seen.size !== impact.counts[group]) invalidCaseResponse()
      impact.groups[group] = { items: rows, next_cursor: null }
    }))
    return impact
  } finally {
    pending.abort()
  }
}
