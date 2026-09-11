/**
 * 把一个 block 的 markdown 片段拆成可渲染的段。
 * 切块粒度由写入侧决定；前端只在块内做展示拆解，不改变 block_id 边界。
 */
import type { BlockKind } from '@/types/docs'

export type MarkdownSegment = {
  kind: BlockKind
  content: string
  heading_level: number | null
  /** UTF-16 offsets in the newline-normalized Markdown, for document diff marks. */
  sourceStart: number
  contentStart: number
  sourceEnd: number
}

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*$/
const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/
const UL_RE = /^\s*[-*+]\s+/
const OL_RE = /^\s*\d+[.)]\s+/
const QUOTE_RE = /^\s*>/
const TABLE_ROW_RE = /^\s*\|.*\|\s*$/
const TABLE_SEP_RE = /^\s*\|?[\s:|-]+\|\s*$/

function isListLine(line: string): boolean {
  return UL_RE.test(line) || OL_RE.test(line)
}

function isTableRow(line: string): boolean {
  return TABLE_ROW_RE.test(line) || (/^\s*[^|].*\|/.test(line) && line.includes('|'))
}

/**
 * 粗粒度块级拆分：heading / fence / table / list / quote / paragraph。
 * 不做嵌套列表、不解析 HTML；够用即可。
 */
export function parseMarkdownSegments(source: string): MarkdownSegment[] {
  const text = source.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  if (!text.trim()) return []

  const lines = text.split('\n')
  let offset = 0
  const offsets = lines.map((line) => {
    const start = offset
    offset += line.length + 1
    return start
  })
  const segments: MarkdownSegment[] = []
  let i = 0

  const sourceRange = (start: number, end: number) => ({
    sourceStart: offsets[start],
    contentStart: offsets[start],
    sourceEnd: offsets[end - 1] + lines[end - 1].length,
  })

  const pushParagraph = (buf: string[], start: number) => {
    const content = buf.join('\n').trimEnd()
    if (content.trim().length === 0) return
    segments.push({ kind: 'paragraph', content, heading_level: null, ...sourceRange(start, i) })
  }

  while (i < lines.length) {
    const start = i
    const line = lines[i]

    // 空行：跳过（段落边界）
    if (line.trim() === '') {
      i += 1
      continue
    }

    // fenced code
    const fenceOpen = line.match(FENCE_OPEN_RE)
    if (fenceOpen && (fenceOpen[1][0] !== '`' || !fenceOpen[2].includes('`'))) {
      const closingFence = new RegExp(`^ {0,3}${fenceOpen[1][0]}{${fenceOpen[1].length},}\\s*$`)
      i += 1
      while (i < lines.length && !closingFence.test(lines[i])) {
        i += 1
      }
      if (i < lines.length) i += 1
      segments.push({
        kind: 'code', content: lines.slice(start, i).join('\n'), heading_level: null,
        ...sourceRange(start, i),
      })
      continue
    }

    // heading
    const heading = line.match(HEADING_RE)
    if (heading) {
      segments.push({
        kind: 'heading',
        content: heading[2],
        heading_level: heading[1].length,
        ...sourceRange(start, start + 1),
        contentStart: offsets[start] + line.indexOf(heading[2], heading[1].length),
      })
      i += 1
      continue
    }

    // table: header + separator + body
    if (
      isTableRow(line) &&
      i + 1 < lines.length &&
      TABLE_SEP_RE.test(lines[i + 1])
    ) {
      const rows: string[] = [line, lines[i + 1]]
      i += 2
      while (i < lines.length && isTableRow(lines[i])) {
        rows.push(lines[i])
        i += 1
      }
      segments.push({ kind: 'table', content: rows.join('\n'), heading_level: null, ...sourceRange(start, i) })
      continue
    }

    // list
    if (isListLine(line)) {
      const items: string[] = [line]
      i += 1
      while (i < lines.length) {
        const next = lines[i]
        if (next.trim() === '') {
          // 允许列表项之间空一行；若再下一行仍是列表则继续
          if (i + 1 < lines.length && isListLine(lines[i + 1])) {
            items.push(next)
            i += 1
            continue
          }
          break
        }
        if (isListLine(next) || /^\s{2,}\S/.test(next)) {
          items.push(next)
          i += 1
          continue
        }
        break
      }
      segments.push({ kind: 'list', content: items.join('\n'), heading_level: null, ...sourceRange(start, i) })
      continue
    }

    // quote
    if (QUOTE_RE.test(line)) {
      const q: string[] = [line]
      i += 1
      while (i < lines.length && (QUOTE_RE.test(lines[i]) || lines[i].trim() === '')) {
        if (lines[i].trim() === '') {
          if (i + 1 < lines.length && QUOTE_RE.test(lines[i + 1])) {
            q.push(lines[i])
            i += 1
            continue
          }
          break
        }
        q.push(lines[i])
        i += 1
      }
      segments.push({ kind: 'quote', content: q.join('\n'), heading_level: null, ...sourceRange(start, i) })
      continue
    }

    // paragraph：吃到空行或下一块结构
    const para: string[] = [line]
    i += 1
    while (i < lines.length) {
      const next = lines[i]
      if (next.trim() === '') break
      if (FENCE_OPEN_RE.test(next)) break
      if (HEADING_RE.test(next)) break
      if (QUOTE_RE.test(next)) break
      if (isListLine(next)) break
      if (
        isTableRow(next) &&
        i + 1 < lines.length &&
        TABLE_SEP_RE.test(lines[i + 1])
      ) {
        break
      }
      para.push(next)
      i += 1
    }
    pushParagraph(para, start)
  }

  return segments
}
