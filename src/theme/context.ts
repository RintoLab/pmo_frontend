import { createContext, useContext } from 'react'
import type { ThemeMeta, ThemeMode } from './themes'

export interface ThemeContextValue {
  /** 用户选择的模式：'system' 或某个主题 id */
  mode: ThemeMode
  /** 实际生效的主题（system 模式下按系统偏好解析） */
  resolved: ThemeMeta
  /** 全部可用主题 */
  themes: ThemeMeta[]
  setMode: (mode: ThemeMode) => void
}

export const ThemeContext = createContext<ThemeContextValue | null>(null)

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext)
  if (!ctx) {
    throw new Error('useTheme 必须在 <ThemeProvider> 内使用')
  }
  return ctx
}
