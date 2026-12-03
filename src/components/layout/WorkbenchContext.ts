import { createContext } from 'react'

export const WorkbenchContext = createContext<{
  panel: HTMLDivElement | null
  status: HTMLDivElement | null
  trail: HTMLDivElement | null
  chatActions: HTMLDivElement | null
  dismissMobilePanel: () => void
} | null>(null)
