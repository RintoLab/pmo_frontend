/**
 * 文档代码块语法高亮（Shiki）。
 *
 * 与 MermaidBlock 相同策略：动态 import 主包，单例 highlighter，
 * 语言 / 主题均按需 load，避免首屏打进全部 grammar 与 theme。
 */
import type { BundledLanguage, BundledTheme, ThemedToken } from 'shiki'

export type HighlightedLine = ThemedToken[]

export interface HighlightResult {
  tokens: HighlightedLine[]
  fg: string
  bg: string
  theme: BundledTheme
}

const FALLBACK_THEME: BundledTheme = 'gruvbox-dark-medium'

type ShikiModule = typeof import('shiki')
type Highlighter = Awaited<ReturnType<ShikiModule['getSingletonHighlighter']>>

let shikiLoader: Promise<ShikiModule> | null = null
let highlighterPromise: Promise<Highlighter> | null = null

function loadShiki(): Promise<ShikiModule> {
  shikiLoader ??= import('shiki')
  return shikiLoader
}

async function getHighlighter(): Promise<Highlighter> {
  highlighterPromise ??= loadShiki().then((shiki) =>
    shiki.getSingletonHighlighter({
      themes: [FALLBACK_THEME],
      langs: [],
    }),
  )
  return highlighterPromise
}

/** 将 fence 语言标记解析为 Shiki 已打包语言；未知则 null（走 plaintext）。 */
export function resolveBundledLang(lang: string): BundledLanguage | null {
  const key = lang.trim().toLowerCase()
  if (!key) return null
  // 真正是否存在放到 highlightCode 里用 bundledLanguages 校验
  if (!/^[a-z0-9][\w+#.-]*$/i.test(key)) return null
  return key as BundledLanguage
}

/**
 * 高亮一段代码。
 * @param theme Shiki BundledTheme id（调用方负责 auto → 具体主题的解析）
 * 未知语言 / 加载失败时返回 null，调用方回退纯文本。
 */
export async function highlightCode(
  code: string,
  lang: string,
  theme: BundledTheme = FALLBACK_THEME,
): Promise<HighlightResult | null> {
  try {
    const shiki = await loadShiki()
    const highlighter = await getHighlighter()
    const resolved = resolveBundledLang(lang)

    const themeKnown = theme in shiki.bundledThemes
    const activeTheme: BundledTheme = themeKnown ? theme : FALLBACK_THEME
    if (!highlighter.getLoadedThemes().includes(activeTheme)) {
      await highlighter.loadTheme(activeTheme)
    }

    let activeLang: BundledLanguage | 'text' = 'text'
    if (resolved) {
      const known =
        resolved in shiki.bundledLanguages ||
        resolved in shiki.bundledLanguagesAlias
      if (known) {
        if (!highlighter.getLoadedLanguages().includes(resolved)) {
          await highlighter.loadLanguage(resolved)
        }
        activeLang = resolved
      }
    }

    const result = highlighter.codeToTokens(code, {
      lang: activeLang,
      theme: activeTheme,
    })

    return {
      tokens: result.tokens,
      fg: result.fg ?? '#ebdbb2',
      bg: result.bg ?? '#282828',
      theme: activeTheme,
    }
  } catch {
    return null
  }
}
