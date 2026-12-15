import { createContext } from 'react'

export const WorkbenchContext = createContext<{
  panel: HTMLDivElement | null
  setHasPanel: (present: boolean) => void
  setPanelLabel: (label?: string) => void
  desktopPanelOpen: boolean
  mobilePanelOpen: boolean
  panelOpen: boolean
  focusPanelToggle: () => void
  status: HTMLDivElement | null
  trail: HTMLDivElement | null
  chatActions: HTMLDivElement | null
  statusEnd: HTMLDivElement | null
  showPanel: () => void
  showMobilePanel: () => void
  dismissMobilePanel: () => void
} | null>(null)
