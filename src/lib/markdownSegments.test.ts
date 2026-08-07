import { describe, expect, it } from 'vitest'
import { parseMarkdownSegments } from './markdownSegments'

describe('parseMarkdownSegments', () => {
  it('空文本 → 空', () => {
    expect(parseMarkdownSegments('')).toEqual([])
    expect(parseMarkdownSegments('   \n  ')).toEqual([])
  })

  it('拆 heading + paragraph + list + table + code', () => {
    const md = `## 结论

正文**加粗**一段。

- 甲
- 乙

| 输入 | 作用 |
|---|---|
| a | b |

\`\`\`elixir
IO.puts("hi")
\`\`\`
`
    const segs = parseMarkdownSegments(md)
    expect(segs.map((s) => s.kind)).toEqual([
      'heading',
      'paragraph',
      'list',
      'table',
      'code',
    ])
    expect(segs[0]).toMatchObject({ content: '结论', heading_level: 2 })
    expect(segs[1].content).toContain('正文**加粗**一段。')
    expect(segs[2].content).toContain('- 甲')
    expect(segs[4].content).toContain('```elixir')
  })

  it('保留 heading 层级', () => {
    const segs = parseMarkdownSegments('# A\n\n### B\n\n文')
    expect(segs[0].heading_level).toBe(1)
    expect(segs[1].heading_level).toBe(3)
  })

  it('引用块', () => {
    const segs = parseMarkdownSegments('> 一\n> 二\n\n后')
    expect(segs.map((s) => s.kind)).toEqual(['quote', 'paragraph'])
  })
})
