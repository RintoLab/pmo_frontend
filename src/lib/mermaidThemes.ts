/**
 * 文档 Mermaid 图表主题（mermaid 内置 theme 精选）。
 *
 * - `auto`：跟随当前应用主题的配套（见 theme/companions.ts）
 * - 其它 id：阅读设置覆盖项
 */
import type { MessageKey } from '@/i18n'
import { getThemeCompanion, SCHEME_COMPANION_FALLBACK } from '@/theme/companions'
import type { ThemeMeta } from '@/theme/themes'

/** mermaid config.theme 合法值（去掉 null） */
export type MermaidBuiltinTheme =
  | 'default'
  | 'base'
  | 'dark'
  | 'forest'
  | 'neutral'
  | 'neo'
  | 'neo-dark'
  | 'redux'
  | 'redux-dark'
  | 'redux-color'
  | 'redux-dark-color'

export type MermaidThemeId = 'auto' | MermaidBuiltinTheme

export interface MermaidThemeOption {
  id: MermaidThemeId
  /** mermaid theme 名；auto 为 null */
  mermaid: MermaidBuiltinTheme | null
  scheme: 'auto' | 'light' | 'dark'
  labelKey: MessageKey
}

export const MERMAID_THEME_OPTIONS: MermaidThemeOption[] = [
  { id: 'auto', mermaid: null, scheme: 'auto', labelKey: 'doc.reader.mermaidTheme.auto' },
  {
    id: 'default',
    mermaid: 'default',
    scheme: 'light',
    labelKey: 'doc.reader.mermaidTheme.default',
  },
  {
    id: 'neutral',
    mermaid: 'neutral',
    scheme: 'light',
    labelKey: 'doc.reader.mermaidTheme.neutral',
  },
  {
    id: 'base',
    mermaid: 'base',
    scheme: 'light',
    labelKey: 'doc.reader.mermaidTheme.base',
  },
  {
    id: 'forest',
    mermaid: 'forest',
    scheme: 'light',
    labelKey: 'doc.reader.mermaidTheme.forest',
  },
  {
    id: 'neo',
    mermaid: 'neo',
    scheme: 'light',
    labelKey: 'doc.reader.mermaidTheme.neo',
  },
  {
    id: 'dark',
    mermaid: 'dark',
    scheme: 'dark',
    labelKey: 'doc.reader.mermaidTheme.dark',
  },
  {
    id: 'neo-dark',
    mermaid: 'neo-dark',
    scheme: 'dark',
    labelKey: 'doc.reader.mermaidTheme.neo-dark',
  },
  {
    id: 'redux',
    mermaid: 'redux',
    scheme: 'light',
    labelKey: 'doc.reader.mermaidTheme.redux',
  },
  {
    id: 'redux-dark',
    mermaid: 'redux-dark',
    scheme: 'dark',
    labelKey: 'doc.reader.mermaidTheme.redux-dark',
  },
  {
    id: 'redux-color',
    mermaid: 'redux-color',
    scheme: 'light',
    labelKey: 'doc.reader.mermaidTheme.redux-color',
  },
  {
    id: 'redux-dark-color',
    mermaid: 'redux-dark-color',
    scheme: 'dark',
    labelKey: 'doc.reader.mermaidTheme.redux-dark-color',
  },
]

export const DEFAULT_MERMAID_THEME_ID: MermaidThemeId = 'auto'

const BY_ID = new Map(MERMAID_THEME_OPTIONS.map((o) => [o.id, o]))

export function getMermaidThemeOption(id: string): MermaidThemeOption {
  return BY_ID.get(id as MermaidThemeId) ?? BY_ID.get(DEFAULT_MERMAID_THEME_ID)!
}

export function isMermaidThemeId(value: unknown): value is MermaidThemeId {
  return typeof value === 'string' && BY_ID.has(value as MermaidThemeId)
}

/**
 * 解析最终 Mermaid 主题。
 * - auto → 应用主题配套
 * - 具体 id → 覆盖配套
 */
export function resolveMermaidTheme(
  override: MermaidThemeId,
  appTheme: ThemeMeta,
): MermaidBuiltinTheme {
  if (override !== 'auto') {
    const opt = getMermaidThemeOption(override)
    if (opt.mermaid) return opt.mermaid
  }
  return getThemeCompanion(appTheme).mermaid
}

export function resolveMermaidThemeByScheme(
  scheme: 'light' | 'dark',
): MermaidBuiltinTheme {
  return SCHEME_COMPANION_FALLBACK[scheme].mermaid
}
