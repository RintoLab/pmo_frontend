import type { ApiError } from '@/api/errors'
import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import type { CaseFilter } from '@/api/cases'

// Only navigation hints, never response bodies, credentials or editor state.
// In particular, do not put free-text filters into history.state.
type Position = {
  returnRevision?: string
  focus: string
  top: number
  filter?: CaseFilter
  cursors?: (string | null)[]
  side?: 'candidate' | 'base'
}
const positions = new Map<string, Position>()

export function clearPositions() {
  positions.clear()
}

export function useClearOnUnauthorized(error: ApiError | null) {
  useEffect(() => {
    if (error?.status === 401) {
      clearPositions()
      window.dispatchEvent(new Event('cases:unauthorized'))
    }
  }, [error])
}

export function remember(key: string, element: HTMLElement, extra: Partial<Position> = {}) {
  if (positions.size >= 20) positions.delete(positions.keys().next().value ?? '')
  const parent = element.closest<HTMLElement>('[data-case-scroll],main')
  positions.set(key, { focus: element.id, top: parent?.scrollTop ?? 0, ...extra })
}

export function usePosition() {
  return positions.get(useLocation().key)
}

export function useRestoreFocus(ready: boolean, prefix: string) {
  const { key } = useLocation()
  useEffect(() => {
    const saved = positions.get(key)
    if (!ready || !saved?.focus.startsWith(prefix)) return
    const node = document.getElementById(saved.focus) ?? document.getElementById(prefix)
    if (!node) return
    const parent = node.closest<HTMLElement>('[data-case-scroll],main')
    if (parent) parent.scrollTop = saved.top
    node.focus({ preventScroll: true })
    if (node.id === prefix) node.scrollIntoView({ block: 'nearest' })
    positions.delete(key)
  }, [ready, key, prefix])
}

export const casePath = (id: string, rid: string) => '/cases/' + id + '/revisions/' + rid
export const habitPath = (id: string, rid: string) => '/habits/' + id + '?review=' + rid
