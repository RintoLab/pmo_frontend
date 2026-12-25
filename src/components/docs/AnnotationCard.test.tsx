import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AnnotationCard } from '@/components/docs/AnnotationCard'
import { AnnotationSidebar } from '@/components/docs/AnnotationSidebar'
import { appendAttachmentMarkdown } from '@/components/docs/annotationAttachments'
import { DocReaderSettingsContext } from '@/hooks/DocReaderSettingsContext'
import { translate } from '@/i18n'
import { I18nContext } from '@/i18n/context'
import { DOC_READER_DEFAULTS } from '@/lib/docReaderSettings'
import { ThemeContext } from '@/theme/context'
import { THEMES } from '@/theme/themes'
import type { Annotation } from '@/types/docs'

function renderWithProviders(node: React.ReactElement) {
  return renderToStaticMarkup(
    <I18nContext.Provider
      value={{
        locale: 'en-US',
        setLocale: () => undefined,
        t: (key, params) => translate('en-US', key, params),
      }}
    >
      <ThemeContext.Provider
        value={{ mode: 'light', resolved: THEMES[0], themes: THEMES, setMode: () => undefined }}
      >
        <DocReaderSettingsContext.Provider
          value={{ settings: DOC_READER_DEFAULTS, updateSettings: () => undefined }}
        >
          {node}
        </DocReaderSettingsContext.Provider>
      </ThemeContext.Provider>
    </I18nContext.Provider>,
  )
}

function makeAnnotation(overrides: Partial<Annotation> = {}): Annotation {
  return {
    id: 'ann-1',
    document_id: 'doc-1',
    revision_id: 'rev-1',
    actor_id: 'actor-1',
    actor_kind: 'human',
    actor_name: 'Kenton',
    block_id: 'blk-1',
    block_text: 'Original paragraph text',
    selected_text: 'Original',
    content: 'Please clarify this sentence.',
    body: 'Please clarify this sentence.',
    confirmed_at: null,
    confirmed_by_revision_id: null,
    anchors: [
      {
        block_id: 'blk-1',
        anchor_quote: 'Original paragraph text',
        selected_text: 'Original',
        position: 0,
        stale: false,
      },
    ],
    replies: [
      {
        id: 'rep-1',
        annotation_id: 'ann-1',
        actor_id: 'actor-2',
        actor_kind: 'agent',
        actor_name: 'Agent',
        content: 'Updated in draft.',
        body: 'Updated in draft.',
        position: 1,
        inserted_at: '2026-12-24T10:00:00Z',
        updated_at: '2026-12-24T10:00:00Z',
      },
    ],
    inserted_at: '2026-12-24T09:00:00Z',
    updated_at: '2026-12-24T09:00:00Z',
    kind: 'comment',
    ...overrides,
  }
}

