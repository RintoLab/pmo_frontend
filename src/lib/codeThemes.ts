/**
 * 文档代码高亮主题（Shiki BundledTheme 精选子集）。
 *
 * - `auto`：跟随当前应用主题的配套（见 theme/companions.ts），应用主题一切配套就变。
 * - 其它 id：阅读设置里的覆盖项，强制用指定 Shiki 主题。
 */
import type { BundledTheme } from 'shiki'
import type { MessageKey } from '@/i18n'
import { getThemeCompanion, SCHEME_COMPANION_FALLBACK } from '@/theme/companions'
import type { ThemeMeta } from '@/theme/themes'

export type CodeThemeId =
  | 'auto'
  | 'gruvbox-dark-medium'
  | 'gruvbox-light-medium'
  | 'github-dark'
  | 'github-light'
  | 'one-dark-pro'
  | 'one-light'
  | 'dracula'
  | 'nord'
  | 'catppuccin-mocha'
  | 'catppuccin-latte'
  | 'tokyo-night'
  | 'solarized-dark'
  | 'solarized-light'

export interface CodeThemeOption {
  id: CodeThemeId
  /** Shiki 主题 id；auto 为 null，运行时按应用主题解析 */
  shiki: BundledTheme | null
  scheme: 'auto' | 'light' | 'dark'
  labelKey: MessageKey
}

export const CODE_THEME_OPTIONS: CodeThemeOption[] = [
  { id: 'auto', shiki: null, scheme: 'auto', labelKey: 'doc.reader.codeTheme.auto' },
  {
    id: 'gruvbox-dark-medium',
    shiki: 'gruvbox-dark-medium',
    scheme: 'dark',
    labelKey: 'doc.reader.codeTheme.gruvbox-dark-medium',
  },
  {
    id: 'gruvbox-light-medium',
    shiki: 'gruvbox-light-medium',
    scheme: 'light',
    labelKey: 'doc.reader.codeTheme.gruvbox-light-medium',
  },
  {
    id: 'github-dark',
    shiki: 'github-dark',
    scheme: 'dark',
    labelKey: 'doc.reader.codeTheme.github-dark',
  },
  {
    id: 'github-light',
    shiki: 'github-light',
    scheme: 'light',
    labelKey: 'doc.reader.codeTheme.github-light',
  },
  {
    id: 'one-dark-pro',
    shiki: 'one-dark-pro',
    scheme: 'dark',
    labelKey: 'doc.reader.codeTheme.one-dark-pro',
  },
  {
    id: 'one-light',
    shiki: 'one-light',
    scheme: 'light',
    labelKey: 'doc.reader.codeTheme.one-light',
  },
  {
    id: 'dracula',
    shiki: 'dracula',
    scheme: 'dark',
    labelKey: 'doc.reader.codeTheme.dracula',
  },
  {
    id: 'nord',
    shiki: 'nord',
    scheme: 'dark',
    labelKey: 'doc.reader.codeTheme.nord',
  },
  {
    id: 'catppuccin-mocha',
    shiki: 'catppuccin-mocha',
    scheme: 'dark',
    labelKey: 'doc.reader.codeTheme.catppuccin-mocha',
  },
  {
    id: 'catppuccin-latte',
    shiki: 'catppuccin-latte',
    scheme: 'light',
    labelKey: 'doc.reader.codeTheme.catppuccin-latte',
  },
  {
    id: 'tokyo-night',
    shiki: 'tokyo-night',
    scheme: 'dark',
    labelKey: 'doc.reader.codeTheme.tokyo-night',
  },
  {
    id: 'solarized-dark',
    shiki: 'solarized-dark',
    scheme: 'dark',
    labelKey: 'doc.reader.codeTheme.solarized-dark',
  },
  {
    id: 'solarized-light',
    shiki: 'solarized-light',
    scheme: 'light',
    labelKey: 'doc.reader.codeTheme.solarized-light',
  },
]

export const DEFAULT_CODE_THEME_ID: CodeThemeId = 'auto'

const BY_ID = new Map(CODE_THEME_OPTIONS.map((o) => [o.id, o]))

export function getCodeThemeOption(id: string): CodeThemeOption {
  return BY_ID.get(id as CodeThemeId) ?? BY_ID.get(DEFAULT_CODE_THEME_ID)!
}

export function isCodeThemeId(value: unknown): value is CodeThemeId {
  return typeof value === 'string' && BY_ID.has(value as CodeThemeId)
}

/**
 * 解析最终 Shiki 主题。
 * - auto → 应用主题配套（无登记则 scheme fallback）
 * - 具体 id → 覆盖配套；未知 id 再 fallback
 */
export function resolveShikiTheme(
  override: CodeThemeId,
  appTheme: ThemeMeta,
): BundledTheme {
  if (override !== 'auto') {
    const opt = getCodeThemeOption(override)
    if (opt.shiki) return opt.shiki
  }
  return getThemeCompanion(appTheme).code
}

/** 仅 scheme 已知、尚无 ThemeMeta 时的兜底（测试 / 边界） */
export function resolveShikiThemeByScheme(scheme: 'light' | 'dark'): BundledTheme {
  return SCHEME_COMPANION_FALLBACK[scheme].code
}
