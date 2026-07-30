import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { I18nContext, type I18nContextValue } from './context'
import {
  detectInitialLocale,
  setActiveLocale,
  translate,
  type LocaleId,
  type MessageKey,
  type MessageParams,
} from './index'

const STORAGE_KEY = 'pmo-locale'

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<LocaleId>(() =>
    detectInitialLocale(STORAGE_KEY),
  )

  useEffect(() => {
    document.documentElement.lang = locale
    setActiveLocale(locale)
  }, [locale])

  const setLocale = useCallback((next: LocaleId) => {
    setLocaleState(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      /* ignore */
    }
  }, [])

  const t = useCallback(
    (key: MessageKey, params?: MessageParams) => translate(locale, key, params),
    [locale],
  )

  const value = useMemo<I18nContextValue>(
    () => ({ locale, setLocale, t }),
    [locale, setLocale, t],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}
