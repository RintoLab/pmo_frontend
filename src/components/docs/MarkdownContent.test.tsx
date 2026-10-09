import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MarkdownContent, MarkdownSummary } from './MarkdownContent'
import { TaskMarkdown } from '@/components/board/TaskMarkdown'
import { DocReaderSettingsContext } from '@/hooks/DocReaderSettingsContext'
import { DOC_READER_DEFAULTS } from '@/lib/docReaderSettings'
import { ThemeContext } from '@/theme/context'
import { THEMES } from '@/theme/themes'

describe('description Markdown', () => {
  it('renders requirement headings, tables, quotes and formatted lists', () => {
    const html = renderToStaticMarkup(<MarkdownContent text={'## Goal\n\n- **Required**\n\n> Context\n\n| Field | Value |\n| --- | --- |\n| Name | `test` |'} />)
    expect(html).toMatch(/<h2[^>]*>Goal<\/h2>/)
    expect(html).toContain('<ul')
    expect(html).toMatch(/<strong[^>]*>Required<\/strong>/)
    expect(html).toContain('<blockquote')
    expect(html).toContain('<table')
    expect(html).not.toContain('## Goal')
  })

  it('renders task code literally and preserves escaped Markdown punctuation', () => {
    const html = renderToStaticMarkup(
      <ThemeContext.Provider value={{ mode: 'light', resolved: THEMES[0], themes: THEMES, setMode: () => undefined }}>
        <DocReaderSettingsContext.Provider value={{ settings: DOC_READER_DEFAULTS, updateSettings: () => undefined }}>
          <TaskMarkdown text={'\\*literal\\*\n\n~~~text\n<script>alert(1)</script>\n~~~'} />
        </DocReaderSettingsContext.Provider>
      </ThemeContext.Provider>,
    )
    expect(html).toContain('*literal*')
    expect(html).not.toContain('<em>literal</em>')
    expect(html).toContain('<code>&lt;script&gt;alert(1)&lt;/script&gt;</code>')
    expect(html).not.toContain('~~~')
  })

  it('formats list excerpts without nested links or leaking Markdown markers', () => {
    const html = renderToStaticMarkup(<button><MarkdownSummary text={'# **Goal** [guide](https://example.com) [document](rinto://document/doc-1)\n\nDetails'} /></button>)
    expect(html).toMatch(/<strong[^>]*>Goal<\/strong>/)
    expect(html).toContain('guide')
    expect(html).toContain('document')
    expect(html).not.toContain('<a')
    expect(html).not.toContain('https://')
    expect(html).not.toContain('rinto://')
    expect(html).not.toContain('Details')
  })
})
