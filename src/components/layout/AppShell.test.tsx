import { describe, expect, it } from 'vitest'
import { classifyAppShellPath } from '@/components/layout/appShellLayout'

describe('classifyAppShellPath', () => {
  it('marks all 5 full-bleed detail surfaces as full-height main', () => {
    expect(classifyAppShellPath('/documents/doc-1')).toMatchObject({
      isFullBleed: true,
      isFullHeightMain: true,
    })
    expect(classifyAppShellPath('/documents/doc-1/review')).toMatchObject({
      isFullBleed: true,
      isFullHeightMain: true,
    })
    expect(classifyAppShellPath('/requirements/req-1')).toMatchObject({
      isFullBleed: true,
      isFullHeightMain: true,
    })
    expect(classifyAppShellPath('/habits/hab-1')).toMatchObject({
      isFullBleed: true,
      isFullHeightMain: true,
    })
    expect(classifyAppShellPath('/facts', '?fact=fact-1')).toMatchObject({
      isFullBleed: true,
      isFullHeightMain: true,
    })
    expect(classifyAppShellPath('/cases/case-1')).toMatchObject({
      isCaseDetail: true,
      isFullBleed: true,
      isFullHeightMain: true,
    })
  })

  it('keeps DraftBook overview, document, and prototype on the same wrapped Outlet parent', () => {
    const overview = classifyAppShellPath('/draft-books/book-1')
    const document = classifyAppShellPath('/worksets/book-1/documents/item-1')
    const prototype = classifyAppShellPath('/worksets/book-1/prototypes/proto-1')

    expect(overview.usesWrappedOutlet).toBe(true)
    expect(document.usesWrappedOutlet).toBe(true)
    expect(prototype.usesWrappedOutlet).toBe(true)

    expect(overview.isFullHeightMain).toBe(false)
    expect(document.isWorksetDocument).toBe(true)
    expect(document.isFullHeightMain).toBe(true)
    expect(prototype.isPrototype).toBe(true)
    expect(prototype.isFullHeightMain).toBe(true)
  })

  it('does not treat list routes as case detail or draftbook document', () => {
    expect(classifyAppShellPath('/cases')).toMatchObject({
      isCaseDetail: false,
      isFullBleed: false,
    })
    expect(classifyAppShellPath('/facts')).toMatchObject({
      isKnowledgeRecord: false,
      isFullBleed: false,
    })
  })
})
