import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { RequirementCardsContext, type RequirementCardTarget } from '@/hooks/RequirementCardsContext'
import { useRequirementEstimation } from '@/hooks/useRequirementEstimation'
import { RequirementCard } from './RequirementCard'
import { useRequirementPrioritization } from '@/hooks/useRequirementPrioritization'

/** One card and one estimation controller; closing a card never stops background jobs. */
export function RequirementCardsProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<RequirementCardTarget[]>([])
  const trigger = useRef<HTMLElement | null>(null)
  const closing = useRef(false)
  const [revision, setRevision] = useState(0)
  const changed = useCallback(() => setRevision((value) => value + 1), [])
  const estimation = useRequirementEstimation(changed)
  const prioritization = useRequirementPrioritization(changed)
  const { pathname, search } = useLocation()
  const previousPath = useRef(pathname)
  const navigate = useNavigate()
  const close = useCallback(() => { closing.current = true; setStack([]) }, [])
  const restoreFocus = useCallback((event: Event) => {
    event.preventDefault()
    if (closing.current && trigger.current?.isConnected) trigger.current.focus()
  }, [])
  const back = useCallback(() => setStack((previous) => previous.slice(0, -1)), [])
  const open = useCallback((target: RequirementCardTarget) => {
    closing.current = false
    if (stack.length === 0) trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setStack((previous) => {
      const index = previous.findIndex((item) => item.id === target.id)
      return index < 0 ? [...previous, target] : [...previous.slice(0, index), target]
    })
  }, [stack.length])

  // Old shared detail links land on the list and open the same card. Ordinary
  // card navigation stays in place, preserving the underlying page and filters.
  useEffect(() => {
    const params = new URLSearchParams(search)
    const id = params.get('requirement')
    const slug = params.get('project')
    if (id && slug) {
      setStack([{ id, slug }])
      params.delete('requirement')
      navigate({ pathname, search: params.toString() }, { replace: true })
    } else if (previousPath.current !== pathname) {
      close()
    }
    previousPath.current = pathname
  }, [pathname, search, navigate, close])

  const active = stack.at(-1)
  return <RequirementCardsContext value={{ open, close, restoreFocus, back, canGoBack: stack.length > 1, changed, revision, estimation, prioritization }}>
    {children}
    {active ? <RequirementCard key={`${active.slug}/${active.id}`} target={active} /> : null}
  </RequirementCardsContext>
}
