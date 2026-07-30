import { createContext, useContext } from 'react'
import type { LocaleId, MessageKey, MessageParams } from './index'

export interface I18nContextValue {
  locale: LocaleId
  setLocale: (locale: LocaleId) => void
  t: (key: MessageKey, params?: MessageParams) => string
}

export const I18nContext = createContext<I18nContextValue | null>(null)

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext)
  if (!ctx) {
    throw new Error('useI18n 必须在 <I18nProvider> 内使用')
  }
  return ctx
}

/** 只取翻译函数的便捷 hook */
export function useT() {
  return useI18n().t
}
