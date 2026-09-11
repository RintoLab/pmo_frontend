import { renderToStaticMarkup } from 'react-dom/server'
import type { ComponentProps } from 'react'
import { describe, expect, it } from 'vitest'
import { DiffView } from '@/components/docs/DiffView'
import { I18nContext } from '@/i18n/context'
import { translate } from '@/i18n'
import type { BlockChange, BlockKind } from '@/types/docs'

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
    expect(html).toMatch(/<strong[^>]*><mark[^>]*>新增加粗<\/mark><\/strong>/)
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
    expect(markedText(html)).toEqual(['旧', '旧', '新', '新'])
  })

  it('keeps typed code block diffs literal', () => {
    const html = renderDiff('**旧值**', '**新值**', 'code')
    expect(html).not.toContain('<strong')
    expect(html.replace(/<[^>]+>/g, '')).toContain('**新值**')
    expect(markedText(html)).toEqual(['旧', '新'])
  })

  it('preserves document structures and highlights repeated text at its own position', () => {
    const before = '## 标题\n\n保留旧值\n\n- 保留旧值\n\n- 项目旧值\n\n> 引用旧值\n\n| 列 | 值 |\n|---|---|\n| 内容 | 旧值 |'
    const after = before.replace('项目旧值', '项目新值').replace('引用旧值', '引用新值').replace('| 旧值 |', '| 新值 |')
    const html = renderDiff(before, after)
    expect(html.match(/<h2\b/g)).toHaveLength(2)
    expect(html.match(/<ul\b/g)).toHaveLength(2)
    expect(html.match(/<blockquote\b/g)).toHaveLength(2)
    expect(html.match(/<table\b/g)).toHaveLength(2)
    expect(markedText(html)).toEqual(['旧', '旧', '旧', '新', '新', '新'])
    expect(html.match(/保留旧值/g)).toHaveLength(4)
  })

  it('shows heading-level edits even though Markdown delimiters are hidden', () => {
    const html = renderDiff('## 标题', '### 标题')
    expect(html).toMatch(/<h2\b/)
    expect(html).toMatch(/<h3\b[^>]*><mark[^>]*>标题<\/mark><\/h3>/)
  })

  it('compares across a line break without marking the unchanged words', () => {
    const html = renderDiff('第一句话。第二句话。', '第一句话。\n第二句话。')
    expect(markedText(html).join('').trim()).toBe('')
    expect(html.match(/<p\b/g)).toHaveLength(2)
  })
})

function renderChanges(
  changes: BlockChange[],
  latestOnly = false,
  props: Pick<ComponentProps<typeof DiffView>, 'blockLabels' | 'focusBlockId'> = {},
) {
  return renderToStaticMarkup(
    <I18nContext.Provider value={{ locale: 'en-US', setLocale: () => undefined, t: (key) => key }}>
      <DiffView diff={{ from: 1, to: 2, changes }} latestOnly={latestOnly} showUnchangedWhenNoChanges {...props} />
    </I18nContext.Provider>,
  )
}

function versionHtml(html: string, side: 'before' | 'after') {
  return html.match(new RegExp(`<section[^>]*data-diff-version="${side}"[^>]*>([\\s\\S]*?)</section>`))?.[1] ?? ''
}

