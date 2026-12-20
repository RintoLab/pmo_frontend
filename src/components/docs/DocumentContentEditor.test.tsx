import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { DocumentContentEditor } from '@/components/docs/DocumentContentEditor'
import { translate } from '@/i18n'
import { I18nContext } from '@/i18n/context'
import type { DocumentProjection, WorkingCopyProjection } from '@/types/documentPolicy'

vi.mock('@/hooks/useAsync', () => {
  const copy = {
    id: 'successor-copy', persisted: true,
    base_revision_id: 'current-revision',
    actor_id: 'owner',
    title: 'Retention policy',
    version: 1,
    blocks: [{ block_id: 'surviving-block', content: 'Unaffected paragraph' }],
    pending: [{
      id: 'pending-update',
      base_revision_id: 'previous-revision',
      reason: 'missing_or_conflicting_block',
      operation: 'update',
      block_id: 'deleted-block',
      before: 'Keep for 7 days',
      after: 'Keep for 30 days',
    }],
  } satisfies WorkingCopyProjection
  return { useAsync: () => ({
    status: 'success',
    error: null,
    data: {
      format: 'blocks_v2', copy,
      read: { scope: 'native', document_id: 'doc', scope_binding_id: null, publish_mode: 'manual',
        current_revision_id: 'current-revision', working_copies: [copy] },
    },
  }) }
})

it('renders a flat pending update from the API without blocking the working copy editor', () => {
  const html = renderToStaticMarkup(
    <I18nContext.Provider value={{
      locale: 'en-US', setLocale: () => undefined, t: (key, params) => translate('en-US', key, params),
    }}>
      <DocumentContentEditor docId="doc" document={{ id: 'doc', scope: 'native', scope_binding_id: null, publish_mode: 'manual',
        latest_revision: { id: 'current-revision' } } as DocumentProjection} onClose={() => undefined} onSaved={async () => undefined} />
    </I18nContext.Provider>,
  )

  expect(html).toContain('Changes needing placement')
  expect(html).toContain('Keep for 7 days → Keep for 30 days')
  expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*>/)
  expect(html).not.toMatch(/<input[^>]*type="checkbox"[^>]*\bchecked/)
  expect(html).toMatch(/<textarea[^>]*>Unaffected paragraph<\/textarea>/)
  expect(html).toMatch(/<button[^>]*type="submit"[^>]*\bdisabled[^>]*>Save working copy<\/button>/)
})
