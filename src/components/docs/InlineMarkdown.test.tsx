import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { InlineMarkdown } from '@/components/docs/InlineMarkdown'
import { I18nContext } from '@/i18n/context'

describe('InlineMarkdown', () => {
  it('can render button labels without links while preserving inline formatting', () => {
    const html = renderToStaticMarkup(
      <InlineMarkdown
        text="**Choose** `A`: [guide](https://example.com) or [document](rinto://document/doc-1)"
        renderLinks={false}
      />,
    )
    expect(html).toContain('<strong')
    expect(html).toContain('<code')
    expect(html).toContain('guide')
    expect(html).toContain('document')
    expect(html).not.toContain('<a ')
    expect(html).not.toContain('<button')
  })

  it('keeps external links interactive by default', () => {
    const html = renderToStaticMarkup(<InlineMarkdown text="[guide](https://example.com)" />)
    expect(html).toContain('href="https://example.com"')
    expect(html).toContain('target="_blank"')
  })

  it('renders Markdown backslash escapes as literal punctuation', () => {
    const html = renderToStaticMarkup(
      <InlineMarkdown text={'1\\. \\_name\\_ \\*literal\\*'} />,
    )

    expect(html).toBe('1. _name_ *literal*')
  })

  it('keeps escaped punctuation literal inside formatting and code spans unchanged', () => {
    const html = renderToStaticMarkup(
      <InlineMarkdown text={'**required\\*** and `raw\\*value`'} />,
    )

    expect(html).toContain('<strong class="font-semibold text-heading">required*</strong>')
    expect(html).toContain('<code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.88em]">raw\\*value</code>')
  })

  it('treats a Rinto attachment image as one token without leaking the Markdown marker', () => {
    const html = renderToStaticMarkup(
      <I18nContext.Provider
        value={{ locale: 'en-US', setLocale: () => undefined, t: (key) => key }}
      >
        <InlineMarkdown text="Before ![Roadmap](rinto://attachment/attachment-1) after" />
      </I18nContext.Provider>,
    )

    expect(html).toContain('Before Roadmap after')
    expect(html).not.toContain('Before !')
  })
})