describe('AnnotationCard & AnnotationSidebar unified capabilities', () => {
  it('renders inline edit actions, touch-visible reply controls, and unified attachment slots', () => {
    const ann = makeAnnotation()
    const html = renderWithProviders(
      <AnnotationCard
        annotation={ann}
        active
        onEdit={() => undefined}
        onEditReply={() => undefined}
        onDelete={() => undefined}
        onDeleteReply={() => undefined}
        onReply={() => undefined}
        onConfirm={() => undefined}
        renderAttachments={(rootId, _text, replyId) => (
          <div data-att-slot={`${rootId}:${replyId ?? 'root'}`}>Attachment chip</div>
        )}
      />,
    )

    expect(html).toContain('aria-label="Edit note"')
    expect(html).toContain('aria-label="Edit reply"')
    expect(html).toContain('aria-label="Delete reply"')
    expect(html).toContain('aria-label="Delete note"')
    expect(html).toContain('[@media(hover:hover)]:opacity-0')
    expect(html).not.toMatch(/\bclass="[^"]*(?<!:)\bopacity-0\b/)
    expect(html).toContain('data-att-slot="ann-1:root"')
    expect(html).toContain('data-att-slot="ann-1:rep-1"')
  })

  it('keeps reply enabled on confirmed annotations when writable', () => {
    const ann = makeAnnotation({
      confirmed_at: '2026-12-24T11:00:00Z',
      confirmed_by_revision_id: 'rev-2-abcdef12',
    })
    const html = renderWithProviders(
      <AnnotationCard
        annotation={ann}
        onReply={() => undefined}
        onUnconfirm={() => undefined}
      />,
    )

    expect(html).toContain('Confirmed')
    expect(html).toContain('aria-label="Reply"')
    expect(html).toContain('aria-label="Remove confirmation"')
  })

  it('hides write controls in read-only mode', () => {
    const ann = makeAnnotation()
    const html = renderWithProviders(<AnnotationCard annotation={ann} active />)

    expect(html).not.toContain('aria-label="Edit note"')
    expect(html).not.toContain('aria-label="Edit reply"')
    expect(html).not.toContain('aria-label="Delete reply"')
    expect(html).not.toContain('aria-label="Delete note"')
    expect(html).not.toContain('aria-label="Reply"')
    expect(html).not.toContain('aria-label="Confirm"')
  })

  it('locks action controls while busy', () => {
    const ann = makeAnnotation()
    const html = renderWithProviders(
      <AnnotationCard
        annotation={ann}
        active
        busy
        onEdit={() => undefined}
        onEditReply={() => undefined}
        onDelete={() => undefined}
        onDeleteReply={() => undefined}
        onReply={() => undefined}
        onConfirm={() => undefined}
      />,
    )

    expect(html).toMatch(/disabled=""[^>]*aria-label="Edit note"/)
    expect(html).toMatch(/disabled=""[^>]*aria-label="Edit reply"/)
    expect(html).toMatch(/disabled=""[^>]*aria-label="Reply"/)
  })

  it('forwards edit and attachment slots through AnnotationSidebar', () => {
    const ann = makeAnnotation()
    const html = renderWithProviders(
      <AnnotationSidebar
        presentation="rail"
        annotations={[ann]}
        onEdit={() => undefined}
        onEditReply={() => undefined}
        onReply={() => undefined}
        renderAttachments={(rootId, _text, replyId) => (
          <span data-sidebar-att={`${rootId}:${replyId ?? 'root'}`} />
        )}
      />,
    )

    expect(html).toContain('aria-label="Edit note"')
    expect(html).toContain('aria-label="Edit reply"')
    expect(html).toContain('data-sidebar-att="ann-1:root"')
    expect(html).toContain('data-sidebar-att="ann-1:rep-1"')
  })

  it('renders dedicated attachment links without invoking reference resolution when disabled', () => {
    const uri = 'rinto://attachment/01a2a958-2dc9-7a87-94f8-92688520b4f5.png'
    const ann = makeAnnotation({
      content: `See [e2e-note.png](${uri})`,
      body: `See [e2e-note.png](${uri})`,
      replies: [
        {
          id: 'rep-att',
          annotation_id: 'ann-1',
          actor_id: 'actor-2',
          actor_kind: 'human',
          actor_name: 'Me',
          content: `Reply [reply.png](${uri})`,
          body: `Reply [reply.png](${uri})`,
          position: 1,
          inserted_at: '2026-12-24T10:00:00Z',
          updated_at: '2026-12-24T10:00:00Z',
        },
      ],
    })
    const html = renderWithProviders(
      <AnnotationCard annotation={ann} enableReferenceResolution={false} />,
    )

    expect(html).toContain('e2e-note.png')
    expect(html).toContain('reply.png')
    expect(html).not.toContain('Deleted')
    expect(html).not.toContain('<a ')
  })

  it('appends attachment markdown cleanly onto empty or existing drafts', () => {
    expect(appendAttachmentMarkdown('', 'rinto://attachment/abc.png')).toBe(
      'rinto://attachment/abc.png',
    )
    expect(appendAttachmentMarkdown('See file:', 'rinto://attachment/abc.png')).toBe(
      'See file:\nrinto://attachment/abc.png',
    )
    expect(appendAttachmentMarkdown('Line 1\n', '  rinto://attachment/abc.png  ')).toBe(
      'Line 1\nrinto://attachment/abc.png',
    )
  })
})
