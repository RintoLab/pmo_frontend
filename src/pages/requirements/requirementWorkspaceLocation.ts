import type { Location } from 'react-router-dom'

export type RequirementDestination = 'gaps' | 'children'
export type OpenRequirement = (id: string, destination?: RequirementDestination) => void

export function requirementDetailPath(id: string, destination?: RequirementDestination) {
  return `/requirements/${encodeURIComponent(id)}${destination === 'gaps' ? '?view=unestimated' : destination === 'children' ? '?view=children' : ''}`
}

type ListOrigin = { key: string; search: string; hash: string; rowId: string; depth: number }

export function requirementListOrigin(location: Location): ListOrigin | undefined {
  const origin = location.state?.requirementList as ListOrigin | undefined
  return origin?.key && typeof origin.search === 'string' && typeof origin.depth === 'number' ? origin : undefined
}
