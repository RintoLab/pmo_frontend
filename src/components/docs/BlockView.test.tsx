import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BlockView, type RenderableBlock } from '@/components/docs/BlockView'
import { DocReaderSettingsContext } from '@/hooks/DocReaderSettingsContext'
import { I18nContext } from '@/i18n/context'
import { translate } from '@/i18n'
import { DOC_READER_DEFAULTS } from '@/lib/docReaderSettings'
import { ThemeContext } from '@/theme/context'
import { THEMES } from '@/theme/themes'

function renderBlock(block: RenderableBlock, comparison = false) {
  return renderToStaticMarkup(
    <I18nContext.Provider value={{ locale: 'en-US', setLocale: () => undefined, t: (key) => translate('en-US', key) }}>
      <ThemeContext.Provider value={{ mode: 'light', resolved: THEMES[0], themes: THEMES, setMode: () => undefined }}>
        <DocReaderSettingsContext.Provider value={{ settings: DOC_READER_DEFAULTS, updateSettings: () => undefined }}>
          <BlockView block={block} renderLinks={comparison ? 'source' : true} />
        </DocReaderSettingsContext.Provider>
      </ThemeContext.Provider>
    </I18nContext.Provider>,
  )
}

describe('BlockView HTML previews', () => {
  it.each([
    ['```html', '```'],
    ['~~~HTML', '~~~'],
    ['````htm', '````'],
    ['```html title="card.html"', '```'],
  ])('previews %s fences by default and offers source access', (opening, closing) => {
    const html = renderBlock({ content: `${opening}\n<h1>Preview card</h1>\n${closing}` })

    expect(html).toContain('<iframe')
    expect(html).toContain('title="HTML preview"')
    expect(html).toMatch(/aria-selected="true"[^>]*>.*?Preview<\/button>/s)
    expect(html).toMatch(/aria-selected="false"[^>]*>.*?Source<\/button>/s)
    expect(html).toContain('&lt;h1&gt;Preview card&lt;/h1&gt;')
    expect(html).not.toContain(closing)
  })

  it('also supports legacy typed code blocks', () => {
    expect(renderBlock({ kind: 'code', content: '```html\n<button>Save</button>\n```' })).toContain('<iframe')
  })

  it('keeps a full document and attempted iframe escape inside sandboxed srcdoc', () => {
    const content = '```html\n<!doctype html><html lang="zh"><head><style>body { color: red; }</style></head><body></iframe><script>parent.alert(1)</script><h1>效果</h1></body></html>\n```'
    const html = renderBlock({ content })

    expect(html.match(/<iframe\b/g)).toHaveLength(1)
    expect(html).toContain('sandbox=""')
    expect(html).not.toContain('allow-scripts')
    expect(html).not.toContain('allow-same-origin')
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<style>')
    expect(html).toContain('&lt;html lang=&quot;zh&quot;&gt;')
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('parent.alert'))
  })

  it('keeps HTML source, fences, and changes visible in comparisons', () => {
    const html = renderBlock({ content: '```html\n<h1>Review this change</h1>\n```' }, true)

    expect(html).not.toContain('<iframe')
    expect(html).toContain('```html')
    expect(html).toContain('&lt;h1&gt;Review this change&lt;/h1&gt;')
  })

  it.each(['', 'text', 'xml', 'javascript'])('keeps %s blocks as ordinary code', (lang) => {
    const html = renderBlock({ content: `\`\`\`${lang}\n<h1>Literal HTML</h1>\n\`\`\`` })

    expect(html).not.toContain('<iframe')
    expect(html).toContain('<code>&lt;h1&gt;Literal HTML&lt;/h1&gt;</code>')
  })
})
