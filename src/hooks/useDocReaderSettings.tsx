import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { DocReaderSettingsContext } from '@/hooks/DocReaderSettingsContext'
import {
  hasDocReaderThemeOverride,
  parseStoredSettings,
  reconcileThemeOverrides,
  type DocReaderSettings,
} from '@/lib/docReaderSettings'
import { useTheme } from '@/theme/context'

/**
 * 文档阅读偏好：正文字体/字号、标题字体/字号、代码高亮与 Mermaid 主题。
 * 代码和图表覆盖仅绑定到设置时的应用主题；切换主题后恢复跟随。
 */

const STORAGE_KEY = 'pmo-doc-reader-settings'
/** 旧键（只存字体）；读取时兼容，下次写入自动迁移 */
const LEGACY_STORAGE_KEY = 'pmo-doc-reader-fonts'

function persist(settings: DocReaderSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    /* ignore */
  }
}

function loadSettings(): DocReaderSettings {
  try {
    return parseStoredSettings(localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY))
  } catch {
    return parseStoredSettings(null)
  }
}

export function DocReaderSettingsProvider({ children }: { children: ReactNode }) {
  const { resolved } = useTheme()
  const appThemeIdRef = useRef(resolved.id)
  appThemeIdRef.current = resolved.id

  const [settings, setSettings] = useState<DocReaderSettings>(() =>
    reconcileThemeOverrides(loadSettings(), resolved.id),
  )

  useEffect(() => {
    setSettings((previous) => {
      const next = reconcileThemeOverrides(previous, resolved.id)
      if (
        next.codeTheme === previous.codeTheme &&
        next.mermaidTheme === previous.mermaidTheme &&
        next.boundAppThemeId === previous.boundAppThemeId
      ) {
        return previous
      }
      persist(next)
      return next
    })
  }, [resolved.id])

  const updateSettings = useCallback((patch: Partial<DocReaderSettings>) => {
    setSettings((previous) => {
      const merged = { ...previous, ...patch }

      if ('codeTheme' in patch || 'mermaidTheme' in patch) {
        merged.boundAppThemeId = hasDocReaderThemeOverride(merged)
          ? appThemeIdRef.current
          : null
      }

      persist(merged)
      return merged
    })
  }, [])

  return (
    <DocReaderSettingsContext.Provider value={{ settings, updateSettings }}>
      {children}
    </DocReaderSettingsContext.Provider>
  )
}
