import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { CodeThemeId } from '@/lib/codeThemes'
import { DEFAULT_CODE_THEME_ID, isCodeThemeId } from '@/lib/codeThemes'
import type { DocFontId } from '@/lib/docFonts'
import { getFontOption } from '@/lib/docFonts'
import type { MermaidThemeId } from '@/lib/mermaidThemes'
import { DEFAULT_MERMAID_THEME_ID, isMermaidThemeId } from '@/lib/mermaidThemes'
import { useTheme } from '@/theme/context'

/**
 * 文档阅读偏好：正文字体/字号、标题字体/字号、代码高亮与 Mermaid 主题。
 *
 * 主题优先级（高 → 低）：
 * 1. 应用主题（全局）及其配套（companions）
 * 2. 阅读设置中的代码/图表覆盖——仅绑定在「设置时的应用主题」上；
 *    一切换应用主题，覆盖即取消，回到跟随。
 *
 * 字体/字号不随应用主题重置。
 */

export interface DocReaderSettings {
  body: DocFontId
  heading: DocFontId
  /** 正文字号（px）；段落/列表/表格/代码等以 em 相对此值缩放 */
  size: number
  /** 标题字号基准（px）；h1~h6 按倍率相对此值缩放 */
  headingSize: number
  /** 代码块 Shiki 主题；auto = 跟随应用主题配套 */
  codeTheme: CodeThemeId
  /** Mermaid 图表主题；auto = 跟随应用主题配套 */
  mermaidTheme: MermaidThemeId
  /**
   * 代码/图表覆盖所绑定的应用主题 id。
   * 有覆盖时必填；与当前应用主题不一致则覆盖作废。
   */
  boundAppThemeId: string | null
}

/** 字号范围偏大，照顾大字阅读需求；默认 15 与全局 body 一致 */
export const DOC_READER_SIZE = { min: 12, max: 28, step: 0.5, defaultValue: 15 } as const

export const DOC_READER_DEFAULTS: DocReaderSettings = {
  body: 'theme',
  heading: 'theme',
  size: DOC_READER_SIZE.defaultValue,
  headingSize: DOC_READER_SIZE.defaultValue,
  codeTheme: DEFAULT_CODE_THEME_ID,
  mermaidTheme: DEFAULT_MERMAID_THEME_ID,
  boundAppThemeId: null,
}

const STORAGE_KEY = 'pmo-doc-reader-settings'
/** 旧键（只存字体）；读取时兼容，下次写入自动迁移 */
const LEGACY_STORAGE_KEY = 'pmo-doc-reader-fonts'

function isDocFontId(value: unknown): value is DocFontId {
  return typeof value === 'string' && getFontOption(value as DocFontId).id === value
}

function normalizeSize(value: unknown): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return DOC_READER_SIZE.defaultValue
  return Math.min(DOC_READER_SIZE.max, Math.max(DOC_READER_SIZE.min, value))
}

function hasThemeOverride(settings: Pick<DocReaderSettings, 'codeTheme' | 'mermaidTheme'>): boolean {
  return (
    settings.codeTheme !== DEFAULT_CODE_THEME_ID ||
    settings.mermaidTheme !== DEFAULT_MERMAID_THEME_ID
  )
}

/** 解析 localStorage 原文；非法内容一律回落默认值。纯函数，便于测试 */
export function parseStoredSettings(raw: string | null): DocReaderSettings {
  if (!raw) return DOC_READER_DEFAULTS
  try {
    const parsed = JSON.parse(raw) as Partial<Record<keyof DocReaderSettings, unknown>>
    return {
      body: isDocFontId(parsed.body) ? parsed.body : 'theme',
      heading: isDocFontId(parsed.heading) ? parsed.heading : 'theme',
      size: normalizeSize(parsed.size),
      headingSize: normalizeSize(parsed.headingSize),
      codeTheme: isCodeThemeId(parsed.codeTheme) ? parsed.codeTheme : DEFAULT_CODE_THEME_ID,
      mermaidTheme: isMermaidThemeId(parsed.mermaidTheme)
        ? parsed.mermaidTheme
        : DEFAULT_MERMAID_THEME_ID,
      boundAppThemeId:
        typeof parsed.boundAppThemeId === 'string' && parsed.boundAppThemeId.length > 0
          ? parsed.boundAppThemeId
          : null,
    }
  } catch {
    return DOC_READER_DEFAULTS
  }
}

/**
 * 按当前应用主题对齐阅读副主题覆盖。
 * - 无覆盖：确保 bound 为空
 * - 有覆盖且 bound 为空（旧数据）：绑定到当前主题（保留覆盖直到下次切换）
 * - 有覆盖且 bound ≠ 当前：应用主题已变 → 取消覆盖
 */
export function reconcileThemeOverrides(
  settings: DocReaderSettings,
  appThemeId: string,
): DocReaderSettings {
  if (!hasThemeOverride(settings)) {
    if (settings.boundAppThemeId === null) return settings
    return { ...settings, boundAppThemeId: null }
  }

  if (settings.boundAppThemeId === null) {
    return { ...settings, boundAppThemeId: appThemeId }
  }

  if (settings.boundAppThemeId === appThemeId) return settings

  return {
    ...settings,
    codeTheme: DEFAULT_CODE_THEME_ID,
    mermaidTheme: DEFAULT_MERMAID_THEME_ID,
    boundAppThemeId: null,
  }
}

function persist(settings: DocReaderSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    /* ignore */
  }
}

function loadSettings(): DocReaderSettings {
  return parseStoredSettings(
    localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY),
  )
}

export interface DocReaderSettingsContextValue {
  settings: DocReaderSettings
  updateSettings: (patch: Partial<DocReaderSettings>) => void
}

const DocReaderSettingsContext = createContext<DocReaderSettingsContextValue | null>(null)

export function DocReaderSettingsProvider({ children }: { children: ReactNode }) {
  const { resolved } = useTheme()
  const appThemeIdRef = useRef(resolved.id)
  appThemeIdRef.current = resolved.id

  const [settings, setSettings] = useState<DocReaderSettings>(() =>
    reconcileThemeOverrides(loadSettings(), resolved.id),
  )

  // 应用主题一变：取消代码/图表覆盖，回到跟随
  useEffect(() => {
    setSettings((prev) => {
      const next = reconcileThemeOverrides(prev, resolved.id)
      if (
        next.codeTheme === prev.codeTheme &&
        next.mermaidTheme === prev.mermaidTheme &&
        next.boundAppThemeId === prev.boundAppThemeId
      ) {
        return prev
      }
      persist(next)
      return next
    })
  }, [resolved.id])

  const updateSettings = useCallback((patch: Partial<DocReaderSettings>) => {
    setSettings((prev) => {
      const merged = { ...prev, ...patch }

      // 改代码/图表主题时，把覆盖绑定到当前应用主题
      if ('codeTheme' in patch || 'mermaidTheme' in patch) {
        merged.boundAppThemeId = hasThemeOverride(merged) ? appThemeIdRef.current : null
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

export function useDocReaderSettings(): DocReaderSettingsContextValue {
  const ctx = useContext(DocReaderSettingsContext)
  if (!ctx) {
    throw new Error('useDocReaderSettings 必须在 <DocReaderSettingsProvider> 内使用')
  }
  return ctx
}
