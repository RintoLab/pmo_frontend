import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { ThemeContext, type ThemeContextValue } from './context'
import {
  getTheme,
  resolveSystemTheme,
  THEMES,
  type ThemeMeta,
  type ThemeMode,
} from './themes'

const STORAGE_KEY = 'pmo-theme'

function readInitialMode(): ThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved && (saved === 'system' || THEMES.some((t) => t.id === saved))) {
      return saved
    }
  } catch {
    /* localStorage 不可用时忽略 */
  }
  return 'system'
}

function applyTheme(theme: ThemeMeta) {
  const root = document.documentElement
  root.dataset.theme = theme.id
  root.style.colorScheme = theme.scheme
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(readInitialMode)
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches,
  )

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const resolved = useMemo(
    () => (mode === 'system' ? resolveSystemTheme(systemDark) : getTheme(mode)),
    [mode, systemDark],
  )

  useEffect(() => {
    applyTheme(resolved)
  }, [resolved])

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      /* ignore */
    }
  }, [])

  const value = useMemo<ThemeContextValue>(
    () => ({ mode, resolved, themes: THEMES, setMode }),
    [mode, resolved, setMode],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
