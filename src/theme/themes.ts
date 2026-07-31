import type { MessageKey } from '@/i18n'

/**
 * 主题注册表。
 *
 * 新增主题只需三步：
 * 1. 在 THEMES 中追加一条记录；
 * 2. 在 index.css 中增加对应的 `html[data-theme='<id>'] { ... }` 变量块；
 * 3. 在 companions.ts 登记文档代码/图表配套（可省略，会按 scheme fallback）。
 *
 * `scheme` 表示该主题属于亮色系还是暗色系，
 * 用于「跟随系统」模式下按系统偏好挑选同系主题，
 * 以及设置浏览器的 color-scheme（影响滚动条、表单控件等原生 UI）。
 *
 * 配色均来自开源调色板（MIT / 公共领域），无商业版权负担：
 * Solarized、Dracula、Nord、Catppuccin、Gruvbox、Tokyo Night、Flexoki、Doom One。
 */
export interface ThemeMeta {
  id: string
  /** 主题名的文案 key（见 src/i18n/locales），随界面语言切换 */
  labelKey: MessageKey
  scheme: 'light' | 'dark'
}

export const THEMES: ThemeMeta[] = [
  // light
  { id: 'light', labelKey: 'theme.name.light', scheme: 'light' },
  { id: 'doom-one-light', labelKey: 'theme.name.doom-one-light', scheme: 'light' },
  { id: 'solarized', labelKey: 'theme.name.solarized', scheme: 'light' },
  { id: 'catppuccin-latte', labelKey: 'theme.name.catppuccin-latte', scheme: 'light' },
  { id: 'gruvbox-light', labelKey: 'theme.name.gruvbox-light', scheme: 'light' },
  { id: 'flexoki', labelKey: 'theme.name.flexoki', scheme: 'light' },
  // dark
  { id: 'dark', labelKey: 'theme.name.dark', scheme: 'dark' },
  { id: 'doom-one', labelKey: 'theme.name.doom-one', scheme: 'dark' },
  { id: 'dracula', labelKey: 'theme.name.dracula', scheme: 'dark' },
  { id: 'nord', labelKey: 'theme.name.nord', scheme: 'dark' },
  { id: 'catppuccin-mocha', labelKey: 'theme.name.catppuccin-mocha', scheme: 'dark' },
  { id: 'tokyo-night', labelKey: 'theme.name.tokyo-night', scheme: 'dark' },
  { id: 'gruvbox', labelKey: 'theme.name.gruvbox', scheme: 'dark' },
  { id: 'flexoki-dark', labelKey: 'theme.name.flexoki-dark', scheme: 'dark' },
]

export const DEFAULT_THEME_ID = THEMES[0].id

/** 「跟随系统」或浏览器内核下的 color-scheme 取值 */
export type ThemeMode = 'system' | string

export function getTheme(id: string): ThemeMeta {
  return THEMES.find((t) => t.id === id) ?? THEMES[0]
}

/** 根据系统偏好，在同系主题中挑选一个 */
export function resolveSystemTheme(systemPrefersDark: boolean): ThemeMeta {
  const scheme = systemPrefersDark ? 'dark' : 'light'
  return THEMES.find((t) => t.scheme === scheme) ?? THEMES[0]
}
