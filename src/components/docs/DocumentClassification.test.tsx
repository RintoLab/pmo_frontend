import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { DocumentClassification, DocumentRequirement } from './DocumentClassification'
import { FlashProvider } from '@/components/ui/flash'
import { I18nContext } from '@/i18n/context'
import { translate } from '@/i18n'
import type { Document } from '@/types/docs'

function render(overrides: Partial<Document> & { publish_mode?: string } = {}, readOnly = false) {
  const document = { id: 'doc-1', kind: 'spec', scope: 'requirement', scope_binding_id: null, requirement_id: 'req-1',
    status: 'draft', publish_mode: 'direct', latest_revision: { id: 'r1' }, archived_at: null, ...overrides } as Document
  return renderToStaticMarkup(
    <I18nContext.Provider value={{ locale: 'en-US', setLocale: () => undefined, t: (key, params) => translate('en-US', key, params) }}>
      <FlashProvider>
        <DocumentClassification document={document} readOnly={readOnly} onUpdated={async () => undefined} />
      </FlashProvider>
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

  it('does not enable a write from an old row without scope or an explicit binding', () => {
    expect(render({ scope: undefined })).not.toContain('<button')
    expect(render({ scope_binding_id: undefined })).not.toContain('<button')
    expect(render({ publish_mode: undefined })).not.toContain('<button')
    expect(render({ status: 'formal' })).not.toContain('<button')
    expect(render({ status: 'applied', publish_mode: 'read_only' })).not.toContain('<button')
    expect(render({ status: 'formal', publish_mode: 'manual' })).toContain('Edit document type')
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

describe('DocumentRequirement', () => {
  function renderOwner(requirementId: string | null) {
    return renderToStaticMarkup(
      <I18nContext.Provider value={{ locale: 'zh-CN', setLocale: () => undefined, t: (key, params) => translate('zh-CN', key, params) }}>
        <MemoryRouter initialEntries={['/documents/doc-1']}>
          <DocumentRequirement document={{ id: 'doc-1', requirement_id: requirementId } as Document} />
        </MemoryRouter>
      </I18nContext.Provider>,
    )
  }

  it('links directly to the requirement by ID instead of opening in place', () => {
    const html = renderOwner('req-1')
    expect(html).toContain('所属需求')
    expect(html).toContain('href="/requirements/req-1"')
    expect(html).not.toContain('<button')
    expect(html).not.toContain('aria-haspopup="dialog"')
  })

  it('encodes requirement identifiers without introducing extra query parameters', () => {
    const html = renderOwner('req/1?&view=board')
    const href = html.match(/href="([^"]+)"/)![1]!.replaceAll('&amp;', '&')
    const destination = new URL(href, 'http://localhost')
    expect(destination.pathname).toBe('/requirements/req%2F1%3F%26view%3Dboard')
    expect(destination.search).toBe('')
  })

  it('renders nothing when the document has no requirement', () => {
    expect(renderOwner(null)).toBe('')
  })
})
