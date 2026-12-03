import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { DocumentClassification, DocumentRequirement } from './DocumentClassification'
import { FlashProvider } from '@/components/ui/flash'
import { I18nContext } from '@/i18n/context'
import { translate } from '@/i18n'
import type { Document } from '@/types/docs'
import type { ProjectSummary } from '@/types/api'

function render(overrides: Partial<Document> = {}, readOnly = false) {
  const document = { id: 'doc-1', kind: 'spec', ...overrides } as Document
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
  function renderOwner(requirementId: string | null, project: ProjectSummary | null) {
    return renderToStaticMarkup(
      <I18nContext.Provider value={{ locale: 'zh-CN', setLocale: () => undefined, t: (key, params) => translate('zh-CN', key, params) }}>
        <MemoryRouter initialEntries={['/documents/doc-1']}>
          <DocumentRequirement document={{ id: 'doc-1', requirement_id: requirementId } as Document} project={project} />
        </MemoryRouter>
      </I18nContext.Provider>,
    )
  }

  const project = { slug: 'trial', name: 'WBS Trial' } as ProjectSummary

  it('links to the requirements workspace with the project and card target instead of opening in place', () => {
    const html = renderOwner('req-1', project)
    expect(html).toContain('所属需求')
    expect(html).toContain('href="/?project=trial&amp;requirement=req-1&amp;view=requirements"')
    expect(html).not.toContain('<button')
    expect(html).not.toContain('aria-haspopup="dialog"')
    expect(html).not.toContain(project.name)
  })

  it('encodes project and requirement identifiers without introducing extra query parameters', () => {
    const html = renderOwner('req/1?&view=board', { ...project, slug: '项目 & trial' })
    const href = html.match(/href="([^"]+)"/)![1]!.replaceAll('&amp;', '&')
    const destination = new URL(href, 'http://localhost')
    expect(destination.pathname).toBe('/')
    expect(Object.fromEntries(destination.searchParams)).toEqual({
      project: '项目 & trial', requirement: 'req/1?&view=board', view: 'requirements',
    })
  })

  it('renders nothing when the document has no requirement', () => {
    expect(renderOwner(null, project)).toBe('')
  })

  it('renders nothing when the project is unavailable', () => {
    expect(renderOwner('req-1', null)).toBe('')
  })
})
