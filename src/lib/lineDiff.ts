/**
 * 行级 / 词级 diff。用于 modified block 内部的高亮（design/03 §5）。
 * block 内容都很短，O(n·m) 的 LCS 动态规划足够。
 */

export type DiffLineType = 'same' | 'add' | 'del'

export interface DiffLine {
  type: DiffLineType
  text: string
}

/** 两段文本的行级 diff（LCS）。输出行序列，same/add/del 按文档顺序排列。 */
export function diffLines(before: string, after: string): DiffLine[] {
  // 空字符串视为 0 行，而不是一个空行
  const a = before === '' ? [] : before.split('\n')
  const b = after === '' ? [] : after.split('\n')
  const m = a.length
  const n = b.length

  // dp[i][j] = a[i..] 与 b[j..] 的 LCS 长度
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }

  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ type: 'same', text: a[i] })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: 'del', text: a[i] })
      i++
    } else {
      out.push({ type: 'add', text: b[j] })
      j++
    }
  }
  while (i < m) out.push({ type: 'del', text: a[i++] })
  while (j < n) out.push({ type: 'add', text: b[j++] })
  return out
}

export interface WordSegment {
  text: string
  changed: boolean
}

/** 把一行切成词元：CJK 逐字、拉丁成词、其余（空白/标点）各自成段 */
function tokenize(line: string): string[] {
  return line.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]|\w+|\s+|[^\w\s\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]+/gu) ?? []
}

/**
 * 两段文本的词级 diff，支持跨行比较。返回两侧各自的片段序列。
 * 先剥离公共首尾；大范围重写超过预算时标记整个中段，避免全文比较占满内存。
 */
export function diffWords(
  before: string,
  after: string,
): { before: WordSegment[]; after: WordSegment[] } {
  const beforeTokens = tokenize(before)
  const afterTokens = tokenize(after)
  let start = 0
  while (start < beforeTokens.length && start < afterTokens.length && beforeTokens[start] === afterTokens[start]) start++
  let beforeEnd = beforeTokens.length
  let afterEnd = afterTokens.length
  while (beforeEnd > start && afterEnd > start && beforeTokens[beforeEnd - 1] === afterTokens[afterEnd - 1]) {
    beforeEnd--
    afterEnd--
  }
  const a = beforeTokens.slice(start, beforeEnd)
  const b = afterTokens.slice(start, afterEnd)
  const m = a.length
  const n = b.length

  const beforeSegs: WordSegment[] = []
  const afterSegs: WordSegment[] = []
  const push = (list: WordSegment[], text: string, changed: boolean) => {
    if (!text) return
    const last = list[list.length - 1]
    if (last && last.changed === changed) last.text += text
    else list.push({ text, changed })
  }

  const prefix = beforeTokens.slice(0, start).join('')
  const suffix = beforeTokens.slice(beforeEnd).join('')
  push(beforeSegs, prefix, false)
  push(afterSegs, prefix, false)
  if ((m + 1) * (n + 1) > 1_000_000) {
    push(beforeSegs, a.join(''), true)
    push(afterSegs, b.join(''), true)
    push(beforeSegs, suffix, false)
    push(afterSegs, suffix, false)
    return { before: beforeSegs, after: afterSegs }
  }

  const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1))
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }

  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      push(beforeSegs, a[i], false)
      push(afterSegs, b[j], false)
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      push(beforeSegs, a[i], true)
      i++
    } else {
      push(afterSegs, b[j], true)
      j++
    }
  }
  while (i < m) push(beforeSegs, a[i++], true)
  while (j < n) push(afterSegs, b[j++], true)

  push(beforeSegs, suffix, false)
  push(afterSegs, suffix, false)

  return { before: beforeSegs, after: afterSegs }
}

export interface PairedDiffLine {
  type: DiffLineType
  text: string
  /** 与相邻删/增行配对成功时的词级片段；未配对为 null */
  words: WordSegment[] | null
}

/**
 * 在 diffLines 结果上，把「连续 del 紧跟连续 add」的块按顺序两两配对，
 * 为配对成功的行计算词级高亮。
 */
export function pairDiffLines(lines: DiffLine[]): PairedDiffLine[] {
  const out: PairedDiffLine[] = lines.map((l) => ({ ...l, words: null }))
  let i = 0
  while (i < out.length) {
    if (out[i].type !== 'del') {
      i++
      continue
    }
    let delEnd = i
    while (delEnd < out.length && out[delEnd].type === 'del') delEnd++
    let addEnd = delEnd
    while (addEnd < out.length && out[addEnd].type === 'add') addEnd++
    const delCount = delEnd - i
    const addCount = addEnd - delEnd
    const pairs = Math.min(delCount, addCount)
    for (let k = 0; k < pairs; k++) {
      const { before, after } = diffWords(out[i + k].text, out[delEnd + k].text)
      out[i + k].words = before
      out[delEnd + k].words = after
    }
    i = addEnd
  }
  return out
}
