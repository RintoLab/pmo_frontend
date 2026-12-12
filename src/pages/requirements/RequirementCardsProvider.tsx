import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { RequirementCardsContext, type RequirementCardTarget } from '@/hooks/RequirementCardsContext'
import { RequirementCard } from './RequirementCard'

export function RequirementCardsProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<RequirementCardTarget[]>([])
  const trigger = useRef<HTMLElement | null>(null)
  const closing = useRef(false)
  const [revision, setRevision] = useState(0)
  const changed = useCallback(() => setRevision((value) => value + 1), [])
  const { pathname, search } = useLocation()
  const previousPath = useRef(pathname)
  const navigate = useNavigate()
  const close = useCallback(() => { closing.current = true; setStack([]) }, [])
  const restoreFocus = useCallback((event: Event) => {
    event.preventDefault()
    if (!closing.current) return
    if (trigger.current?.isConnected) trigger.current.focus()
    else document.getElementById('requirements-list-heading')?.focus()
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
    if (id) {
      setStack([{ id }])
      params.delete('requirement')
      navigate({ pathname, search: params.toString() }, { replace: true })
    } else if (previousPath.current !== pathname) {
      close()
    }
    previousPath.current = pathname
  }, [pathname, search, navigate, close])

  const active = stack.at(-1)
  return <RequirementCardsContext value={{ open, close, restoreFocus, back, canGoBack: stack.length > 1, changed, revision }}>
    {children}
    {active ? <RequirementCard key={active.id} target={active} /> : null}
  </RequirementCardsContext>
}
