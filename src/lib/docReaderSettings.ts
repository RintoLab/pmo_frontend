import type { CodeThemeId } from '@/lib/codeThemes'
import { DEFAULT_CODE_THEME_ID, isCodeThemeId } from '@/lib/codeThemes'
import type { DocFontId } from '@/lib/docFonts'
import { getFontOption } from '@/lib/docFonts'
import type { MermaidThemeId } from '@/lib/mermaidThemes'
import { DEFAULT_MERMAID_THEME_ID, isMermaidThemeId } from '@/lib/mermaidThemes'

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
  /** 代码/图表覆盖所绑定的应用主题 id。 */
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

/** 解析 localStorage 原文；非法内容一律回落默认值。 */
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

/** 按当前应用主题对齐阅读副主题覆盖。 */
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

export function hasDocReaderThemeOverride(
  settings: Pick<DocReaderSettings, 'codeTheme' | 'mermaidTheme'>,
): boolean {
  return hasThemeOverride(settings)
}
