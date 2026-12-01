import { createContext } from 'react'

export const WorkbenchContext = createContext<{
  panel: HTMLDivElement | null
  status: HTMLDivElement | null
  title: HTMLDivElement | null
  trail: HTMLDivElement | null
  chatActions: HTMLDivElement | null
  openProjectPicker: () => void
  dismissMobilePanel: () => void
} | null>(null)
