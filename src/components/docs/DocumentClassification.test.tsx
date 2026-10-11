import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DocumentClassification } from './DocumentClassification'
import { I18nContext } from '@/i18n/context'
import { translate } from '@/i18n'
import type { Document } from '@/types/docs'

function render(overrides: Partial<Document> = {}, readOnly = false) {
  const document = { id: 'doc-1', kind: 'spec', ...overrides } as Document
  return renderToStaticMarkup(
    <I18nContext.Provider value={{ locale: 'en-US', setLocale: () => undefined, t: (key, params) => translate('en-US', key, params) }}>
      <DocumentClassification document={document} readOnly={readOnly} onUpdated={async () => undefined} />
    </I18nContext.Provider>,
  )
}

describe('DocumentClassification', () => {
  it('renders a type-only menu trigger instead of a dialog trigger', () => {
    const html = render()
    expect(html).toContain('Edit document type')
    expect(html).toContain('>Spec<')
    expect(html).not.toContain('Specification')
    expect(html).toContain('aria-haspopup="menu"')
    expect(html).not.toContain('aria-haspopup="dialog"')
    expect(html).not.toContain('ownership')
  })

  it('renders a non-interactive label for read-only documents', () => {
    const html = render({}, true)
    expect(html).toContain('>Spec<')
    expect(html).not.toContain('<button')
  })

  it('renders a non-interactive label for archived documents', () => {
    expect(render({ archived_at: '2026-10-11T00:00:00Z' })).not.toContain('<button')
  })

  it('falls back to the general type when kind is missing', () => {
    expect(render({ kind: undefined })).toContain(translate('en-US', 'docs.kind.general'))
  })
})
