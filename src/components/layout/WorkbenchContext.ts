import { createContext } from 'react'

export const WorkbenchContext = createContext<{
  panel: HTMLDivElement | null
  desktopPanelOpen: boolean
  mobilePanelOpen: boolean
  status: HTMLDivElement | null
  trail: HTMLDivElement | null
  chatActions: HTMLDivElement | null
  statusEnd: HTMLDivElement | null
  dismissMobilePanel: () => void
} | null>(null)
