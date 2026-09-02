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
})
