import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { DocumentClassification, DocumentRequirement } from './DocumentClassification'
import { I18nContext } from '@/i18n/context'
import { translate } from '@/i18n'
import type { Document } from '@/types/docs'
import type { ProjectSummary } from '@/types/api'

vi.mock('@/hooks/RequirementCardsContext', () => ({
  useRequirementCards: () => ({ open: vi.fn() }),
}))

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

describe('DocumentRequirement', () => {
  function renderOwner(requirementId: string | null, project: ProjectSummary | null) {
    return renderToStaticMarkup(
      <I18nContext.Provider value={{ locale: 'zh-CN', setLocale: () => undefined, t: (key, params) => translate('zh-CN', key, params) }}>
        <DocumentRequirement document={{ id: 'doc-1', requirement_id: requirementId } as Document} project={project} />
      </I18nContext.Provider>,
    )
  }

  const project = { slug: 'trial', name: 'WBS Trial' } as ProjectSummary

  it('renders a generic requirement dialog trigger instead of a project name', () => {
    const html = renderOwner('req-1', project)
    expect(html).toContain('所属需求')
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).not.toContain(project.name)
  })

  it('renders nothing when the document has no requirement', () => {
    expect(renderOwner(null, project)).toBe('')
  })

  it('renders nothing when the project is unavailable', () => {
    expect(renderOwner('req-1', null)).toBe('')
  })
})
