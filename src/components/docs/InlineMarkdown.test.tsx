import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { InlineMarkdown } from '@/components/docs/InlineMarkdown'
import { I18nContext } from '@/i18n/context'

describe('InlineMarkdown', () => {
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
