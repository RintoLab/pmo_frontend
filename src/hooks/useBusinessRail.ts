import { useCallback, useState } from 'react'

/** Mount with the revision owner. Explicit opening (e.g. a selection) wins over the layout default. */
export function useBusinessRail() {
  const [sideBySide, setSideBySide] = useState(false)
  const [choice, onOpenChange] = useState<boolean>()
  const panesRef = useCallback((panes: HTMLDivElement | null) => {
    if (!panes) return
    // Ask the actual container layout, not the screen size of the enclosing workbench.
    const measure = () => setSideBySide(getComputedStyle(panes).flexDirection === 'row')
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(panes)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])
  return { panesRef, open: choice ?? sideBySide, onOpenChange }
}
