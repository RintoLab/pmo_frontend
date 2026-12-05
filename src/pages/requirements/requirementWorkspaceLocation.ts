import type { Location } from 'react-router-dom'

export function requirementDetailPath(id: string) {
  return `/requirements/${encodeURIComponent(id)}`
}

type ListOrigin = { key: string; search: string; hash: string; rowId: string; depth: number }

export function requirementListOrigin(location: Location): ListOrigin | undefined {
  const origin = location.state?.requirementList as ListOrigin | undefined
  return origin?.key && typeof origin.search === 'string' && typeof origin.depth === 'number' ? origin : undefined
}
