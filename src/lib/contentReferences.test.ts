import { describe, expect, it } from 'vitest'
import {
  backlinkRoute,
  collectReferenceUris,
  referenceRoute,
  referenceUrisFromMarkdown,
} from '@/lib/contentReferences'
import fixture from './__fixtures__/stable-reference-v1.json'
import type { Backlink, ResolvedReference } from '@/types/references'

function resolved(
  type: ResolvedReference['type'],
  uri: string,
  documentId: string | null = null,
): ResolvedReference {
  return {
    uri,
    type,
    state: 'ok',
    title: 'Target',
    subtitle: null,
    excerpt: null,
    document_id: documentId,
    document_title: documentId ? 'Parent' : null,
    project_slug: null,
    archived: false,
  }
}

describe('content reference extraction', () => {
  it('keeps occurrences in order, including duplicates and autolinks', () => {
    const uri = 'rinto://document/doc-1'
    expect(
      referenceUrisFromMarkdown({
        content: `[one](${uri}) then <${uri}> then [two](rinto://task/task-1)`,
      }),
    ).toEqual([uri, uri, 'rinto://task/task-1'])
  })

  it('does not collect references from fenced, typed, or inline code', () => {
    const sources = [
      {
        content: [
          '[visible](rinto://document/doc-1)',
          '',
          '```markdown',
          '[fenced](rinto://document/doc-2)',
          '```',
          '',
          '`[inline](rinto://document/doc-3)`',
        ].join('\n'),
      },
      { kind: 'code' as const, content: '[typed](rinto://document/doc-4)' },
    ]
    expect(collectReferenceUris(sources)).toEqual(['rinto://document/doc-1'])
  })
})

describe('reference routes', () => {
  // Locations emitted by Phoenix (backend PR #44), not stable URLs assembled by the SPA.
  it.each(fixture.cases)('navigates the $type response to exactly its server Location', row => {
    const docId = fixture.cases.find(item => item.type === 'document')?.id
    const parent = ['block', 'proposal', 'annotation'].includes(row.type) ? docId : undefined
    expect(referenceRoute({ ...resolved(row.type, row.uri, parent), id: row.id, web_url: row.web_url })).toBe(row.location)
  })

  const requirement = {
    ...resolved('requirement', 'rinto://requirement/req-1'),
    project_slug: 'project & 中文',
  }

  it('uses only the requirement ID even when a project slug is present', () => {
    expect(referenceRoute(requirement)).toBe('/requirements/req-1')
    expect(referenceRoute({ ...requirement, project_slug: null })).toBe('/requirements/req-1')
    expect(referenceRoute({ ...requirement, archived: true })).toBe('/requirements/req-1')
  })

  it.each(['broken', 'unknown_type', 'invalid'] as const)('does not navigate a %s requirement', (state) => {
    expect(referenceRoute({ ...requirement, state })).toBeNull()
  })

  it.each(['rinto://requirement/', 'rinto://requirement/req/1', 'rinto://requirement/req?x=1', 'rinto://requirement/req#x', 'rinto://requirement/req%2F1', 'rinto://task/req-1', 'https://requirement/req-1'])('rejects malformed or mismatched requirement URIs: %s', (uri) => {
    expect(referenceRoute({ ...requirement, uri })).toBeNull()
  })

  it('keeps unknown types display-only even if a server returns ok', () => {
    expect(referenceRoute({ ...requirement, type: 'future' })).toBeNull()
  })

  it('routes full resources to their existing screens', () => {
    expect(referenceRoute(resolved('document', 'rinto://document/doc-1'))).toBe(
      '/documents/doc-1',
    )
    expect(referenceRoute(resolved('project', 'rinto://project/my project'))).toBeNull()
    expect(referenceRoute(resolved('task', 'rinto://task/task-1'))).toBe(
      '/planning?task=task-1',
    )
    expect(referenceRoute({ ...resolved('document', 'rinto://conversation/topic-1'), type: 'conversation', state: 'unknown_type' })).toBeNull()
  })

  it('extracts requirement markdown links and autolinks', () => {
    expect(collectReferenceUris([{ content: '[需求](rinto://requirement/req-1) and <rinto://requirement/req-1>' }]))
      .toEqual(['rinto://requirement/req-1', 'rinto://requirement/req-1'])
  })

  it('deep-links blocks within their parent document', () => {
    expect(referenceRoute(resolved('block', 'rinto://block/child/1', 'doc/1'))).toBe(
      '/documents/doc%2F1?block=child%2F1',
    )
  })

  it('deep-links annotations within their parent document', () => {
    expect(
      referenceRoute(resolved('annotation', 'rinto://annotation/child/1', 'doc/1')),
    ).toBe('/documents/doc%2F1?annotation=child%2F1')
  })

  it('opens a proposal-specific preview within its parent document', () => {
    expect(referenceRoute(resolved('proposal', 'rinto://proposal/child/1', 'doc/1'))).toBe(
      '/documents/doc%2F1/proposals/child%2F1',
    )
    expect(referenceRoute(resolved('attachment', 'rinto://attachment/file-1'))).toBeNull()
  })
})

describe('backlink routes', () => {
  const base: Backlink = {
    source_type: 'document_block',
    source_id: 'block-1',
    document_id: 'doc-1',
    document_title: 'Source',
    title: 'Source',
    excerpt: null,
    label: 'target',
    position: 0,
    archived: false,
  }

  it('opens document-backed and task sources on existing screens', () => {
    expect(backlinkRoute(base)).toBe('/documents/doc-1?block=block-1')
    expect(backlinkRoute({ ...base, source_type: 'annotation' })).toBe('/documents/doc-1?annotation=block-1')
    expect(
      backlinkRoute({
        ...base,
        source_type: 'annotation_reply',
        source_id: 'reply-1',
      }),
    ).toBe('/documents/doc-1')
    expect(
      backlinkRoute({
        ...base,
        source_type: 'task',
        source_id: 'task/1',
        document_id: null,
      }),
    ).toBe('/planning?task=task%2F1')
  })

})
