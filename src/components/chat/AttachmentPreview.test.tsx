import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AttachmentPreview } from '@/components/chat/AttachmentPreview'
import { I18nContext } from '@/i18n/context'

describe('AttachmentPreview', () => {
  it('renders an enabled inline preview trigger before the image is loaded', () => {
    const html = renderToStaticMarkup(
      <I18nContext.Provider
        value={{
          locale: 'en-US',
          setLocale: () => undefined,
          t: (key) => key,
        }}
      >
        <AttachmentPreview
          attachmentId="attachment-1"
          alt="Roadmap image"
          trigger={<span>Open roadmap</span>}
        />
      </I18nContext.Provider>,
    )

    expect(html).toContain('Open roadmap')
    expect(html).toContain('aria-label="Roadmap image"')
    expect(html).not.toContain('disabled=""')
  })

  it('keeps document images uncropped at their intrinsic aspect ratio', () => {
    const html = renderToStaticMarkup(
      <I18nContext.Provider
        value={{
          locale: 'en-US',
          setLocale: () => undefined,
          t: (key) => key,
        }}
      >
        <AttachmentPreview
          src="blob:document-image"
          alt="Roadmap image"
          layout="document"
        />
      </I18nContext.Provider>,
    )

    expect(html).toContain('max-h-[70vh]')
    expect(html).toContain('object-contain')
    expect(html).not.toContain('object-cover')
    // 文档内嵌大图 hover 时不再弹原生 title 气泡
    expect(html).not.toContain('title=')
  })

  it('keeps the native title hint on chat thumbnails', () => {
    const html = renderToStaticMarkup(
      <I18nContext.Provider
        value={{
          locale: 'en-US',
          setLocale: () => undefined,
          t: (key) => key,
        }}
      >
        <AttachmentPreview src="blob:thumb" alt="Roadmap image" />
      </I18nContext.Provider>,
    )

    expect(html).toContain('title="Roadmap image"')
  })
})
