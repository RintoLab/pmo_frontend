import { describe, expect, it } from 'vitest'
import {
  isSupportedImportFile,
  parseImportDocument,
  splitImportedMarkdown,
} from './documentImport'

describe('document import', () => {
  it('uses a leading H1 as the title and keeps section Markdown', () => {
    const parsed = parseImportDocument(
      '# Architecture\n\nIntro.\n\n## Context\n\nText\n\n### Detail\n\nMore',
      'fallback.md',
    )

    expect(parsed.title).toBe('Architecture')
    expect(parsed.blocks).toEqual([
      'Intro.',
      '## Context\n\nText',
      '### Detail\n\nMore',
    ])
  })

  it('uses front matter title and removes front matter from content', () => {
    const parsed = parseImportDocument(
      '---\ntitle: "Imported plan"\ntags: [pmo]\n---\n\n## Goal\nShip it',
      'plan.md',
    )

    expect(parsed.title).toBe('Imported plan')
    expect(parsed.blocks).toEqual(['## Goal\nShip it'])
  })

  it('falls back to the Markdown filename when there is no title', () => {
    expect(parseImportDocument('Some notes', 'meeting-notes.md')).toEqual({
      title: 'meeting-notes',
      blocks: ['Some notes'],
    })
  })

  it('does not split heading-like lines inside fenced code', () => {
    expect(
      splitImportedMarkdown('## Example\n\n```md\n## Not a section\n```\n\n## Real'),
    ).toEqual([
      '## Example\n\n```md\n## Not a section\n```',
      '## Real',
    ])
  })

  it('accepts only Markdown filenames', () => {
    expect(isSupportedImportFile('SPEC.MD')).toBe(true)
    expect(isSupportedImportFile('notes.markdown')).toBe(true)
    expect(isSupportedImportFile('notes.txt')).toBe(false)
    expect(isSupportedImportFile('report.docx')).toBe(false)
  })
})
