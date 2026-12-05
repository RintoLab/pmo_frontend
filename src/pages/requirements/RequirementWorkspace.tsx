import { useLayoutEffect, useRef } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { HomePage } from '@/pages/HomePage'

import { requirementDetailPath, requirementListOrigin, type OpenRequirement, type RequirementDestination } from './requirementWorkspaceLocation'

/** Keep the actual list mounted while reading a requirement; it owns its expansion and loaded branches. */
export function RequirementWorkspace() {
  const location = useLocation()
  const navigate = useNavigate()
  const onList = location.pathname === '/'
  const origin = requirementListOrigin(location)
  const scroller = useRef<HTMLDivElement>(null)
  const snapshot = useRef<{ key: string; scroll: number; rowId: string; destination?: RequirementDestination } | null>(null)

  useLayoutEffect(() => {
    const list = scroller.current
    const saved = snapshot.current
    if (!onList || !list || !saved || saved.key !== location.key) return
    list.scrollTop = saved.scroll
    const links = Array.from(list.querySelectorAll<HTMLElement>('[data-requirement-link]'))
    const row = links.find((link) => link.dataset.requirementLink === saved.rowId && link.dataset.requirementDestination === saved.destination)
      ?? links.find((link) => link.dataset.requirementLink === saved.rowId)
    const target = row ?? list.querySelector<HTMLElement>('[data-requirement-list-heading]')
    target?.focus({ preventScroll: true })
  }, [onList, location.key])

  const openRequirement: OpenRequirement = (id, destination) => {
    const listOrigin = { key: location.key, search: location.search, hash: location.hash, rowId: id, depth: 1 }
    snapshot.current = { key: location.key, scroll: scroller.current?.scrollTop ?? 0, rowId: id, destination }
    navigate(requirementDetailPath(id, destination), { state: { requirementList: listOrigin } })
  }

  return <>
    {onList || origin ? <div ref={scroller} hidden={!onList} className="min-h-0 flex-1 overflow-auto" data-requirement-list-scroll>
      <HomePage workbench={{ active: onList, search: onList ? location.search : origin?.search ?? '', openRequirement }} />
    </div> : null}
    <Outlet />
  </>
}