describe('DiffView full documents', () => {
  const changes: BlockChange[] = [
    { block_id: 'moved', change: 'moved', before: '移动段落', after: '移动段落', from_index: 2, to_index: 0 },
    ...Array.from({ length: 4 }, (_, index): BlockChange => ({
      block_id: `same-${index}`, change: 'unchanged', before: `上下文${index}`, after: `上下文${index}`,
      from_index: index < 2 ? index : index + 1, to_index: index + 1,
    })),
    { block_id: 'removed', change: 'removed', before: '删除段落', after: null, from_index: 5, to_index: null },
    { block_id: 'added', change: 'added', before: null, after: '新增段落', from_index: null, to_index: 5 },
  ]

  it('renders both complete versions in their own order without folding context', () => {
    const html = renderChanges(changes)
    const before = versionHtml(html, 'before')
    const after = versionHtml(html, 'after')
    for (let index = 0; index < 4; index++) {
      expect(before).toContain(`上下文${index}`)
      expect(after).toContain(`上下文${index}`)
    }
    expect(before.indexOf('上下文1')).toBeLessThan(before.indexOf('移动段落'))
    expect(after.indexOf('移动段落')).toBeLessThan(after.indexOf('上下文0'))
    expect(before).toContain('删除段落')
    expect(before).not.toContain('新增段落')
    expect(after).toContain('新增段落')
    expect(after).not.toContain('删除段落')
    expect(html).not.toContain('<button')
  })

  it('removes the old version from layout and expands the mounted latest document', () => {
    const html = renderChanges(changes, true)
    expect(html).toMatch(/<section[^>]*data-diff-version="before"[^>]*hidden=""[^>]*aria-hidden="true"[^>]*inert=""/)
    expect(html).not.toContain('grid-cols-2')
    const after = versionHtml(html, 'after')
    expect(after).not.toContain('删除段落')
    expect(after).toContain('新增段落')
    expect(after).toContain('上下文0')
    expect(after).toContain('bg-transparent text-inherit')
    expect(after).not.toContain('bg-success-soft')
    expect(after).toMatch(/<p aria-hidden="true"[^>]*invisible/)
  })

  it('clears highlight colors without replacing marked text or link/code representations', () => {
    const content = '正文**旧值** [guide](https://example.com)\n\n```md\n**旧值**\n```'
    const modified: BlockChange[] = [{
      block_id: 'modified', change: 'modified', before: content, after: content.replaceAll('旧', '新'),
      from_index: 0, to_index: 0,
    }]
    const diff = versionHtml(renderChanges(modified), 'after')
    const latest = versionHtml(renderChanges(modified, true), 'after')
    expect(markedText(latest)).toEqual(markedText(diff))
    expect(latest).toContain('bg-transparent text-inherit')
    expect(latest).not.toContain('bg-success-soft')
    expect(latest).toMatch(/data-diff-block-label="true" hidden=""/)
    const documentContent = (html: string) => html
      .replace(/<div data-diff-block-label[^>]*>[\s\S]*?<\/div>/g, '')
      .replace(/ class="[^"]*"/g, '')
    expect(documentContent(latest)).toBe(documentContent(diff))
  })

  it('labels document regions accessibly without visible headers or legends', () => {
    const html = renderChanges(changes)
    expect(html).toContain('aria-label="doc.diff.before"')
    expect(html).toContain('aria-label="doc.diff.after"')
    const text = html.replace(/<[^>]+>/g, '')
    expect(text).not.toContain('doc.diff.before')
    expect(text).not.toContain('doc.diff.after')
    expect(text).not.toContain('doc.diff.removedHighlight')
    expect(text).not.toContain('doc.diff.addedHighlight')
  })

  it('uses the same text highlights for a new block and content added within a block', () => {
    const addition = '## 新增标题\n\n- 新增列表项\n\n> 新增引用\n\n```md\n新增代码\n```'
    const inserted = versionHtml(renderChanges([{
      block_id: 'inserted', change: 'added', before: null, after: addition,
      from_index: null, to_index: 1,
    }]), 'after')
    const modified = versionHtml(renderDiff('保留正文', `保留正文\n\n${addition}`), 'after')
    expect(markedText(inserted)).toEqual(markedText(modified))
    expect(markedText(inserted)).toContain('新增标题')
    expect(markedText(inserted)).toContain('新增列表项')
    expect(markedText(inserted)).toContain('新增引用')
    expect(inserted).toContain('<h2')
    expect(inserted).toContain('<ul')
    expect(inserted).toContain('<blockquote')
    expect(inserted).toContain('<pre')
  })

  it('highlights removed blocks with the same ranges as a deletion within a block', () => {
    const removal = '## 删除标题\n\n删除正文'
    const removed = versionHtml(renderChanges([{
      block_id: 'removed', change: 'removed', before: removal, after: null,
      from_index: 1, to_index: null,
    }]), 'before')
    const modified = versionHtml(renderDiff(`保留正文\n\n${removal}`, '保留正文'), 'before')
    expect(markedText(removed)).toEqual(markedText(modified))
    expect(markedText(removed)).toEqual(['删除标题', '删除正文'])
  })

  it('renders an empty version when all content was inserted or removed', () => {
    expect(versionHtml(renderChanges([changes.at(-1)!]), 'before')).toContain('doc.diff.emptyDocument')
    expect(versionHtml(renderChanges([changes.at(-2)!]), 'after')).toContain('doc.diff.emptyDocument')
  })

  it('keeps identical full documents readable when requested', () => {
    const html = renderChanges(changes.filter((change) => change.change === 'unchanged'))
    expect(versionHtml(html, 'before')).toContain('上下文3')
    expect(versionHtml(html, 'after')).toContain('上下文3')
    expect(html).not.toContain('<mark')
  })

  it('identifies the same block in both versions with the matching candidate label', () => {
    const html = renderChanges(changes, false, {
      blockLabels: new Map([['moved', 'C03 · 段落 3'], ['added', 'C04 · 新增于段落 5 之后']]),
      focusBlockId: 'moved',
    })
    for (const side of ['before', 'after'] as const) {
      const version = versionHtml(html, side)
      expect(version).toContain('C03 · 段落 3')
      expect(version).toContain('title="moved"')
      expect(version).toMatch(/data-diff-block-id="moved"[^>]*data-diff-active="true"/)
    }
    expect(html.match(/data-diff-active="true"/g)).toHaveLength(2)
    expect(versionHtml(html, 'before')).not.toContain('C04')
    expect(versionHtml(html, 'after')).toContain('C04 · 新增于段落 5 之后')
  })

  it('uses the original block number on both sides when an earlier insertion shifts its position', () => {
    const html = renderToStaticMarkup(
      <I18nContext.Provider value={{
        locale: 'en-US', setLocale: () => undefined,
        t: (key, params) => translate('en-US', key, params),
      }}>
        <DiffView diff={{ from: 1, to: 2, changes: [{
          block_id: 'shifted', change: 'modified', before: 'Before', after: 'After',
          from_index: 2, to_index: 4,
        }] }} />
      </I18nContext.Provider>,
    )
    expect(html.match(/>Block 3</g)).toHaveLength(2)
    expect(html).not.toContain('Block 5')
  })

  it('keeps a focused proposal identifiable even if its block has no text change', () => {
    const html = renderChanges(changes.filter((change) => change.change === 'unchanged'), false, {
      blockLabels: new Map([['same-0', 'C01 · 段落 1']]),
      focusBlockId: 'same-0',
    })
    expect(html.match(/C01 · 段落 1/g)).toHaveLength(2)
    expect(html.match(/data-diff-block-label="true"/g)).toHaveLength(2)
    expect(html.match(/data-diff-active="true"/g)).toHaveLength(2)
  })
})
