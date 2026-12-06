import { BARE_WORKSET_URI_SOURCE } from '@/lib/worksetLinks'

/**
 * 行内 Markdown 渲染：加粗、斜体、删除线、行内代码、链接。
 * 不支持嵌套，刻意保持小子集——block 内容由 AI 产出，复杂排版走块级。
 */
const INLINE_MARKDOWN_RE = /\*\*[^*]+\*\*|\*[^*\n]+\*|__[^_]+__|~~[^~]+~~|`[^`]+`|!\[[^\]\n]+\]\(rinto:\/\/[^)\s]+\)|\[[^\]\n]+\]\([^)\s]+\)|<rinto:\/\/[^>\s]+>/
const INLINE_RE = new RegExp(`(${INLINE_MARKDOWN_RE.source}|${BARE_WORKSET_URI_SOURCE})`, 'gi')

// Knowledge records historically made pasted web addresses clickable. Tokenize them
// alongside Markdown so code spans and explicit links still take precedence.
const BARE_HTTP_RE = /https?:\/\/[^\s<>"\]`]+/i
const INLINE_WITH_HTTP_RE = new RegExp(`(${INLINE_MARKDOWN_RE.source}|${BARE_WORKSET_URI_SOURCE}|${BARE_HTTP_RE.source})`, 'gi')

function isAsciiPunctuation(char: string): boolean {
  const code = char.charCodeAt(0)
  return (
    (code >= 0x21 && code <= 0x2f) ||
    (code >= 0x3a && code <= 0x40) ||
    (code >= 0x5b && code <= 0x60) ||
    (code >= 0x7b && code <= 0x7e)
  )
}

function maskMarkdownEscapes(text: string): {
  text: string
  restore: (value: string) => string
  sourceOffsets: number[]
  escapes: Map<number, { text: string; length: number }>
} {
  let marker = '\ue000'
  while (text.includes(marker)) marker += '\ue000'

  const escapedChars: string[] = []
  const sourceOffsets: number[] = []
  const escapes = new Map<number, { text: string; length: number }>()
  let masked = ''

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (char === '`') {
      const closingIndex = text.indexOf('`', i + 1)
      if (closingIndex > i + 1) {
        for (let j = i; j <= closingIndex; j += 1) sourceOffsets.push(j)
        masked += text.slice(i, closingIndex + 1)
        i = closingIndex
        continue
      }
    }
    if (char === '\\' && isAsciiPunctuation(text[i + 1] ?? '')) {
      const escapedChar = text[i + 1]
      const placeholder = `${marker}${escapedChars.length}${marker}`
      escapes.set(masked.length, { text: escapedChar, length: placeholder.length })
      for (let j = 0; j < placeholder.length; j += 1) sourceOffsets.push(i)
      masked += placeholder
      escapedChars.push(escapedChar)
      i += 1
      continue
    }
    sourceOffsets.push(i)
    masked += char
  }
  sourceOffsets.push(text.length)

  const placeholderRe = new RegExp(`${marker}(\\d+)${marker}`, 'g')
  return {
    text: masked,
    sourceOffsets,
    escapes,
    restore: (value) =>
      value.replace(placeholderRe, (_, index: string) => escapedChars[Number(index)]),
  }
}

export function tokenizeInlineMarkdown(text: string, linkifyBareHttp = false) {
  const { text: maskedText, restore, sourceOffsets, escapes } = maskMarkdownEscapes(text)
  const parts = maskedText.split(linkifyBareHttp ? INLINE_WITH_HTTP_RE : INLINE_RE)
  return { parts, maskedText, restore, sourceOffsets, escapes }
}

/** Text as displayed without links, previews, or styling. */
export function inlineMarkdownText(text: string) {
  const { parts, restore } = tokenizeInlineMarkdown(text)
  return parts.map((part, index) => {
    if (index % 2 === 0) return restore(part)
    if (part.startsWith('**') || part.startsWith('__') || part.startsWith('~~')) return restore(part.slice(2, -2))
    if (part.startsWith('*') || part.startsWith('`')) return restore(part.slice(1, -1))
    const label = part.match(/^!?\[([^\]]+)\]\([^)\s]+\)$/)?.[1]
    return restore(label ?? part)
  }).join('')
}
