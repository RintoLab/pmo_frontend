import { describe, expect, it } from 'vitest'
import { documentTocHeadings, tocHeadingIdsByBlock } from './documentToc'

describe('documentTocHeadings', () => {
  it('extracts every heading in document order with stable block anchors', () => {
    const headings = documentTocHeadings([
      {
        id: 'block-a',
        position: 1,
        content: '## **Overview**\n\nText\n\n### [Details](/details)',
      },
      {
        id: 'block-b',
        position: 2,
        kind: 'heading',
        heading_level: 1,
        content: '`Appendix`',
      },
    ])

    expect(headings).toEqual([
      {
        id: 'doc-heading-block-a-1',
        blockId: 'block-a',
        text: 'Overview',
        level: 2,
      },
      {
        id: 'doc-heading-block-a-2',
        blockId: 'block-a',
        text: 'Details',
        level: 3,
      },
      {
        id: 'doc-heading-block-b-1',
        blockId: 'block-b',
        text: 'Appendix',
        level: 1,
      },
    ])
  })

  it('groups generated heading ids by block', () => {
    const headings = documentTocHeadings([
      { id: 'a', position: 1, content: '# One\n## Two' },
      { id: 'b', position: 2, content: 'No heading' },
    ])

    expect(tocHeadingIdsByBlock(headings)).toEqual(
      new Map([['a', ['doc-heading-a-1', 'doc-heading-a-2']]]),
    )
  })
})
