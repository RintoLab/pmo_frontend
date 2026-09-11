/**
 * 文档阅读字体选项（静态列表，系统字体栈方案）。
 *
 * 每个选项是一条 CSS font-family 回退链：浏览器按序命中本机已装字体，
 * 链尾永远是通用族（serif / sans-serif），任何设备都不会无法显示。
 * 跨设备渲染可能不一致（宋体在 macOS 命中 Songti SC、Windows 命中 SimSun）——
 * 这是系统字体栈方案的固有取舍；将来要一致性时给选项补 src（网络字体）即可，
 * 选择器与持久化逻辑不用动。
 */

export type DocFontId =
  | 'theme'
  | 'sans'
  | 'serif'
  | 'source-han-serif'
  | 'kai'
  | 'round'
  | 'yueguangwu'
  | 'wanfengsong'

export interface DocFontOption {
  id: DocFontId
  /** font-family 回退链；null 表示跟随主题（不注入覆盖变量） */
  stack: string | null
  /** 预留：网络字体的 @font-face 来源（方案②），静态列表阶段不用 */
  src?: string
}

export const DOC_FONT_OPTIONS: DocFontOption[] = [
  { id: 'theme', stack: null },
  {
    id: 'sans',
    stack:
      '-apple-system, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif',
  },
  {
    id: 'serif',
    stack:
      '"Iowan Old Style", "Palatino Linotype", Palatino, "Songti SC", "Noto Serif SC", "SimSun", serif',
  },
  {
    id: 'source-han-serif',
    stack:
      '"Source Han Serif SC", "Source Han Serif SC VF", "思源宋体", "思源宋体 VF", "Noto Serif SC", "Songti SC", "SimSun", serif',
  },
  {
    id: 'kai',
    stack: '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", "DFKai-SB", serif',
  },
  {
    id: 'round',
    stack:
      '"Yuanti SC", "YouYuan", "Hiragino Maru Gothic ProN", "Arial Rounded MT Bold", sans-serif',
  },
  // 汉仪商业字体（用户自装，家族名注册为拉丁名）；未装时按链回退
  {
    id: 'yueguangwu',
    stack: '"HYYueGuangWu", "Kaiti SC", serif',
  },
  {
    id: 'wanfengsong',
    stack: '"HYWanFengSong", "Songti SC", serif',
  },
]

/** 通用族与系统别名：必然"命中"，不参与本机探测 */
const GENERIC_FAMILIES = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
  '-apple-system',
  'blinkmacsystemfont',
])

export function getFontOption(id: DocFontId): DocFontOption {
  return DOC_FONT_OPTIONS.find((o) => o.id === id) ?? DOC_FONT_OPTIONS[0]
}

/** 把 font-family 链拆成候选字体名（去引号）。纯函数，供探测与测试复用 */
export function parseFontCandidates(stack: string): string[] {
  return stack
    .split(',')
    .map((s) => s.trim().replace(/^["']|["']$/g, ''))
    .filter((s) => s.length > 0)
}

function isGeneric(name: string): boolean {
  return GENERIC_FAMILIES.has(name.toLowerCase())
}

/**
 * 探测回退链在本机的实际命中字体。
 * 返回具体字体名；一路落到通用族（或无 DOM 环境）时返回 null，表示"系统默认"。
 */
export function firstAvailableFont(stack: string): string | null {
  if (typeof document === 'undefined' || !document.fonts?.check) return null
  for (const name of parseFontCandidates(stack)) {
    if (isGeneric(name)) return null
    try {
      if (document.fonts.check(`12px "${name}"`)) return name
    } catch {
      return null
    }
  }
  return null
}
