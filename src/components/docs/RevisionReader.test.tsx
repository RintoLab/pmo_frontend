import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { RevisionReader } from '@/components/docs/RevisionReader'
import { WorkbenchAuxSection } from '@/components/docs/WorkbenchAuxSection'
import {
  buildBlockToneByBlock,
  buildRevisionMarksByBlock,
  exactUtf8Excerpt,
  formatReadOnlyBanner,
  resolveTitleBlock,
  shouldShowQuoteReview,
  shouldShowSelectionComposer,
} from '@/components/docs/revisionReaderHelpers'
import { dismissMobilePanelBefore } from '@/components/docs/workbenchAux'
import { DocReaderSettingsContext } from '@/hooks/DocReaderSettingsContext'
import { translate } from '@/i18n'
import { I18nContext } from '@/i18n/context'
import { DOC_READER_DEFAULTS } from '@/lib/docReaderSettings'
import { ThemeContext } from '@/theme/context'
import { THEMES } from '@/theme/themes'
import type { Annotation } from '@/types/docs'

function renderWithProviders(node: React.ReactElement, locale: 'en-US' | 'zh-CN' = 'en-US') {
  return renderToStaticMarkup(
    <I18nContext.Provider
      value={{
        locale,
        setLocale: () => undefined,
        t: (key, params) => translate(locale, key, params),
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
    block_id: 'blk-body',
    block_text: '中文测试 body text',
    selected_text: '测试',
    selection: { start: 6, end: 12 },
    content: 'Check wording',
    body: 'Check wording',
    confirmed_at: null,
    confirmed_by_revision_id: null,
    anchors: [
      {
        block_id: 'blk-body',
        anchor_quote: '中文测试 body text',
        selected_text: '测试',
        position: 0,
        stale: false,
      },
    ],
    replies: [],
    inserted_at: '2026-12-24T09:00:00Z',
    updated_at: '2026-12-24T09:00:00Z',
    kind: 'comment',
    ...overrides,
  }
}

describe('revisionReaderHelpers', () => {
  it('resolves single title block and excludes it from body blocks', () => {
    const resolved = resolveTitleBlock(
      [
        { id: 'blk-title', role: 'title', content: 'Case Alpha' },
        { id: 'blk-1', role: 'body', content: '## Overview' },
      ],
      'Fallback title',
    )
    expect(resolved.titleBlock?.id).toBe('blk-title')
    expect(resolved.titleText).toBe('Case Alpha')
    expect(resolved.bodyBlocks.map((b) => b.id)).toEqual(['blk-1'])

    const fallback = resolveTitleBlock([{ id: 'blk-1', role: 'body', content: 'Body only' }], 'Fallback title')
    expect(fallback.titleBlock).toBeNull()
    expect(fallback.titleText).toBe('Fallback title')
    expect(fallback.bodyBlocks).toHaveLength(1)
  })

  it('slices UTF-8 byte offsets accurately including multibyte CJK characters', () => {
    expect(exactUtf8Excerpt('中文测试 body', { start: 6, end: 12, quote: '测试' })).toEqual([
      '中文',
      '测试',
      ' body',
    ])
    // Rejects mismatched quote or mid-character byte boundary
    expect(exactUtf8Excerpt('中文测试', { start: 6, end: 12, quote: 'wrong' })).toBeNull()
    expect(exactUtf8Excerpt('中文测试', { start: 1, end: 4 })).toBeNull()
    expect(exactUtf8Excerpt('abc', { start: 0, end: 10 })).toBeNull()
  })

  it('merges overlapping spans and ranks focus > preview > idle tones', () => {
    const blocks = [{ id: 'blk-body', role: 'body' as const, content: '中文测试 body text' }]
    const ann1 = makeAnnotation({ id: 'ann-1', kind: 'agree' })
    const ann2 = makeAnnotation({ id: 'ann-2', kind: 'remove' })

    const marks = buildRevisionMarksByBlock(blocks, [ann1, ann2], { focusedId: 'ann-1' })
    const blockMarks = marks.get('blk-body') ?? []
    expect(blockMarks).toHaveLength(1)
    expect(blockMarks[0].annotationIds).toEqual(['ann-1', 'ann-2'])
    expect(blockMarks[0].className).toContain('doc-ann-mark--remove')
    expect(blockMarks[0].className).not.toContain('doc-ann-mark--idle')

    const tones = buildBlockToneByBlock([ann1, ann2], 'ann-1', 'ann-2')
    expect(tones.get('blk-body')).toBe('focus')
  })

  it('deduplicates equivalent read-only banner labels and preserves distinct reasons', () => {
    expect(formatReadOnlyBanner('只读', '只读')).toEqual({ label: '只读', detail: null })
    expect(formatReadOnlyBanner('Read-only', 'Read only')).toEqual({
      label: 'Read-only',
      detail: null,
    })
    expect(formatReadOnlyBanner('只读', '已归档')).toEqual({ label: '只读', detail: '已归档' })
    expect(formatReadOnlyBanner('Read-only', '   ')).toBeNull()
    expect(formatReadOnlyBanner('Read-only', null)).toBeNull()
  })

  it('keeps SelectionComposer and QuoteReview mounted on readOnly flip only when preserving unsaved draft/notice', () => {
    expect(
      shouldShowSelectionComposer({ composerOpen: true, readOnly: true, hasDraft: true }),
    ).toBe(true)
    expect(
      shouldShowSelectionComposer({ composerOpen: true, readOnly: true, hasDraft: false }),
    ).toBe(false)
    expect(
      shouldShowSelectionComposer({ composerOpen: true, readOnly: false, hasDraft: false }),
    ).toBe(true)

    expect(
      shouldShowQuoteReview({
        hasRequest: true,
        readOnly: true,
        hasDraft: true,
        isCommentAction: true,
      }),
    ).toBe(true)
    expect(
      shouldShowQuoteReview({
        hasRequest: true,
        readOnly: true,
        hasDraft: false,
        isCommentAction: true,
      }),
    ).toBe(false)
    expect(
      shouldShowQuoteReview({
        hasRequest: true,
        readOnly: true,
        hasDraft: false,
        isCommentAction: false,
      }),
    ).toBe(true)
  })
})

describe('RevisionReader shell', () => {
  const sampleBlocks = [
    { id: 'blk-title', role: 'title' as const, content: 'Unified Document' },
    { id: 'blk-body', role: 'body' as const, content: '中文测试 body text' },
  ]

  it.each([null, { title: 'Earlier title', markdown: 'Previous body' }])(
    'keeps a single annotation rail for the active revision with baseline %j',
    (before) => {
      const html = renderWithProviders(
        <RevisionReader title="Fallback" blocks={sampleBlocks} annotations={[makeAnnotation()]}
          defaultRailOpen comparison={{ before, beforeLabel: 'Confirmed version', afterLabel: 'Pending review', emptyLabel: 'First draft' }} />,
      )
      expect(html).toContain('Confirmed version')
      expect(html).toContain('Pending review')
      expect(html).toContain(before ? 'Previous body' : 'First draft')
      expect(html).toContain('Unified Document')
      expect(html.match(/Check wording/g)).toHaveLength(1)
      expect(html.match(/<aside\b/g)).toHaveLength(1)
    },
  )

  it('renders full-bleed .doc-reader with a single h1, actionsSlot, and annotation rail', () => {
    const html = renderWithProviders(
      <RevisionReader
        revisionId="rev-1"
        title="Fallback"
        blocks={sampleBlocks}
        annotations={[makeAnnotation()]}
        defaultRailOpen
        actionsSlot={<button type="button">Edit item</button>}
        onCreateAnnotation={() => undefined}
        onEditAnnotation={() => undefined}
        onReplyAnnotation={() => undefined}
      />,
    )

    expect(html).toContain('doc-reader')
    expect(html).not.toContain('rounded-xl border')
    expect(html.match(/<h1\b/g)).toHaveLength(1)
    expect(html).toContain('Unified Document')
    expect(html).toContain('Edit item')
    expect(html).toContain('Check wording')
    expect(html).toContain('aria-label="Edit note"')
  })

  it('switches to source mode with exact UTF-8 <mark> highlight and block annotate action', () => {
    const html = renderWithProviders(
      <RevisionReader
        revisionId="rev-1"
        title="Fallback"
        blocks={sampleBlocks}
        annotations={[makeAnnotation()]}
        initialAnnotationId="ann-1"
        defaultSourceMode
        onCreateAnnotation={() => undefined}
      />,
    )

    expect(html).toContain('data-source-block="blk-body"')
    expect(html).toContain('<mark class="doc-ann-mark doc-ann-mark--comment">测试</mark>')
    expect(html).toContain('Annotate block')
  })

  it('immediately unmounts private body and annotation rail on access_lost and committed', () => {
    for (const accessState of ['access_lost', 'committed'] as const) {
      const html = renderWithProviders(
        <RevisionReader
          revisionId="rev-1"
          title="Secret Title"
          blocks={sampleBlocks}
          annotations={[makeAnnotation()]}
          accessState={accessState}
          onReload={() => undefined}
        />,
      )

      expect(html).toContain(`data-revision-access="${accessState}"`)
      expect(html).not.toContain('Unified Document')
      expect(html).not.toContain('中文测试 body text')
      expect(html).not.toContain('Check wording')
      expect(html).not.toContain('<article')
      expect(html).toContain('Reload')
    }
  })

  it('shows readOnlyReason and hides write controls in read-only mode', () => {
    const html = renderWithProviders(
      <RevisionReader
        revisionId="rev-1"
        title="Archived Doc"
        blocks={sampleBlocks}
        annotations={[makeAnnotation()]}
        defaultRailOpen
        readOnly
        readOnlyReason="Parent record is archived"
        onCreateAnnotation={() => undefined}
        onEditAnnotation={() => undefined}
        onReplyAnnotation={() => undefined}
      />,
    )

    expect(html).toContain('Read-only')
    expect(html).toContain('Parent record is archived')
    expect(html).not.toContain('aria-label="Edit note"')
    expect(html).not.toContain('aria-label="Reply"')
  })

  it('avoids duplicate read-only text when readOnlyReason matches the read-only label', () => {
    const zhHtml = renderWithProviders(
      <RevisionReader
        revisionId="rev-1"
        title="Archived Doc"
        blocks={sampleBlocks}
        annotations={[]}
        readOnly
        readOnlyReason="只读"
      />,
      'zh-CN',
    )
    expect(zhHtml).toContain('只读')
    expect(zhHtml).not.toContain('只读 · 只读')

    const enHtml = renderWithProviders(
      <RevisionReader
        revisionId="rev-1"
        title="Archived Doc"
        blocks={sampleBlocks}
        annotations={[]}
        readOnly
        readOnlyReason="Read only"
      />,
      'en-US',
    )
    expect(enHtml).toContain('Read-only')
    expect(enHtml).not.toContain('Read-only · Read only')
  })
})

describe('WorkbenchAuxSection & mobile drawer helper', () => {
  it('renders default-collapsed details section with count badge', () => {
    const html = renderWithProviders(
      <WorkbenchAuxSection title="Linked cases" count={3}>
        <div>Hidden while collapsed</div>
      </WorkbenchAuxSection>,
    )

    expect(html).toContain('<details')
    expect(html).not.toContain(' open=""')
    expect(html).toContain('Linked cases')
    expect(html).toContain('>3<')
    expect(html).not.toContain('Hidden while collapsed')
  })

  it('dismisses mobile drawer before invoking modal trigger', () => {
    const dismiss = vi.fn()
    const openModal = vi.fn()
    const wrapped = dismissMobilePanelBefore(
      { mobilePanelOpen: true, dismissMobilePanel: dismiss },
      openModal,
    )
    wrapped('facts')
    expect(dismiss).toHaveBeenCalledTimes(1)
    expect(openModal).toHaveBeenCalledWith('facts')
  })
})
