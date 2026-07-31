/**
 * 应用主题 → 文档「副主题」配套表。
 *
 * 阅读设置里 codeTheme / mermaidTheme 为 `auto` 时，按当前 resolved 应用主题取配套；
 * 无精确条目时回落到同 scheme 的默认。阅读设置里的具体选项是覆盖，不是另一套独立状态。
 *
 * code 使用 Shiki BundledTheme id；mermaid 使用 mermaid 内置 theme 名。
 */
import type { BundledTheme } from 'shiki'
import type { MermaidBuiltinTheme } from '@/lib/mermaidThemes'
import type { ThemeMeta } from './themes'

export interface ThemeCompanion {
  code: BundledTheme
  mermaid: MermaidBuiltinTheme
}

/** 按 scheme 的兜底：新主题未登记配套时仍有合理默认 */
export const SCHEME_COMPANION_FALLBACK: Record<'light' | 'dark', ThemeCompanion> = {
  light: { code: 'github-light', mermaid: 'default' },
  dark: { code: 'one-dark-pro', mermaid: 'dark' },
}

/**
 * 与 THEMES 一一对应的配套。
 * 优先同名调色板（dracula→dracula）；Shiki/Mermaid 无同款时选观感接近的开源主题。
 */
export const THEME_COMPANIONS: Record<string, ThemeCompanion> = {
  // light
  light: { code: 'github-light', mermaid: 'default' },
  // Doom One Light 源自 Atom One Light → Shiki one-light
  'doom-one-light': { code: 'one-light', mermaid: 'default' },
  solarized: { code: 'solarized-light', mermaid: 'neutral' },
  'catppuccin-latte': { code: 'catppuccin-latte', mermaid: 'default' },
  'gruvbox-light': { code: 'gruvbox-light-medium', mermaid: 'forest' },
  // Flexoki 无 Shiki 同款 → One Light / neutral 作观感接近的 fallback
  flexoki: { code: 'one-light', mermaid: 'neutral' },

  // dark
  dark: { code: 'one-dark-pro', mermaid: 'dark' },
  // Doom One 源自 Atom One Dark → Shiki one-dark-pro
  'doom-one': { code: 'one-dark-pro', mermaid: 'dark' },
  dracula: { code: 'dracula', mermaid: 'dark' },
  nord: { code: 'nord', mermaid: 'dark' },
  'catppuccin-mocha': { code: 'catppuccin-mocha', mermaid: 'dark' },
  'tokyo-night': { code: 'tokyo-night', mermaid: 'dark' },
  gruvbox: { code: 'gruvbox-dark-medium', mermaid: 'dark' },
  'flexoki-dark': { code: 'one-dark-pro', mermaid: 'dark' },
}

export function getThemeCompanion(theme: ThemeMeta): ThemeCompanion {
  return THEME_COMPANIONS[theme.id] ?? SCHEME_COMPANION_FALLBACK[theme.scheme]
}
