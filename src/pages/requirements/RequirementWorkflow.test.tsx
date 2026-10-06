import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import { I18nContext } from '@/i18n/context'
import { translate } from '@/i18n'
import type { Document } from '@/types/docs'
import type { RequirementDetail } from '@/types/requirements'
import { RequirementWorkflow } from './RequirementWorkflow'

function render(documents: Document[], child_count = 0) {
  return renderToStaticMarkup(<MemoryRouter><I18nContext value={{ locale: 'en-US', setLocale: () => undefined, t: (key, params) => translate('en-US', key, params) }}>
    <RequirementWorkflow requirement={{ documents, child_count } as RequirementDetail} onOpenDocument={() => undefined} />
  </I18nContext></MemoryRouter>)
}
const doc = (id: string, status: Document['status'], archived_at: string | null = null) => ({
  id, kind: 'spec', status, archived_at, latest_revision: { title: id },
}) as Document

it('shows missing stages without claiming they are ready or complete', () => {
  const html = render([])
  expect(html.match(/Not created/g)).toHaveLength(3)
  expect(html).not.toContain('Adopted')
})

it('shows every candidate and does not let an adopted document hide a draft', () => {
  const html = render([doc('original', 'formal'), doc('candidate', 'draft'), doc('archived', 'formal', '2026-10-01')])
  expect(html).toContain('/documents/original')
  expect(html).toContain('/documents/candidate')
  expect(html).not.toContain('/documents/archived')
  expect(html).toContain('Needs review')
  expect(html).not.toContain('Adopted')
})

it('distinguishes adoption from implementation and directs parent requirements to children', () => {
  const html = render([doc('accepted', 'formal')], 2)
  expect(html).toContain('Adopted')
  expect(html).toContain('detailed plans and tasks in child requirements')
  expect(html).not.toContain('Completed')
})
