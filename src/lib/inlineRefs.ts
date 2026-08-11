const INLINE_REF_SOURCE = String.raw`\[([^\]\r\n]+)\]\(reference#(\d+)\)`
const INLINE_REF_RE = new RegExp(INLINE_REF_SOURCE, 'gi')

export type InlineRefSegment =
  | { type: 'text'; content: string }
  | { type: 'reference'; token: string; label: string; index: number }

export function parseInlineRefs(content: string): InlineRefSegment[] {
  const pattern = new RegExp(INLINE_REF_SOURCE, 'gi')
  const segments: InlineRefSegment[] = []
  let cursor = 0
  for (const match of content.matchAll(pattern)) {
    const start = match.index
    if (start > cursor) {
      segments.push({ type: 'text', content: content.slice(cursor, start) })
    }
    segments.push({
      type: 'reference',
      token: match[0],
      label: match[1]!,
      index: Number(match[2]),
    })
    cursor = start + match[0].length
  }
  if (cursor < content.length) {
    segments.push({ type: 'text', content: content.slice(cursor) })
  }
  return segments
}

function safeReferenceLabel(label: string): string {
  const safe = label.trim().toLocaleLowerCase().replace(/[^a-z0-9_-]+/g, '_')
  return safe || 'reference'
}

/** Prompt 中的内联引用使用与工具上下文一致的 Markdown reference link。 */
export function inlineRefToken(index: number, label = 'reference'): string {
  return `[${safeReferenceLabel(label)}](reference#${index})`
}

/** 在触发 @ 查询的位置写入稳定的、发给模型的引用链接。 */
export function insertInlineRef(
  content: string,
  start: number,
  end: number,
  refIndex: number,
  label: string,
): { content: string; caret: number } {
  const token = inlineRefToken(refIndex, label)
  return {
    content: `${content.slice(0, start)}${token}${content.slice(end)}`,
    caret: start + token.length,
  }
}

/** 删除一条引用时同时删掉它的链接，并把后续编号向前收紧。 */
export function removeInlineRef(content: string, removedIndex: number): string {
  return content.replace(
    INLINE_REF_RE,
    (token, label: string, digits: string) => {
      const index = Number(digits)
      if (!Number.isSafeInteger(index)) return token
      if (index === removedIndex) return ''
      return index > removedIndex
        ? inlineRefToken(index - 1, label)
        : inlineRefToken(index, label)
    },
  )
}

/**
 * 发送前按正文中首次出现的位置压紧 refs：
 * - 用户手动删掉链接时，不再发送悬空 ref
 * - 同一 reference link 可在正文出现多次
 * - 非法或不存在的 reference#N 保留为普通文本
 */
export function compactInlineRefs<T>(
  content: string,
  refs: readonly T[],
): { content: string; refs: T[] } {
  const order: number[] = []
  const remap = new Map<number, number>()

  const nextContent = content.replace(
    INLINE_REF_RE,
    (token, label: string, digits: string) => {
      const oldIndex = Number(digits)
      if (!Number.isSafeInteger(oldIndex) || oldIndex < 0 || oldIndex >= refs.length) {
        return token
      }
      let nextIndex = remap.get(oldIndex)
      if (nextIndex == null) {
        nextIndex = order.length
        remap.set(oldIndex, nextIndex)
        order.push(oldIndex)
      }
      return inlineRefToken(nextIndex, label)
    },
  )

  return {
    content: nextContent,
    refs: order.map((index) => refs[index]!),
  }
}
