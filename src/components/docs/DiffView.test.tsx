import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DiffView } from '@/components/docs/DiffView'
import { I18nContext } from '@/i18n/context'
import type { BlockKind } from '@/types/docs'

function renderDiff(before: string, after: string, kind?: BlockKind) {
  return renderToStaticMarkup(
    <I18nContext.Provider
      value={{ locale: 'en-US', setLocale: () => undefined, t: (key) => key }}
    >
      <DiffView
        diff={{
          from: 1,
          to: 2,
          changes: [{
            block_id: 'block-1', change: 'modified', before, after,
            from_index: 0, to_index: 0, kind,
          }],
        }}
        showChangeBadges={false}
        showChangeShells={false}
      />
    </I18nContext.Provider>,
  )
}

function markedText(html: string) {
  return [...html.matchAll(/<mark\b[^>]*>(.*?)<\/mark>/gs)].map((match) => match[1])
}

describe('DiffView inline Markdown', () => {
  it('keeps bold text when a nearby word changes, as in the test document', () => {
    const html = renderDiff(
      '这是一段 **加粗内容**，当前版本：旧值。',
      '这是一段 **加粗内容**，当前版本：新值。',
    )
    expect(html.match(/<strong[^>]*>加粗内容<\/strong>/g)).toHaveLength(2)
    expect(markedText(html)).toEqual(['旧', '新'])
    expect(html).not.toContain('**')
  })

  it.each([
    ['**', 'strong'], ['__', 'strong'], ['*', 'em'], ['~~', 's'], ['`', 'code'],
  ])('highlights changed text inside %s without breaking the format', (delimiter, tag) => {
    const html = renderDiff(`${delimiter}旧值${delimiter}`, `${delimiter}新值${delimiter}`)
    expect(html).toMatch(new RegExp(`<${tag}[^>]*><mark[^>]*>旧</mark>值</${tag}>`))
    expect(html).toMatch(new RegExp(`<${tag}[^>]*><mark[^>]*>新</mark>值</${tag}>`))
    expect(markedText(html)).toEqual(['旧', '新'])
  })

  it('marks the formatted contents when only bold delimiters are added', () => {
    const html = renderDiff('加粗内容', '**加粗内容**')
    expect(html).toMatch(/<strong[^>]*><mark[^>]*>加粗内容<\/mark><\/strong>/)
    expect(html).not.toContain('**')
  })

  it('keeps offsets correct after escaped Markdown and supplementary Unicode characters', () => {
    const html = renderDiff(
      '😀 \\*\\*literal\\*\\* **旧值**',
      '😀 \\*\\*literal\\*\\* **新值**',
    )
    expect(html).toContain('😀 **literal**')
    expect(html).not.toMatch(/<strong[^>]*>literal/)
    expect(markedText(html)).toEqual(['旧', '新'])
  })

  it('highlights an escaped character atomically inside bold text', () => {
    const html = renderDiff('**值\\!**', '**值\\?**')
    expect(html).toMatch(/<strong[^>]*>值<mark[^>]*>!<\/mark><\/strong>/)
    expect(html).toMatch(/<strong[^>]*>值<mark[^>]*>\?<\/mark><\/strong>/)
  })

  it('keeps link destination changes visible and noninteractive', () => {
    const html = renderDiff(
      '[guide](https://old.example) [文档](rinto://document/old)',
      '[guide](https://new.example) [文档](rinto://document/new)',
    )
    expect(html.replace(/<[^>]+>/g, '')).toContain('[guide](https://old.example)')
    expect(html.replace(/<[^>]+>/g, '')).toContain('[文档](rinto://document/new)')
    expect(markedText(html)).toEqual(['old', 'old', 'new', 'new'])
    expect(html).not.toContain('<a ')
  })

  it('renders formatting on unpaired added lines too', () => {
    const html = renderDiff('保留', '保留\n**新增加粗**')
    expect(html).toMatch(/<strong[^>]*>新增加粗<\/strong>/)
    expect(html).not.toContain('**')
  })

  it.each(['```', '~~~~'])('keeps examples in %s fences literal in untyped API blocks', (fence) => {
    const html = renderDiff(
      `${fence}markdown\n**旧值**\n${fence}\n\n**正文旧值**`,
      `${fence}markdown\n**新值**\n${fence}\n\n**正文新值**`,
    )
    expect(html.replace(/<[^>]+>/g, '')).toContain('**旧值**')
    expect(html.replace(/<[^>]+>/g, '')).toContain('**新值**')
    expect(html.match(/<strong/g)).toHaveLength(2)
    expect(markedText(html)).toEqual(['旧', '新', '旧', '新'])
  })

  it.each(['code', 'table'] as const)('keeps typed %s block diffs literal', (kind) => {
    const html = renderDiff('**旧值**', '**新值**', kind)
    expect(html).not.toContain('<strong')
    expect(html.replace(/<[^>]+>/g, '')).toContain('**新值**')
    expect(markedText(html)).toEqual(['旧', '新'])
  })
})
