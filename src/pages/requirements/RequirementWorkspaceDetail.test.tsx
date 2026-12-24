import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { translate } from '@/i18n'
import { I18nContext } from '@/i18n/context'
import type { RequirementDetail } from '@/types/requirements'

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return {
    ...actual,
    useBlocker: () => ({ state: 'unblocked', proceed: vi.fn(), reset: vi.fn() }),
  }
})

vi.mock('@/hooks/useAsync', () => ({
  useAsync: () => ({ status: 'success', data: [], error: null, reload: vi.fn() }),
}))

vi.mock('./useDirectRequirements', () => ({
  useDirectRequirements: () => ({ status: 'success', data: [], error: null, reload: vi.fn() }),
}))

vi.mock('./RequirementBodyPanel', () => ({
  RequirementBodyPanel: () => (
    <div data-mock-body-reader="1">
      <h1>Requirement Reader Title</h1>
    </div>
  ),
}))

vi.mock('./RequirementDocumentReader', () => ({
  RequirementDocumentReader: () => (
    <div data-mock-doc-reader="1">
      <h1>Owned Document Reader Title</h1>
    </div>
  ),
}))

vi.mock('@/components/labels/ResourceLabels', () => ({
  ResourceLabels: () => null,
}))

vi.mock('./RequirementsTab', () => ({
  RequirementsTabContent: () => <div data-mock-children="1">Children list</div>,
}))

import { RequirementWorkspaceDetail } from './RequirementWorkspaceDetail'

function makeRequirement(): RequirementDetail {
  return {
    id: 'req-1',
    parent_id: null,
    title: 'Unified Reader Requirement',
    description: null,
    status: 'in_progress',
    status_sequence: 1,
    priority: 'high',
    archived_at: null,
    inserted_at: '2026-12-24T00:00:00Z',
    updated_at: '2026-12-24T00:00:00Z',
    documents: [],
    child_count: 0,
    multica_issues: [],
    tracking: {
      kind: 'leaf',
      effective_minutes: 0,
      estimate: null,
    },
  } as unknown as RequirementDetail
}

function renderWorkspace(initialSection: 'default' | 'children' | 'gaps') {
  return renderToStaticMarkup(
    <MemoryRouter>
      <I18nContext.Provider
        value={{
          locale: 'zh-CN',
          setLocale: () => undefined,
          t: (key, params) => translate('zh-CN', key, params),
        }}
      >
        <RequirementWorkspaceDetail
          requirement={makeRequirement()}
          title={<div>Manage Title Control</div>}
          actions={null}
          description={null}
          workflow={null}
          related={null}
          documents={null}
          confirmation={null}
          errorPanel={null}
          priorityControl={<span>P1</span>}
          initialSection={initialSection}
          editRequest={null}
          onCloseEditor={() => undefined}
          onBodySaved={() => undefined}
          onBodyAccessLost={() => undefined}
          onDirtyChange={() => undefined}
          onBack={() => undefined}
          onOpen={() => undefined}
        />
      </I18nContext.Provider>
    </MemoryRouter>,
  )
}

describe('RequirementWorkspaceDetail heading hierarchy', () => {
  it('renders exactly one h1 on the requirement body reader section (sidebar title is not an h1)', () => {
    const html = renderWorkspace('default')

    const h1Matches = html.match(/<h1\b[^>]*>[\s\S]*?<\/h1>/g) ?? []
    expect(h1Matches).toHaveLength(1)
    expect(h1Matches[0]).toContain('Requirement Reader Title')
    expect(html).toMatch(/<p\b[^>]*>Unified Reader Requirement<\/p>/)
    expect(html).not.toMatch(/<h1\b[^>]*>Unified Reader Requirement<\/h1>/)
  })

  it('keeps a single h1 page heading on non-reader sections', () => {
    const html = renderWorkspace('children')

    const h1Matches = html.match(/<h1\b[^>]*>[\s\S]*?<\/h1>/g) ?? []
    expect(h1Matches).toHaveLength(1)
    expect(h1Matches[0]).toContain('id="requirement-page-title"')
    expect(html).toMatch(/<p\b[^>]*>Unified Reader Requirement<\/p>/)
  })
})
