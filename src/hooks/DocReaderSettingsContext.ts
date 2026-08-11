import { createContext, useContext } from 'react'
import type { DocReaderSettings } from '@/lib/docReaderSettings'

export interface DocReaderSettingsContextValue {
  settings: DocReaderSettings
  updateSettings: (patch: Partial<DocReaderSettings>) => void
}

export const DocReaderSettingsContext =
  createContext<DocReaderSettingsContextValue | null>(null)

export function useDocReaderSettings(): DocReaderSettingsContextValue {
  const context = useContext(DocReaderSettingsContext)
  if (!context) {
    throw new Error('useDocReaderSettings 必须在 <DocReaderSettingsProvider> 内使用')
  }
  return context
}
