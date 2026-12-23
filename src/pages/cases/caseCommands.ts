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
  const impact = await getDeletionImpact(id, signal)
  await Promise.all(impactGroups.map(async group => {
    const first = impact.groups[group]
    const rows = [...first.items]
    const seen = new Set<string>()
    const cursors = new Set<string>()
    function validate(items: typeof rows) {
      for (const item of items) {
        if (seen.has(item.id)) invalidCaseResponse()
        seen.add(item.id)
      }
      if (seen.size > impact.counts[group]) invalidCaseResponse()
    }
    validate(rows)
    let cursor = first.next_cursor
    while (cursor !== null) {
      if (cursors.has(cursor) || seen.size >= impact.counts[group]) invalidCaseResponse()
      cursors.add(cursor)
      const page = await getImpactPage(id, group, cursor, impact.impact_version, signal)
      validate(page.items)
      for (const item of page.items) rows.push(item)
      cursor = page.next_cursor
    }
    if (seen.size !== impact.counts[group]) invalidCaseResponse()
    impact.groups[group] = { items: rows, next_cursor: null }
  }))
  return impact
}
